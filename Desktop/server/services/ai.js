'use strict';
// Optional AI handover summary using Claude (Anthropic API).
//
// OFF unless an API key is configured (ANTHROPIC_API_KEY, or data/anthropic-api-key.txt).
// SAFESCAN_AI=0 turns it off even when a key exists. Without it, or on any error/timeout/refusal,
// the rule-based summary is returned instead, so the phone always gets a summary.
//
// Privacy: only de-identified clinical facts are sent: age, sex, stage, diagnoses, medication,
// labs, vitals, notes and staff roles/names. Never the patient's name, patient number, phone,
// ID numbers, date of birth, guardian or next of kin. See README "AI summary".
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { ageFromDob, nowIso } = require('../util');
const summary = require('./summary');

const MODEL = process.env.SAFESCAN_AI_MODEL || 'claude-opus-5-5';
const SYSTEM_PROMPT = [
  'You write short clinical handover summaries for nurses and doctors in a Kenyan hospital who have just scanned a patient\'s wristband or receipt on a phone.',
  'You are given de-identified facts from the patient\'s record as JSON. Use only those facts; never invent findings, doses, diagnoses or plans.',
  'Write 3 to 5 short plain-English sentences, at most 90 words, no headings, no bullet points, no markdown.',
  'Start with where the patient is in their care today. Then: allergies (always mention them, or say they are not recorded), diagnosis, medication given or waiting to be dispensed, pending or abnormal lab results, and who has seen the patient.',
  'Do not give treatment advice. If something important is missing (for example allergies not recorded), say so plainly.',
].join(' ');

let client = null;
let clientKey = null;
let disabledReason = null; // set after an authentication failure so we stop retrying
const cache = new Map(); // patientId -> { hash, result }

function apiKey() {
  if (process.env.SAFESCAN_AI === '0') return null;
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY.trim();
  try {
    const f = path.join(config.dataDir, 'anthropic-api-key.txt');
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim() || null;
  } catch {
    /* no key file */
  }
  return null;
}

function status() {
  const key = apiKey();
  return { enabled: !!key && !disabledReason, model: MODEL, reason: !key ? 'No Anthropic API key configured' : disabledReason };
}

function getClient() {
  const key = apiKey();
  if (!key || disabledReason) return null;
  if (!client || clientKey !== key) {
    const mod = require('@anthropic-ai/sdk');
    const Anthropic = mod.default || mod;
    client = new Anthropic({ apiKey: key, timeout: 20000, maxRetries: 1 });
    clientKey = key;
  }
  return client;
}

// De-identified facts for the model (see privacy note at the top).
function facts(cs, p) {
  return {
    age: ageFromDob(p.date_of_birth) ?? (p.estimated_age_range ? `about ${p.estimated_age_range}` : null),
    sex: p.sex,
    patient_type: p.patient_type,
    unidentified_patient: !!p.is_temporary_identity,
    allergy_status: p.allergy_status,
    allergies: p.allergy_status === 'known' ? p.allergies : null,
    stage: { label: cs.stage.label, detail: cs.stage.detail },
    episode: { type: cs.episode_type, started: cs.episode_started, ward: cs.admission ? cs.admission.ward : null },
    visits_count: cs.visits_count,
    seen_by: cs.clinicians.slice(0, 8).map((c) => ({ name: c.name, role: c.role_label, last_seen: c.last_at, last_action: c.last_action })),
    diagnoses: (cs.diagnoses || []).slice(0, 3).map((d) => d.text),
    current_medication: cs.current_medication || null,
    medication_events: (cs.medications || []).slice(0, 10).map((m) => ({ drug: m.drug, dose: m.dose, route: m.route, frequency: m.frequency, step: m.action, at: m.at })),
    labs_pending: cs.labs ? cs.labs.pending : [],
    labs_recent_results: cs.labs ? cs.labs.recent_results : [],
    latest_vitals: cs.latest_vitals || null,
    recent_notes: (cs.recent_notes || []).map((n) => ({ text: n.text, category: n.category, by_role: n.role, at: n.at })),
  };
}

async function callClaude(c, factsJson) {
  const mod = require('@anthropic-ai/sdk');
  const Anthropic = mod.default || mod;
  try {
    const response = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      // Fast and short: a handover summary does not need deep reasoning.
      output_config: { effort: 'low' },
      // If the model declines, the API re-runs the request on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Patient record facts (JSON):\n${factsJson}` }],
    });
    if (response.stop_reason === 'refusal') return { error: 'The AI model declined to summarise this record.' };
    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (!text) return { error: 'The AI model returned no text.' };
    return { text, model: response.model || MODEL };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      disabledReason = 'The Anthropic API key was rejected';
      console.error('AI summary disabled:', e.message);
      return { error: disabledReason };
    }
    if (e instanceof Anthropic.RateLimitError) return { error: 'AI service is busy (rate limited).' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'Cannot reach the AI service (no internet?).' };
    if (e instanceof Anthropic.APIError) return { error: `AI service error ${e.status || ''}`.trim() };
    return { error: `AI summary failed: ${e.message}` };
  }
}

/**
 * Returns { text, source: 'ai' | 'rules', model, generated_at, cached, notice }.
 * `opts.client` lets tests inject a stand-in client.
 */
async function handoverSummary(db, user, p, { refresh = false, client: injected = null } = {}) {
  const cs = summary.buildCareSummary(db, user, p);
  const rules = summary.ruleSummary(cs, p);
  const base = { generated_at: nowIso(), stage: cs.stage, disclaimer: 'Check the full record before acting.' };
  // AI only for clinical roles: the facts include clinical data.
  const c = cs.clinical_visible ? injected || getClient() : null;
  if (!c) {
    const st = status();
    return { ...base, text: rules, source: 'rules', model: null, cached: false, notice: cs.clinical_visible ? (st.enabled ? null : `${st.reason}; showing the automatic summary.`) : null };
  }
  const json = JSON.stringify(facts(cs, p));
  const hash = crypto.createHash('sha256').update(json).digest('hex');
  const hit = cache.get(p.id);
  if (!refresh && hit && hit.hash === hash) return { ...hit.result, cached: true };
  const r = await callClaude(c, json);
  if (r.error) return { ...base, text: rules, source: 'rules', model: null, cached: false, notice: `${r.error} Showing the automatic summary.` };
  const result = { ...base, text: r.text, source: 'ai', model: r.model, cached: false, notice: null };
  cache.set(p.id, { hash, result });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return result;
}

function _reset() {
  cache.clear();
  client = null;
  clientKey = null;
  disabledReason = null;
}

module.exports = { handoverSummary, status, facts, SYSTEM_PROMPT, MODEL, _reset };

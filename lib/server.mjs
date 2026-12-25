// Server-only wiring: reads env vars and builds the shared db + pipeline.
import { createDb } from './supabase.mjs';
import { groqChat } from './groq.mjs';
import { createPipeline } from './pipeline.mjs';
import { loadEvalSet } from './evalset.mjs';
import { DEFAULT_MODEL } from './config.mjs';

let db;
let pipeline;

export function getDb() {
  if (!db) {
    db = createDb({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY });
  }
  return db;
}

export function getPipeline() {
  if (!pipeline) {
    const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
    pipeline = createPipeline({
      db: getDb(),
      model,
      aeModel: process.env.GROQ_AE_MODEL || null,
      chat: (args) => groqChat({ apiKey: process.env.GROQ_API_KEY, model, ...args }),
    });
  }
  return pipeline;
}

// ---- crude per-instance rate limit (protects your Groq quota from casual abuse) ----
const hits = new Map();
export function rateLimited(ip, { max = 20, windowMs = 10 * 60 * 1000 } = {}) {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

export function clientIp(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- evals (used by the protected /evals/run page) ----
export function evalConfig() {
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  return { model, aeModel: process.env.GROQ_AE_MODEL || null, judgeModel: process.env.GROQ_JUDGE_MODEL || model };
}

export function getJudge() {
  const { judgeModel } = evalConfig();
  return (args) => groqChat({ apiKey: process.env.GROQ_API_KEY, model: judgeModel, retries: 2, maxWaitSec: 15, ...args });
}

export { loadEvalSet };

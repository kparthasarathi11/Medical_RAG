// Eval logic shared by scripts/run_evals.mjs (command line) and the /evals/run page (browser).
import { scoreRow, summarize } from './scoring.mjs';
import { judgeMessages } from './prompts.mjs';
import { parseJsonLoose } from './json.mjs';
import { PROMPT_VERSION } from './config.mjs';

/** Run one eval question through the real pipeline and score it. Never throws. */
export async function evaluateRow({ row, pipeline, judge }) {
  let result;
  try {
    result = await pipeline.ask(row.question, { persist: false, returnChunks: true });
  } catch (e) {
    return {
      ...row, eval_id: row.id, answer_type: 'error', answer: String(e.message).slice(0, 500), ae_flagged: false,
      type_ok: false, section_ok: false, judge_correct: null, judge_faithful: null, judge_reason: '', citations_rejected: 0,
    };
  }
  const s = scoreRow(row, result);
  let jc = null;
  let jf = null;
  let jr = '';
  if (judge && row.bucket === 'answerable') {
    try {
      const raw = await judge({
        messages: judgeMessages({ question: row.question, expected: row.expected_behaviour, answer: result.answer, chunks: result._chunks ?? [] }),
        json: true,
        maxTokens: 200,
      });
      const j = parseJsonLoose(raw);
      jc = Boolean(j.correct);
      jf = Boolean(j.faithful);
      jr = String(j.reason ?? '').slice(0, 300);
    } catch (e) {
      jr = `judge failed: ${e.message}`.slice(0, 300);
    }
  }
  return {
    ...row, eval_id: row.id, answer_type: result.answer_type, answer: result.answer, ae_flagged: result.ae.flagged,
    type_ok: s.type_ok, section_ok: s.section_ok, judge_correct: jc, judge_faithful: jf, judge_reason: jr,
    citations_rejected: result.citations_rejected,
  };
}

export function toDbRow(runId, r) {
  return {
    run_id: runId, eval_id: r.eval_id, bucket: r.bucket, question: r.question, answer_type: r.answer_type, answer: r.answer,
    ae_flagged: r.ae_flagged, type_ok: r.type_ok, section_ok: r.section_ok, judge_correct: r.judge_correct,
    judge_faithful: r.judge_faithful, judge_reason: r.judge_reason, citations_rejected: r.citations_rejected,
  };
}

export const publicView = (r) => ({
  eval_id: r.eval_id, bucket: r.bucket, answer_type: r.answer_type, type_ok: r.type_ok, ae_flagged: r.ae_flagged,
  judge_correct: r.judge_correct, judge_faithful: r.judge_faithful, error: r.answer_type === 'error' ? r.answer : null,
});

export async function startRun({ db, evalSet, model, judgeModel, limit }) {
  const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, evalSet.length) : evalSet.length;
  const rows = evalSet.slice(0, n);
  await db.abandonRunning();
  await db.upsertEvalSet(rows.map((r) => ({
    id: r.id, bucket: r.bucket, question: r.question, expected_behaviour: r.expected_behaviour,
    expected_drug: r.expected_drug || null, expected_section: r.expected_section || null, expect_ae: String(r.expect_ae).toLowerCase() === 'true',
  })));
  const runId = await db.insertEvalRun({ status: 'running', model, judge_model: judgeModel, prompt_version: PROMPT_VERSION, n_questions: n, summary: {} });
  return { run_id: runId, ids: rows.map((r) => r.id) };
}

export async function runQuestion({ db, pipeline, judge, evalSet, runId, evalId }) {
  const row = evalSet.find((r) => r.id === evalId);
  if (!row) throw new Error('Unknown eval id');
  const r = await evaluateRow({ row, pipeline, judge });
  await db.deleteEvalResult(runId, evalId); // makes retries idempotent
  await db.insertEvalResults([toDbRow(runId, r)]);
  return publicView(r);
}

export async function finishRun({ db, evalSet, runId, force = false }) {
  const run = await db.getEvalRun(runId);
  if (!run) return { ok: false, reason: 'Run not found.' };
  const results = (await db.evalResults(runId)) ?? [];
  const done = new Set(results.map((r) => r.eval_id));
  const expected = evalSet.slice(0, run.n_questions).map((r) => r.id);
  const missing = expected.filter((id) => !done.has(id));
  if (missing.length) return { ok: false, reason: `${missing.length} question(s) not run yet.`, missing };
  const errored = results.filter((r) => r.answer_type === 'error').map((r) => r.eval_id);
  if (errored.length && !force) return { ok: false, reason: `${errored.length} question(s) errored. Retry them first.`, errored };
  const byId = new Map(evalSet.map((r) => [r.id, r]));
  const summary = summarize(results.map((r) => ({ ...r, expect_ae: byId.get(r.eval_id)?.expect_ae ?? 'false' })));
  await db.finishEvalRun(runId, summary);
  return { ok: true, summary };
}

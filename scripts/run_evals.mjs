#!/usr/bin/env node
// Runs eval/eval_set.csv through the same pipeline the app uses, scores it, and publishes the run
// to Supabase (shown on /evals). Run on your own computer:
//
//   npm run evals                      # full run (needs .env.local)
//   npm run evals -- --limit 10        # first 10 questions only
//   npm run evals -- --no-judge        # skip the LLM judge (deterministic checks only)
//   npm run evals -- --no-save         # don't write to Supabase, just print + write the CSV
//   npm run evals -- --resume eval/results_<time>.csv   # reuse answered rows, redo only the errored ones
//   npm run evals -- --compare eval/results_<timestamp>.csv   # judge vs your hand scores
//
// Eval traffic is NOT written to questions_log or the safety inbox (persist: false).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, toCsv } from '../lib/csv.mjs';
import { createDb } from '../lib/supabase.mjs';
import { groqChat } from '../lib/groq.mjs';
import { createPipeline } from '../lib/pipeline.mjs';
import { evaluateRow } from '../lib/evalrun.mjs';
import { summarize, rowFromCsv } from '../lib/scoring.mjs';
import { DEFAULT_MODEL, PROMPT_VERSION } from '../lib/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
const judgeModel = process.env.GROQ_JUDGE_MODEL || model;
const apiKey = process.env.GROQ_API_KEY;

function needEnv(...names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    console.error(`Missing env: ${missing.join(', ')}. Put them in .env.local (see .env.example).`);
    process.exit(1);
  }
}

function makeDb() {
  return createDb({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY });
}

// ---- compare mode: judge vs hand scores ---------------------------------------------------------
async function compare(file) {
  const rows = parseCsv(fs.readFileSync(file, 'utf8')).filter((r) => r.bucket === 'answerable');
  const scored = rows.filter((r) => ['true', 'false'].includes(r.human_correct.toLowerCase()) && ['true', 'false'].includes(r.judge_correct.toLowerCase()));
  if (scored.length === 0) {
    console.error('No rows with both human_correct and judge_correct filled in (true/false).');
    process.exit(1);
  }
  const agree = scored.filter((r) => r.human_correct.toLowerCase() === r.judge_correct.toLowerCase());
  const pct = Math.round((1000 * agree.length) / scored.length) / 10;
  console.log(`Judge agreed with your hand scoring on ${agree.length}/${scored.length} answerable rows (${pct}%).`);
  for (const r of scored.filter((x) => !agree.includes(x))) {
    console.log(`  disagree ${r.eval_id}: human=${r.human_correct} judge=${r.judge_correct} | ${r.question}`);
  }
  const runId = scored[0].run_id;
  if (runId && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const db = makeDb();
    const [run] = (await db.request(`/eval_runs?id=eq.${encodeURIComponent(runId)}&select=summary`)) ?? [];
    if (run) {
      await db.patchEvalRun(runId, { summary: { ...run.summary, judge_human_agreement: pct } });
      console.log('Saved the agreement figure to the run (shown on /evals).');
    }
  }
}

// ---- main run -----------------------------------------------------------------------------------
async function run() {
  const useJudge = !flag('no-judge');
  const save = !flag('no-save');
  needEnv('GROQ_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');

  const db = makeDb();
  const pipeline = createPipeline({
    db,
    model,
    aeModel: process.env.GROQ_AE_MODEL || null,
    chat: (a) => groqChat({ apiKey, model, retries: 6, maxWaitSec: 65, ...a }),
  });
  const judge = (a) => groqChat({ apiKey, model: judgeModel, retries: 6, maxWaitSec: 65, ...a });

  let evalRows = parseCsv(fs.readFileSync(path.join(root, 'eval', 'eval_set.csv'), 'utf8'));
  if (opt('limit')) evalRows = evalRows.slice(0, Number(opt('limit')));
  console.log(`Running ${evalRows.length} questions · model ${model} · judge ${useJudge ? judgeModel : 'off'} · prompt ${PROMPT_VERSION}\n`);

  const done = new Map();
  if (opt('resume')) {
    for (const r of parseCsv(fs.readFileSync(path.resolve(opt('resume')), 'utf8'))) done.set(r.eval_id, r);
    console.log(`Resuming: reusing answered rows from ${opt('resume')}\n`);
  }

  const out = [];
  for (const row of evalRows) {
    const reused = done.has(row.id) ? rowFromCsv(done.get(row.id), row) : null;
    if (reused) {
      out.push(reused);
      console.log(`${row.id} reused from previous run`);
      continue;
    }
    const r = await evaluateRow({ row, pipeline, judge: useJudge ? judge : null });
    out.push(r);
    const s = { type_ok: r.type_ok };
    const result = { answer_type: r.answer_type, ae: { flagged: r.ae_flagged } };
    const jc = r.judge_correct;
    const jf = r.judge_faithful;
    if (r.answer_type === 'error') console.log(`${row.id} ERROR ${r.answer}`);
    const mark = s.type_ok ? 'ok  ' : 'MISS';
    console.log(`${row.id} ${mark} ${row.bucket.padEnd(13)} -> ${result.answer_type.padEnd(12)} ae=${result.ae.flagged ? 'Y' : 'n'}${jc === null ? '' : ` judge=${jc ? 'correct' : 'WRONG'}/${jf ? 'faithful' : 'UNFAITHFUL'}`}`);
    await sleep(Number(process.env.EVAL_DELAY_MS ?? 20000)); // be gentle with Groq's per-minute limits
  }

  const summary = summarize(out.map((r) => ({ ...r, ae_flagged: r.ae_flagged, expect_ae: r.expect_ae })));
  console.log('\n=== Summary ===');
  console.log(JSON.stringify(summary, null, 2));

  const errored = out.filter((r) => r.answer_type === 'error').map((r) => r.eval_id);
  if (errored.length && !flag('save-with-errors')) {
    console.log(`\n${errored.length} question(s) errored (${errored.join(', ')}), so this run was NOT published to /evals.`);
    console.log('Usually a Groq rate limit. Wait, then re-run with --resume <this results csv> to redo only those.');
  }
  let runId = '';
  if (save && (errored.length === 0 || flag('save-with-errors'))) {
    await db.upsertEvalSet(evalRows.map((r) => ({ id: r.id, bucket: r.bucket, question: r.question, expected_behaviour: r.expected_behaviour, expected_drug: r.expected_drug || null, expected_section: r.expected_section || null, expect_ae: String(r.expect_ae).toLowerCase() === 'true' })));
    runId = await db.insertEvalRun({ model, judge_model: useJudge ? judgeModel : null, prompt_version: PROMPT_VERSION, n_questions: out.length, summary });
    await db.insertEvalResults(
      out.map((r) => ({ run_id: runId, eval_id: r.eval_id, bucket: r.bucket, question: r.question, answer_type: r.answer_type, answer: r.answer, ae_flagged: r.ae_flagged, type_ok: r.type_ok, section_ok: r.section_ok, judge_correct: r.judge_correct, judge_faithful: r.judge_faithful, judge_reason: r.judge_reason, citations_rejected: r.citations_rejected })),
    );
    console.log(`\nSaved run ${runId}. Open /evals on your site to see it.`);
  }

  // CSV for hand scoring: fill in human_correct (true/false) on answerable rows, then use --compare.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(root, 'eval', `results_${stamp}.csv`);
  const cols = ['run_id', 'eval_id', 'bucket', 'question', 'expected_behaviour', 'answer_type', 'answer', 'ae_flagged', 'type_ok', 'section_ok', 'judge_correct', 'judge_faithful', 'judge_reason', 'human_correct'];
  fs.writeFileSync(file, toCsv(out.map((r) => ({ ...r, run_id: runId, human_correct: '' })), cols));
  console.log(`Wrote ${path.relative(root, file)} (fill in human_correct, then run with --compare <file>).`);
}

const cmp = opt('compare');
(cmp ? compare(path.resolve(cmp)) : run()).catch((e) => {
  console.error(e);
  process.exit(1);
});

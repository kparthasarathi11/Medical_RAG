import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRow, startRun, runQuestion, finishRun } from '../lib/evalrun.mjs';
import { loadEvalSet } from '../lib/evalset.mjs';

const answerRow = { id: 'Q01', bucket: 'answerable', question: 'What is the boxed warning for warfarin?', expected_behaviour: 'x', expected_section: 'Boxed Warning', expect_ae: 'false' };
const okResult = { answer_type: 'answered', answer: 'a', citations: [{ section_title: 'Boxed Warning' }], ae: { flagged: false }, citations_rejected: 0, _chunks: [] };

function fakeDb() {
  const state = { runs: [], results: [], deleted: [], finished: null, abandoned: 0, evalSet: null };
  return {
    state,
    async abandonRunning() { state.abandoned += 1; },
    async upsertEvalSet(rows) { state.evalSet = rows; },
    async insertEvalRun(row) { state.runs.push(row); return 'run-1'; },
    async getEvalRun() { return { id: 'run-1', n_questions: 2 }; },
    async deleteEvalResult(r, e) { state.deleted.push([r, e]); state.results = state.results.filter((x) => !(x.run_id === r && x.eval_id === e)); },
    async insertEvalResults(rows) { state.results.push(...rows); },
    async evalResults() { return state.results; },
    async finishEvalRun(id, summary) { state.finished = { id, summary }; },
  };
}

test('evaluateRow scores a good answer and runs the judge', async () => {
  const pipeline = { ask: async () => okResult };
  const judge = async () => '{"correct": true, "faithful": true, "reason": "ok"}';
  const r = await evaluateRow({ row: answerRow, pipeline, judge });
  assert.equal(r.type_ok, true);
  assert.equal(r.section_ok, true);
  assert.equal(r.judge_correct, true);
  assert.equal(r.eval_id, 'Q01');
});

test('evaluateRow never throws: pipeline failure becomes an error row; judge failure is recorded', async () => {
  const bad = await evaluateRow({ row: answerRow, pipeline: { ask: async () => { throw new Error('429 rate limit'); } }, judge: null });
  assert.equal(bad.answer_type, 'error');
  assert.match(bad.answer, /429/);
  const noJudge = await evaluateRow({ row: answerRow, pipeline: { ask: async () => okResult }, judge: async () => { throw new Error('boom'); } });
  assert.equal(noJudge.judge_correct, null);
  assert.match(noJudge.judge_reason, /judge failed/);
});

test('start, question (idempotent retry) and finish flow', async () => {
  const db = fakeDb();
  const evalSet = [answerRow, { ...answerRow, id: 'Q02' }];
  const started = await startRun({ db, evalSet, model: 'm', judgeModel: 'j' });
  assert.deepEqual(started, { run_id: 'run-1', ids: ['Q01', 'Q02'] });
  assert.equal(db.state.abandoned, 1);
  assert.equal(db.state.runs[0].status, 'running');
  assert.equal((await startRun({ db, evalSet, model: 'm', judgeModel: 'j', limit: 1 })).ids.length, 1);

  const pipeline = { ask: async () => okResult };
  const judge = async () => '{"correct": true, "faithful": true}';
  await runQuestion({ db, pipeline, judge, evalSet, runId: 'run-1', evalId: 'Q01' });
  await runQuestion({ db, pipeline, judge, evalSet, runId: 'run-1', evalId: 'Q01' }); // retry: replaces, no duplicate
  assert.equal(db.state.results.length, 1);

  let fin = await finishRun({ db, evalSet, runId: 'run-1' });
  assert.equal(fin.ok, false);
  assert.deepEqual(fin.missing, ['Q02']);

  await runQuestion({ db, pipeline: { ask: async () => { throw new Error('429'); } }, judge, evalSet, runId: 'run-1', evalId: 'Q02' });
  fin = await finishRun({ db, evalSet, runId: 'run-1' });
  assert.equal(fin.ok, false);
  assert.deepEqual(fin.errored, ['Q02']);

  await runQuestion({ db, pipeline, judge, evalSet, runId: 'run-1', evalId: 'Q02' });
  fin = await finishRun({ db, evalSet, runId: 'run-1' });
  assert.equal(fin.ok, true);
  assert.equal(fin.summary.answerable.n, 2);
  assert.equal(db.state.finished.id, 'run-1');
});

test('runQuestion rejects unknown ids; loadEvalSet reads the real csv', async () => {
  await assert.rejects(() => runQuestion({ db: fakeDb(), pipeline: {}, judge: null, evalSet: [answerRow], runId: 'r', evalId: 'Q99' }), /Unknown/);
  const set = await loadEvalSet();
  assert.equal(set.length, 60);
  assert.equal(set[0].id, 'Q01');
});

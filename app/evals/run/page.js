import { getDb, evalConfig, loadEvalSet } from '../../../lib/server.mjs';
import EvalRunner from './EvalRunner';

export const dynamic = 'force-dynamic';

export default async function RunEvalsPage() {
  let questions = [];
  let running = null;
  let results = [];
  let error = '';
  try {
    const db = getDb();
    questions = (await loadEvalSet()).map((r) => ({ id: r.id, bucket: r.bucket, question: r.question }));
    running = await db.runningEvalRun();
    if (running) results = (await db.evalResults(running.id)) ?? [];
  } catch (e) {
    error = `Could not load: ${e?.message}`;
  }
  const cfg = evalConfig();
  return (
    <>
      <h1>Run evals</h1>
      <p className="meta">
        Answer model {cfg.model} · safety check model {cfg.aeModel || 'same as answer model'} · judge {cfg.judgeModel}. Keep this tab open while it runs.
      </p>
      {error ? <div className="error">{error}</div> : <EvalRunner questions={questions} running={running} initialResults={results} />}
    </>
  );
}

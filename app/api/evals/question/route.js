import { NextResponse } from 'next/server';
import { getDb, getPipeline, getJudge, loadEvalSet, UUID_RE } from '../../../../lib/server.mjs';
import { runQuestion } from '../../../../lib/evalrun.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Runs ONE eval question and stores its result. The browser calls this once per question.
export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  const { run_id, eval_id } = body ?? {};
  if (!UUID_RE.test(String(run_id ?? '')) || !/^Q\d{1,3}$/.test(String(eval_id ?? ''))) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    const out = await runQuestion({ db: getDb(), pipeline: getPipeline(), judge: getJudge(), evalSet: await loadEvalSet(), runId: run_id, evalId: eval_id });
    return NextResponse.json(out);
  } catch (e) {
    console.error('eval question failed:', e?.message);
    return NextResponse.json({ error: e?.message ?? 'failed' }, { status: 500 });
  }
}

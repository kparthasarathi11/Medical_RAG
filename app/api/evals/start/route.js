import { NextResponse } from 'next/server';
import { getDb, evalConfig, loadEvalSet } from '../../../../lib/server.mjs';
import { startRun } from '../../../../lib/evalrun.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Protected by middleware.js (Basic auth).
export async function POST(req) {
  let body = {};
  try { body = await req.json(); } catch { /* empty body is fine */ }
  try {
    const { model, judgeModel } = evalConfig();
    const out = await startRun({ db: getDb(), evalSet: await loadEvalSet(), model, judgeModel, limit: Number(body?.limit) || undefined });
    return NextResponse.json(out);
  } catch (e) {
    console.error('eval start failed:', e?.message);
    return NextResponse.json({ error: `Could not start: ${e?.message}` }, { status: 500 });
  }
}

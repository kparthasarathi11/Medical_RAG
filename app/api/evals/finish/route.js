import { NextResponse } from 'next/server';
import { getDb, loadEvalSet, UUID_RE } from '../../../../lib/server.mjs';
import { finishRun } from '../../../../lib/evalrun.mjs';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  if (!UUID_RE.test(String(body?.run_id ?? ''))) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try {
    const out = await finishRun({ db: getDb(), evalSet: await loadEvalSet(), runId: body.run_id, force: body.force === true });
    return NextResponse.json(out, { status: out.ok ? 200 : 409 });
  } catch (e) {
    console.error('eval finish failed:', e?.message);
    return NextResponse.json({ error: e?.message ?? 'failed' }, { status: 500 });
  }
}

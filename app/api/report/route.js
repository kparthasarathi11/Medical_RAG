import { NextResponse } from 'next/server';
import { getDb, UUID_RE } from '../../../lib/server.mjs';

export const runtime = 'nodejs';

const clip = (v, n) => String(v ?? '').trim().slice(0, n) || null;

// Adds details (drug, what happened, when) to a flagged adverse event, only while it is still 'new'.
export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const { inbox_id } = body ?? {};
  if (!UUID_RE.test(String(inbox_id ?? ''))) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    await getDb().reportSafety(inbox_id, {
      drug: clip(body.drug, 80),
      event_text: clip(body.event_text, 500),
      onset: clip(body.onset, 120),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('report failed:', e?.message);
    return NextResponse.json({ error: 'Could not save the report.' }, { status: 500 });
  }
}

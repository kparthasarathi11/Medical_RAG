import { NextResponse } from 'next/server';
import { getDb, UUID_RE } from '../../../lib/server.mjs';

export const runtime = 'nodejs';

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const { question_id, helpful } = body ?? {};
  if (!UUID_RE.test(String(question_id ?? '')) || typeof helpful !== 'boolean') {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    await getDb().patchQuestion(question_id, { helpful });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('feedback failed:', e?.message);
    return NextResponse.json({ error: 'Could not save feedback.' }, { status: 500 });
  }
}

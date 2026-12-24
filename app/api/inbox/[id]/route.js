import { NextResponse } from 'next/server';
import { getDb, UUID_RE } from '../../../../lib/server.mjs';

export const runtime = 'nodejs';

// Reviewer action. Protected by middleware.js (HTTP Basic auth with ADMIN_PASSWORD).
export async function PATCH(req, { params }) {
  const { id } = await params;
  if (!UUID_RE.test(String(id))) return NextResponse.json({ error: 'Invalid id.' }, { status: 400 });
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const patch = {};
  if (body?.status !== undefined) {
    if (!['new', 'reviewed'].includes(body.status)) return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
    patch.status = body.status;
  }
  if (body?.reviewer_note !== undefined) patch.reviewer_note = String(body.reviewer_note).slice(0, 1000);
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  try {
    await getDb().reviewSafety(id, patch);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('inbox patch failed:', e?.message);
    return NextResponse.json({ error: 'Could not update.' }, { status: 500 });
  }
}

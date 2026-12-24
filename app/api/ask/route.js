import { NextResponse } from 'next/server';
import { getPipeline, rateLimited, clientIp } from '../../../lib/server.mjs';
import { UserError, ServiceError } from '../../../lib/pipeline.mjs';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req) {
  if (rateLimited(clientIp(req))) {
    return NextResponse.json({ error: 'Too many questions. Please wait a few minutes and try again.' }, { status: 429 });
  }
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    const result = await getPipeline().ask(body?.question);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof ServiceError) return NextResponse.json({ error: e.message }, { status: 503 });
    console.error('ask failed:', e?.message);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';

// HTTP Basic auth for the safety inbox and the eval runner. Any username, password = ADMIN_PASSWORD.
// If ADMIN_PASSWORD is not set, the inbox is locked (fail closed).
export const config = { matcher: ['/safety', '/safety/:path*', '/api/inbox/:path*', '/evals/run', '/api/evals/:path*'] };

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function middleware(req) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) {
    return new NextResponse('Safety inbox is locked: set ADMIN_PASSWORD.', { status: 503 });
  }
  const header = req.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    try {
      const decoded = atob(header.slice(6));
      const password = decoded.slice(decoded.indexOf(':') + 1);
      if (safeEqual(password, expected)) return NextResponse.next();
    } catch {
      /* fall through to 401 */
    }
  }
  return new NextResponse('Authentication required.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="MedInfo safety inbox"' },
  });
}

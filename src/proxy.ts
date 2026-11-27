import { NextResponse, type NextRequest } from 'next/server';

/**
 * Protected page prefixes requiring an authenticated session.
 */
const PROTECTED_PREFIXES = [
  '/dashboard',
  '/chat',
  '/compare',
  '/documents',
  '/research',
  '/tools',
  '/memories',
  '/settings',
];

const SESSION_COOKIE_NAMES = [
  'authjs.session-token',
  '__Secure-authjs.session-token',
  'next-auth.session-token',
  '__Secure-next-auth.session-token',
  'authjs.session-token.0',
  '__Secure-authjs.session-token.0',
  'next-auth.session-token.0',
  '__Secure-next-auth.session-token.0',
];

function hasSessionCookie(req: NextRequest): boolean {
  return SESSION_COOKIE_NAMES.some((name) => Boolean(req.cookies.get(name)?.value));
}

/**
 * Next.js 16 proxy boundary.
 * Performs fast cookie-presence gating before routes execute.
 * Full cryptographic session verification and authorization happen inside API routes & server pages via auth().
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasCookie = hasSessionCookie(req);

  const isProtectedPage = PROTECTED_PREFIXES.some((p) => pathname.startsWith(p));
  const isProtectedApi =
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/auth/') &&
    pathname !== '/api/health';

  if (isProtectedApi && !hasCookie) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (isProtectedPage && !hasCookie) {
    const loginUrl = new URL('/login', req.nextUrl);
    loginUrl.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

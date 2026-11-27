import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { comparisons } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth, requireComparisonAccess } from '@/lib/api/auth-guard';

export async function GET(
  req: Request,
  { params }: { params: Promise<{ comparisonId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { comparisonId } = await params;
  const access = await requireComparisonAccess(comparisonId, authResult.userId);
  if ('response' in access) return access.response;

  return NextResponse.json(access.comparison);
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ comparisonId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { comparisonId } = await params;
  const access = await requireComparisonAccess(comparisonId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    await db.delete(comparisons).where(eq(comparisons.id, comparisonId));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting comparison:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

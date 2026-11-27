import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { documentChunks } from '@/lib/db/schema/documents';
import { asc, eq } from 'drizzle-orm';
import { requireAuth, requireDocumentAccess } from '@/lib/api/auth-guard';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const { documentId } = await params;
  const access = await requireDocumentAccess(documentId, authResult.userId);
  if ('response' in access) return access.response;

  try {
    const chunks = await db.query.documentChunks.findMany({
      where: eq(documentChunks.documentId, documentId),
      orderBy: [asc(documentChunks.chunkIndex)],
      columns: {
        embedding: false,
      },
    });

    return NextResponse.json({ chunks });
  } catch (error) {
    console.error('Failed to get document chunks:', error);
    return NextResponse.json({ error: 'Failed to get chunks' }, { status: 500 });
  }
}

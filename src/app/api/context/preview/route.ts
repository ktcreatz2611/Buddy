import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assembleContext } from '@/lib/memory/context-assembler';
import {
  getUserPrimaryWorkspaceId,
  parseJson,
  requireAuth,
  requireConversationAccess,
  requireProjectAccess,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';

const previewSchema = z.object({
  conversationId: z.string().uuid().optional().or(z.literal('')),
  projectId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
  userMessage: z.string().trim().min(1).max(50000),
  modelMaxTokens: z.number().int().min(1024).max(2_000_000).optional().default(128000),
  maxOutputTokens: z.number().int().min(256).max(200_000).optional().default(4096),
});

export async function POST(request: NextRequest) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(request, previewSchema);
  if ('response' in parsed) return parsed.response;

  const { conversationId, projectId, workspaceId, userMessage, modelMaxTokens, maxOutputTokens } = parsed.data;

  try {
    let resolvedWorkspaceId = workspaceId;
    let resolvedProjectId = projectId;

    if (conversationId) {
      const convAccess = await requireConversationAccess(conversationId, authResult.userId);
      if ('response' in convAccess) return convAccess.response;
      resolvedWorkspaceId = convAccess.workspaceId;
      resolvedProjectId = convAccess.project.id;
    } else if (projectId) {
      const projAccess = await requireProjectAccess(projectId, authResult.userId);
      if ('response' in projAccess) return projAccess.response;
      resolvedWorkspaceId = projAccess.workspaceId;
    } else if (workspaceId) {
      const wsAccess = await requireWorkspaceMember(workspaceId, authResult.userId);
      if ('response' in wsAccess) return wsAccess.response;
    } else {
      resolvedWorkspaceId = (await getUserPrimaryWorkspaceId(authResult.userId)) ?? undefined;
    }

    const context = await assembleContext({
      conversationId: conversationId || '',
      userId: authResult.userId,
      projectId: resolvedProjectId,
      workspaceId: resolvedWorkspaceId,
      userMessage,
      modelMaxTokens,
      maxOutputTokens,
    });

    return NextResponse.json({ context });
  } catch (error) {
    console.error('Error assembling context:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

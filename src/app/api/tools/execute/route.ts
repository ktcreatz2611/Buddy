import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { executeTool } from '@/lib/tools/executor';
import {
  getUserPrimaryWorkspaceId,
  parseJson,
  requireAuth,
  requireProjectAccess,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';

const executeToolSchema = z.object({
  tool: z.string().trim().min(1).max(64),
  input: z.unknown().default({}),
  projectId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
});

const USER_RUNNABLE_TOOLS = [
  'calculator',
  'web_search',
  'url_retrieve',
  'file_search',
  'code_execute',
];

export async function POST(req: NextRequest) {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const bodyRes = await parseJson(req, executeToolSchema);
  if ('response' in bodyRes) return bodyRes.response;

  const { tool, input, projectId, workspaceId: explicitWorkspaceId } = bodyRes.data;

  try {
    let resolvedWorkspaceId: string | undefined;
    let resolvedProjectId: string | undefined = projectId;
    let callerRole = 'user';

    if (projectId) {
      const access = await requireProjectAccess(projectId, authRes.userId);
      if ('response' in access) return access.response;
      resolvedWorkspaceId = access.workspaceId;
      resolvedProjectId = access.project.id;
      callerRole = access.member.role;
    } else if (explicitWorkspaceId) {
      const access = await requireWorkspaceMember(explicitWorkspaceId, authRes.userId);
      if ('response' in access) return access.response;
      resolvedWorkspaceId = explicitWorkspaceId;
      callerRole = access.member.role;
    } else {
      const primaryWorkspaceId = await getUserPrimaryWorkspaceId(authRes.userId);
      if (primaryWorkspaceId) {
        resolvedWorkspaceId = primaryWorkspaceId;
      }
    }

    const result = await executeTool(tool, input, {
      userId: authRes.userId,
      workspaceId: resolvedWorkspaceId,
      projectId: resolvedProjectId,
      remainingBudget: { turns: 1, tokens: 10000, wallClockMs: 15000 },
      timeout: 15000,
      callerRole,
      allowedTools: USER_RUNNABLE_TOOLS,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('[POST /api/tools/execute] Error:', error);
    return NextResponse.json(
      { error: 'Internal server error during tool execution' },
      { status: 500 },
    );
  }
}

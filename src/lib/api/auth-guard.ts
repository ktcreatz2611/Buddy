import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  workspaceMembers,
  projects,
  conversations,
  messages,
  documents,
  comparisons,
  researchSessions,
  memories,
  auditEvents,
  workspaces,
} from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

export interface AuthFailure {
  response: NextResponse;
  userId?: never;
  data?: never;
  member?: never;
  workspaceId?: never;
  project?: never;
  conversation?: never;
  message?: never;
  document?: never;
  researchSession?: never;
  comparison?: never;
  memory?: never;
}

type GuardResult<T> = (T & { response?: never }) | AuthFailure;

function fail(message: string, status: number, extra?: Record<string, unknown>): AuthFailure {
  return {
    response: NextResponse.json(extra ? { error: message, ...extra } : { error: message }, { status }),
  };
}

export const uuidSchema = z.string().uuid();

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidSchema.safeParse(value).success;
}

export async function requireAuth(): Promise<
  GuardResult<{ userId: string; email?: string | null; name?: string | null }>
> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return fail('Unauthorized', 401);
    }
    return {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
    };
  } catch {
    return fail('Unauthorized', 401);
  }
}

export async function parseJson<T extends z.ZodTypeAny>(
  req: Request,
  schema: T,
): Promise<GuardResult<{ data: z.infer<T> }>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail('Invalid JSON body', 400);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return fail('Validation error', 400, { details: parsed.error.flatten() });
  }
  return { data: parsed.data };
}

export async function requireWorkspaceMember(workspaceId: string, userId: string) {
  if (!isValidUuid(workspaceId)) {
    return fail('Invalid workspaceId', 400);
  }
  const member = await db.query.workspaceMembers.findFirst({
    where: and(
      eq(workspaceMembers.workspaceId, workspaceId),
      eq(workspaceMembers.userId, userId),
    ),
  });
  if (!member) {
    return fail('Forbidden', 403);
  }
  const ok: { member: typeof member; response?: never } = { member };
  return ok;
}

export async function requireProjectAccess(projectId: string, userId: string) {
  if (!isValidUuid(projectId)) {
    return fail('Invalid projectId', 400);
  }
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, projectId),
  });
  if (!project) {
    return fail('Project not found', 404);
  }
  const memberCheck = await requireWorkspaceMember(project.workspaceId, userId);
  if ('response' in memberCheck && memberCheck.response) {
    return { response: memberCheck.response } as AuthFailure;
  }
  const ok: {
    project: typeof project;
    workspaceId: string;
    member: NonNullable<typeof memberCheck.member>;
    response?: never;
  } = {
    project,
    workspaceId: project.workspaceId,
    member: memberCheck.member!,
  };
  return ok;
}

export async function requireConversationAccess(conversationId: string, userId: string) {
  if (!isValidUuid(conversationId)) {
    return fail('Invalid conversationId', 400);
  }
  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
    with: { project: true },
  });
  if (!conversation) {
    return fail('Conversation not found', 404);
  }
  const memberCheck = await requireWorkspaceMember(conversation.project.workspaceId, userId);
  if ('response' in memberCheck && memberCheck.response) {
    return { response: memberCheck.response } as AuthFailure;
  }
  const ok: {
    conversation: typeof conversation;
    project: typeof conversation.project;
    workspaceId: string;
    member: NonNullable<typeof memberCheck.member>;
    response?: never;
  } = {
    conversation,
    project: conversation.project,
    workspaceId: conversation.project.workspaceId,
    member: memberCheck.member!,
  };
  return ok;
}

export async function requireMessageAccess(messageId: string, userId: string) {
  if (!isValidUuid(messageId)) {
    return fail('Invalid messageId', 400);
  }
  const message = await db.query.messages.findFirst({
    where: eq(messages.id, messageId),
    with: {
      conversation: {
        with: { project: true },
      },
    },
  });
  if (!message) {
    return fail('Message not found', 404);
  }
  const memberCheck = await requireWorkspaceMember(message.conversation.project.workspaceId, userId);
  if ('response' in memberCheck && memberCheck.response) {
    return { response: memberCheck.response } as AuthFailure;
  }
  const ok: {
    message: typeof message;
    conversation: typeof message.conversation;
    workspaceId: string;
    member: NonNullable<typeof memberCheck.member>;
    response?: never;
  } = {
    message,
    conversation: message.conversation,
    workspaceId: message.conversation.project.workspaceId,
    member: memberCheck.member!,
  };
  return ok;
}

export async function requireDocumentAccess(documentId: string, userId: string) {
  if (!isValidUuid(documentId)) {
    return fail('Invalid documentId', 400);
  }
  const document = await db.query.documents.findFirst({
    where: eq(documents.id, documentId),
    with: { project: true },
  });
  if (!document) {
    return fail('Document not found', 404);
  }
  const memberCheck = await requireWorkspaceMember(document.project.workspaceId, userId);
  if ('response' in memberCheck && memberCheck.response) {
    return { response: memberCheck.response } as AuthFailure;
  }
  const ok: {
    document: typeof document;
    workspaceId: string;
    member: NonNullable<typeof memberCheck.member>;
    response?: never;
  } = {
    document,
    workspaceId: document.project.workspaceId,
    member: memberCheck.member!,
  };
  return ok;
}

export async function requireResearchAccess(sessionId: string, userId: string) {
  if (!isValidUuid(sessionId)) {
    return fail('Invalid sessionId', 400);
  }
  const researchSession = await db.query.researchSessions.findFirst({
    where: eq(researchSessions.id, sessionId),
    with: { project: true },
  });
  if (!researchSession) {
    return fail('Research session not found', 404);
  }
  const memberCheck = await requireWorkspaceMember(researchSession.project.workspaceId, userId);
  if ('response' in memberCheck && memberCheck.response) {
    return { response: memberCheck.response } as AuthFailure;
  }
  const ok: {
    researchSession: typeof researchSession;
    workspaceId: string;
    member: NonNullable<typeof memberCheck.member>;
    response?: never;
  } = {
    researchSession,
    workspaceId: researchSession.project.workspaceId,
    member: memberCheck.member!,
  };
  return ok;
}

export async function requireComparisonAccess(comparisonId: string, userId: string) {
  if (!isValidUuid(comparisonId)) {
    return fail('Invalid comparisonId', 400);
  }
  const comparison = await db.query.comparisons.findFirst({
    where: eq(comparisons.id, comparisonId),
    with: { responses: true },
  });
  if (!comparison) {
    return fail('Comparison not found', 404);
  }

  let workspaceId: string;
  if (comparison.conversationId) {
    const convAccess = await requireConversationAccess(comparison.conversationId, userId);
    if ('response' in convAccess && convAccess.response) {
      return { response: convAccess.response } as AuthFailure;
    }
    workspaceId = convAccess.workspaceId!;
  } else {
    const ownershipEvent = await db.query.auditEvents.findFirst({
      where: and(
        eq(auditEvents.entityType, 'comparison'),
        eq(auditEvents.entityId, comparisonId),
      ),
    });
    if (!ownershipEvent?.workspaceId) {
      return fail('Forbidden', 403);
    }
    const memberCheck = await requireWorkspaceMember(ownershipEvent.workspaceId, userId);
    if ('response' in memberCheck && memberCheck.response) {
      return { response: memberCheck.response } as AuthFailure;
    }
    workspaceId = ownershipEvent.workspaceId;
  }

  const ok: {
    comparison: typeof comparison;
    workspaceId: string;
    response?: never;
  } = { comparison, workspaceId };
  return ok;
}

export async function requireMemoryAccess(memoryId: string, userId: string) {
  if (!isValidUuid(memoryId)) {
    return fail('Invalid memoryId', 400);
  }
  const memory = await db.query.memories.findFirst({
    where: eq(memories.id, memoryId),
  });
  if (!memory) {
    return fail('Memory not found', 404);
  }

  let workspaceId: string | null = null;
  if (memory.scope === 'global') {
    if (memory.scopeId !== userId) {
      return fail('Forbidden', 403);
    }
  } else {
    if (!memory.scopeId) {
      return fail('Forbidden', 403);
    }
    if (memory.scope === 'workspace') {
      const res = await requireWorkspaceMember(memory.scopeId, userId);
      if ('response' in res && res.response) {
        return { response: res.response } as AuthFailure;
      }
      workspaceId = memory.scopeId;
    } else if (memory.scope === 'project') {
      const res = await requireProjectAccess(memory.scopeId, userId);
      if ('response' in res && res.response) {
        return { response: res.response } as AuthFailure;
      }
      workspaceId = res.workspaceId!;
    } else {
      const res = await requireConversationAccess(memory.scopeId, userId);
      if ('response' in res && res.response) {
        return { response: res.response } as AuthFailure;
      }
      workspaceId = res.workspaceId!;
    }
  }

  const ok: {
    memory: typeof memory;
    workspaceId: string | null;
    response?: never;
  } = { memory, workspaceId };
  return ok;
}

export async function getUserPrimaryWorkspaceId(userId: string): Promise<string | null> {
  const membership = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId))
    .limit(1);

  return membership[0]?.workspaceId ?? null;
}

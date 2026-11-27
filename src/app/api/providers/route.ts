import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { providers, models, credentials } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  getUserPrimaryWorkspaceId,
  parseJson,
  requireAuth,
  requireWorkspaceMember,
} from '@/lib/api/auth-guard';
import { validateProviderBaseUrl } from '@/lib/tools/ssrf-guard';
import { logAuditEvent } from '@/lib/usage/audit-logger';

export const dynamic = 'force-dynamic';

const createProviderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(['openai', 'anthropic', 'google', 'groq', 'deepseek', 'openrouter', 'cerebras', 'ollama', 'lmstudio', 'custom']),
  baseUrl: z.string().trim().url().optional().or(z.literal('')),
});

export async function GET(request: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  try {
    const { searchParams } = new URL(request.url);
    const requestedWsId = searchParams.get('workspaceId');
    let workspaceId: string | null = null;

    if (requestedWsId) {
      const check = await requireWorkspaceMember(requestedWsId, authResult.userId);
      if ('response' in check) return check.response;
      workspaceId = requestedWsId;
    } else {
      workspaceId = await getUserPrimaryWorkspaceId(authResult.userId);
    }

    const [allProviders, allModels, workspaceCreds] = await Promise.all([
      db.select().from(providers),
      db.select().from(models),
      workspaceId
        ? db
            .select({ providerId: credentials.providerId })
            .from(credentials)
            .where(eq(credentials.workspaceId, workspaceId))
        : Promise.resolve([]),
    ]);

    const configuredSet = new Set(workspaceCreds.map((c) => c.providerId));
    const modelsByProvider = new Map<string, typeof allModels>();
    for (const m of allModels) {
      const list = modelsByProvider.get(m.providerId) ?? [];
      list.push(m);
      modelsByProvider.set(m.providerId, list);
    }

    const providerList = allProviders.map((provider) => {
      const providerModels = modelsByProvider.get(provider.id) ?? [];
      return {
        ...provider,
        modelsCount: providerModels.length,
        models: providerModels,
        configured: configuredSet.has(provider.id),
        status: provider.isEnabled ? 'active' : 'inactive',
      };
    });

    return NextResponse.json(providerList);
  } catch (error) {
    console.error('Error fetching providers:', error);
    return NextResponse.json({ error: 'Failed to fetch providers' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authResult = await requireAuth();
  if ('response' in authResult) return authResult.response;

  const parsed = await parseJson(request, createProviderSchema);
  if ('response' in parsed) return parsed.response;

  const { name, type, baseUrl } = parsed.data;
  const cleanBaseUrl = baseUrl?.trim() || null;

  if (type === 'custom' && !cleanBaseUrl) {
    return NextResponse.json({ error: 'Base URL is required for custom providers' }, { status: 400 });
  }

  if (cleanBaseUrl) {
    const ssrfCheck = await validateProviderBaseUrl(cleanBaseUrl, type);
    if (!ssrfCheck.allowed) {
      return NextResponse.json({ error: `Invalid base URL: ${ssrfCheck.reason}` }, { status: 400 });
    }
  }

  try {
    const [provider] = await db
      .insert(providers)
      .values({
        name,
        type,
        baseUrl: cleanBaseUrl,
        isEnabled: true,
      })
      .returning();

    const workspaceId = await getUserPrimaryWorkspaceId(authResult.userId);
    await logAuditEvent({
      action: 'provider.create',
      userId: authResult.userId,
      workspaceId: workspaceId ?? undefined,
      resourceType: 'provider',
      resourceId: provider.id,
      metadata: { name, type },
    });

    return NextResponse.json(provider, { status: 201 });
  } catch (error) {
    console.error('Error creating provider:', error);
    return NextResponse.json({ error: 'Failed to create provider' }, { status: 500 });
  }
}

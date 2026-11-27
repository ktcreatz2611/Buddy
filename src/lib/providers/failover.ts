import { db } from '@/lib/db';
import { credentials, models, providers, messages, conversations } from '@/lib/db/schema';
import { and, eq, ne } from 'drizzle-orm';
import { decryptApiKey } from '@/lib/security/encryption';
import type { ProviderError } from './types';

export interface FailoverCandidate {
  providerId: string;
  providerType: string;
  providerName: string;
  baseUrl: string | null;
  modelId: string;
  modelKey: string;
  modelName: string;
  maxContextTokens: number;
  maxOutputTokens: number;
  inputPricePerMToken: string | null;
  outputPricePerMToken: string | null;
  credentialId: string;
  apiKey: string;
}

const FAILOVER_ELIGIBLE_ERRORS = new Set<ProviderError['type']>([
  'rate_limit',
  'provider_outage',
  'timeout',
  'context_exceeded',
]);

export function shouldTriggerFailover(error: ProviderError): boolean {
  return FAILOVER_ELIGIBLE_ERRORS.has(error.type);
}

/**
 * Finds an enabled fallback model in the workspace whose provider has valid credentials.
 */
export async function findFallbackCandidate(options: {
  workspaceId: string;
  excludeProviderId: string;
  excludeModelId: string;
}): Promise<FailoverCandidate | null> {
  const workspaceCreds = await db
    .select({
      credentialId: credentials.id,
      encryptedApiKey: credentials.encryptedApiKey,
      providerId: providers.id,
      providerType: providers.type,
      providerName: providers.name,
      baseUrl: providers.baseUrl,
      providerEnabled: providers.isEnabled,
    })
    .from(credentials)
    .innerJoin(providers, eq(credentials.providerId, providers.id))
    .where(
      and(
        eq(credentials.workspaceId, options.workspaceId),
        ne(credentials.providerId, options.excludeProviderId),
      ),
    );

  for (const cred of workspaceCreds) {
    if (!cred.providerEnabled) continue;

    const candidateModels = await db
      .select()
      .from(models)
      .where(and(eq(models.providerId, cred.providerId), eq(models.isEnabled, true)))
      .limit(5);

    const picked = candidateModels.find((m) => m.id !== options.excludeModelId);
    if (!picked) continue;

    try {
      const apiKey = decryptApiKey(cred.encryptedApiKey);
      return {
        providerId: cred.providerId,
        providerType: cred.providerType,
        providerName: cred.providerName,
        baseUrl: cred.baseUrl,
        modelId: picked.id,
        modelKey: picked.modelId,
        modelName: picked.name,
        maxContextTokens: picked.maxContextTokens ?? 128000,
        maxOutputTokens: picked.maxOutputTokens ?? 4096,
        inputPricePerMToken: picked.inputPricePerMToken,
        outputPricePerMToken: picked.outputPricePerMToken,
        credentialId: cred.credentialId,
        apiKey,
      };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Records a persistent failover_notice system message in the conversation tree.
 */
export async function insertFailoverNotice(options: {
  conversationId: string;
  parentId: string | null;
  fromModelKey: string;
  toModelKey: string;
  reason: string;
}): Promise<string> {
  const [notice] = await db
    .insert(messages)
    .values({
      conversationId: options.conversationId,
      parentId: options.parentId,
      role: 'system',
      content: [
        {
          type: 'text',
          text: `[failover_notice] Switched from ${options.fromModelKey} to ${options.toModelKey} (${options.reason}).`,
        },
      ],
      status: 'complete',
    })
    .returning({ id: messages.id });

  await db
    .update(conversations)
    .set({ updatedAt: new Date() })
    .where(eq(conversations.id, options.conversationId));

  return notice.id;
}

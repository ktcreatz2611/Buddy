import { db } from '@/lib/db';
import {
  researchSessions,
  agentTurns,
  claims,
  evidence,
  sources,
  claimEvidence,
  researchQuestions,
} from '@/lib/db/schema/research';
import { credentials, models, providers, projects, workspaceMembers } from '@/lib/db/schema';
import { and, desc, eq } from 'drizzle-orm';
import { redis } from '@/lib/redis';
import { embedTexts } from '@/lib/documents/embedder';
import { generateReport } from './report-generator';
import { buildAnalystPrompt, buildInvestigatorPrompt } from './agents';
import { checkToolPermission, type ToolCall } from './tool-checker';
import { executeTool } from '@/lib/tools/executor';
import { decryptApiKey } from '@/lib/security/encryption';
import { resolveProviderAdapter, estimateCostForModel } from '@/lib/providers/registry';
import '@/lib/providers';
import { checkBudget, recordUsage } from '@/lib/usage/budget';
import { isValidUuid } from '@/lib/api/auth-guard';

export interface ResearchConfig {
  maxTurns?: number;
  maxTokens?: number;
  maxCost?: number;
  maxWallClockSeconds?: number;
  investigatorModelId?: string;
  analystModelId?: string;
  credentialId?: string;
}

interface ParsedTurnOutput {
  findings: string;
  answeredQuestions?: string[];
  newQuestions?: string[];
  toolRequests?: Array<{ name: string; arguments: Record<string, unknown> }>;
  claims?: Array<{
    text: string;
    confidence?: number;
    supporting?: string[];
    refuting?: string[];
  }>;
  evidence?: Array<{ excerpt: string; sourceTitle?: string; url?: string }>;
}

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function publishProgress(sessionId: string, payload: Record<string, unknown>): Promise<void> {
  try {
    await redis.publish(`research:progress:${sessionId}`, JSON.stringify(payload));
  } catch {
    // non-fatal
  }
}

function parseJsonFromResponse(rawText: string): ParsedTurnOutput {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  const candidate = fenced ? fenced[1] : trimmed;

  try {
    const parsed = JSON.parse(candidate) as Partial<ParsedTurnOutput>;
    return {
      findings: typeof parsed.findings === 'string' ? parsed.findings : rawText,
      answeredQuestions: Array.isArray(parsed.answeredQuestions) ? parsed.answeredQuestions : [],
      newQuestions: Array.isArray(parsed.newQuestions) ? parsed.newQuestions : [],
      toolRequests: Array.isArray(parsed.toolRequests) ? parsed.toolRequests : [],
      claims: Array.isArray(parsed.claims) ? parsed.claims : [],
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
    };
  } catch {
    return { findings: rawText || 'No findings produced.' };
  }
}

async function resolveResearchModel(workspaceId: string, preferredModelId?: string) {
  if (preferredModelId && isValidUuid(preferredModelId)) {
    const mod = await db.query.models.findFirst({
      where: eq(models.id, preferredModelId),
      with: { provider: true },
    });
    if (mod?.provider && mod.isEnabled && mod.provider.isEnabled) {
      const cred = await db.query.credentials.findFirst({
        where: and(eq(credentials.workspaceId, workspaceId), eq(credentials.providerId, mod.provider.id)),
      });
      if (cred) {
        return { model: mod, provider: mod.provider, cred };
      }
    }
  }

  // Fallback to any configured & enabled model in the workspace
  const workspaceCreds = await db
    .select()
    .from(credentials)
    .innerJoin(providers, eq(credentials.providerId, providers.id))
    .where(and(eq(credentials.workspaceId, workspaceId), eq(providers.isEnabled, true)));

  for (const row of workspaceCreds) {
    const mod = await db.query.models.findFirst({
      where: and(eq(models.providerId, row.providers.id), eq(models.isEnabled, true)),
    });
    if (mod) {
      return { model: mod, provider: row.providers, cred: row.credentials };
    }
  }

  return null;
}

export async function runOrchestrator(sessionId: string): Promise<void> {
  const session = await db.query.researchSessions.findFirst({
    where: eq(researchSessions.id, sessionId),
  });
  if (!session) throw new Error('Research session not found');

  const project = await db.query.projects.findFirst({
    where: eq(projects.id, session.projectId),
  });
  if (!project) throw new Error('Project not found');

  const ownerMember = await db.query.workspaceMembers.findFirst({
    where: eq(workspaceMembers.workspaceId, project.workspaceId),
  });
  const userId = ownerMember?.userId;

  const config = (session.config ?? {}) as ResearchConfig;
  const maxTurns = config.maxTurns ?? 12;
  const maxTokens = config.maxTokens ?? 100000;
  const maxCost = config.maxCost ?? 5.0;
  const maxWallClockSeconds = config.maxWallClockSeconds ?? 600;

  const startedAt = session.startedAt ?? new Date();
  await db
    .update(researchSessions)
    .set({ status: 'investigating', startedAt, updatedAt: new Date() })
    .where(eq(researchSessions.id, sessionId));

  await publishProgress(sessionId, { type: 'status', status: 'investigating' });

  let turnCount = session.turnCount ?? 0;
  let totalTokensUsed = session.totalTokensUsed ?? 0;
  let totalCostEstimate = Number(session.totalCostEstimate ?? 0) || 0;
  const recentToolCalls: ToolCall[] = [];
  let recentObservations: Array<{ tool: string; result: unknown }> = [];

  try {
    while (true) {
      const cancelFlag = await redis.get(`research:cancel:${sessionId}`);
      if (cancelFlag) {
        await db
          .update(researchSessions)
          .set({ status: 'cancelled', completedAt: new Date(), updatedAt: new Date() })
          .where(eq(researchSessions.id, sessionId));
        await publishProgress(sessionId, { type: 'status', status: 'cancelled' });
        return;
      }

      const elapsedSeconds = (Date.now() - startedAt.getTime()) / 1000;
      if (
        turnCount >= maxTurns ||
        totalTokensUsed >= maxTokens ||
        totalCostEstimate >= maxCost ||
        elapsedSeconds >= maxWallClockSeconds
      ) {
        break;
      }

      const budgetCheck = await checkBudget(project.workspaceId);
      if (!budgetCheck.allowed) {
        break;
      }

      const openQs = await db.query.researchQuestions.findMany({
        where: and(eq(researchQuestions.sessionId, sessionId), eq(researchQuestions.status, 'open')),
      });
      if (openQs.length === 0 && turnCount > 0) {
        break;
      }

      // Check diminishing returns across recent same-role turns
      const recentTurns = await db.query.agentTurns.findMany({
        where: eq(agentTurns.sessionId, sessionId),
        orderBy: [desc(agentTurns.createdAt)],
        limit: 4,
      });

      if (recentTurns.length >= 4) {
        const texts = recentTurns.slice(0, 3).map((t) => JSON.stringify(t.content));
        const embeddings = await embedTexts(texts);
        if (embeddings.length === 3) {
          const sim1 = cosineSimilarity(embeddings[0], embeddings[1]);
          const sim2 = cosineSimilarity(embeddings[1], embeddings[2]);
          if (sim1 > 0.94 && sim2 > 0.94) {
            break;
          }
        }
      }

      const role: 'investigator' | 'analyst' = turnCount % 2 === 0 ? 'investigator' : 'analyst';
      const preferredModelId = role === 'investigator' ? config.investigatorModelId : config.analystModelId;
      const resolved = await resolveResearchModel(project.workspaceId, preferredModelId);

      if (!resolved) {
        throw new Error('No configured AI provider credential with an enabled model found in this workspace.');
      }

      const existingClaims = await db.query.claims.findMany({ where: eq(claims.sessionId, sessionId) });
      const existingEvidence = await db.query.evidence.findMany({ where: eq(evidence.sessionId, sessionId) });

      const prompt =
        role === 'investigator'
          ? buildInvestigatorPrompt({
              sessionId,
              role,
              question: session.question,
              existingClaims: existingClaims.map((c) => ({ text: c.text, status: c.status })),
              existingEvidence: existingEvidence.slice(-10).map((e) => ({ excerpt: e.excerpt })),
              openQuestions: openQs.map((q) => q.question),
              toolObservations: recentObservations,
            })
          : buildAnalystPrompt({
              sessionId,
              role,
              question: session.question,
              existingClaims: existingClaims.map((c) => ({ text: c.text, status: c.status })),
              existingEvidence: existingEvidence.slice(-10).map((e) => ({ excerpt: e.excerpt })),
              openQuestions: openQs.map((q) => q.question),
              toolObservations: recentObservations,
            });

      const apiKey = decryptApiKey(resolved.cred.encryptedApiKey);
      const adapter = resolveProviderAdapter(resolved.provider);
      const abortController = new AbortController();

      let rawText = '';
      let turnUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

      for await (const ev of adapter.chatStream(
        {
          model: resolved.model.modelId,
          messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
          signal: abortController.signal,
        },
        apiKey,
      )) {
        if (await redis.get(`research:cancel:${sessionId}`)) {
          abortController.abort();
          await db
            .update(researchSessions)
            .set({ status: 'cancelled', completedAt: new Date(), updatedAt: new Date() })
            .where(eq(researchSessions.id, sessionId));
          await publishProgress(sessionId, { type: 'status', status: 'cancelled' });
          return;
        }
        if (ev.type === 'text-delta') {
          rawText += ev.textDelta;
        } else if (ev.type === 'finish') {
          turnUsage = ev.usage;
        } else if (ev.type === 'error') {
          throw new Error(ev.error.message);
        }
      }

      const parsedOutput = parseJsonFromResponse(rawText);

      // Execute requested tools with permission & loop checks
      const nextObservations: Array<{ tool: string; result: unknown }> = [];
      for (const reqTool of (parsedOutput.toolRequests ?? []).slice(0, 3)) {
        const toolCall: ToolCall = { name: reqTool.name, arguments: reqTool.arguments ?? {} };
        const perm = checkToolPermission(
          toolCall,
          role,
          {
            turns: maxTurns - turnCount,
            tokens: maxTokens - totalTokensUsed,
            wallClockMs: Math.max(1000, (maxWallClockSeconds - elapsedSeconds) * 1000),
          },
          recentToolCalls,
        );
        if (!perm.allowed) {
          nextObservations.push({ tool: toolCall.name, result: { denied: perm.reason } });
          continue;
        }
        recentToolCalls.push(toolCall);
        const toolResult = await executeTool(toolCall.name, toolCall.arguments, {
          userId: userId || project.workspaceId,
          workspaceId: project.workspaceId,
          projectId: project.id,
          sessionId,
          remainingBudget: {
            turns: maxTurns - turnCount,
            tokens: maxTokens - totalTokensUsed,
            wallClockMs: 15000,
          },
          timeout: 10000,
          callerRole: role,
          allowedTools: ['web_search', 'url_retrieve', 'file_search', 'calculator'],
        });
        nextObservations.push({ tool: toolCall.name, result: toolResult.success ? toolResult.data : toolResult.error });
      }
      recentObservations = nextObservations;

      // Persist agent turn
      const [insertedTurn] = await db
        .insert(agentTurns)
        .values({
          sessionId,
          role,
          content: parsedOutput,
          modelId: resolved.model.id,
          tokenUsage: {
            promptTokens: turnUsage.inputTokens,
            completionTokens: turnUsage.outputTokens,
            total: turnUsage.totalTokens,
          },
        })
        .returning();

      // Persist sources & evidence
      const evidenceByExcerpt = new Map<string, string>();
      for (const evItem of parsedOutput.evidence ?? []) {
        if (!evItem.excerpt) continue;
        const [src] = await db
          .insert(sources)
          .values({
            sessionId,
            url: evItem.url || null,
            title: evItem.sourceTitle || evItem.url || 'Source',
          })
          .returning();

        const [evRow] = await db
          .insert(evidence)
          .values({
            sessionId,
            sourceId: src.id,
            excerpt: evItem.excerpt,
          })
          .returning();
        evidenceByExcerpt.set(evItem.excerpt, evRow.id);
      }

      // Persist claims and contradiction status
      for (const claimItem of parsedOutput.claims ?? []) {
        if (!claimItem.text) continue;
        const supCount = claimItem.supporting?.length ?? 0;
        const refCount = claimItem.refuting?.length ?? 0;
        let status: 'verified' | 'probable' | 'uncertain' | 'conflicting' = 'uncertain';
        if (supCount > 0 && refCount > 0) status = 'conflicting';
        else if (supCount >= 2) status = 'verified';
        else if (supCount === 1) status = 'probable';

        const conf =
          typeof claimItem.confidence === 'number' && Number.isFinite(claimItem.confidence)
            ? Math.min(1, Math.max(0, claimItem.confidence))
            : 0.5;

        const [insertedClaim] = await db
          .insert(claims)
          .values({
            sessionId,
            text: claimItem.text,
            status,
            confidence: conf.toFixed(2),
            createdByTurnId: insertedTurn.id,
          })
          .returning();

        for (const excerptText of [...(claimItem.supporting ?? []), ...(claimItem.refuting ?? [])]) {
          const evId = evidenceByExcerpt.get(excerptText);
          if (evId) {
            await db
              .insert(claimEvidence)
              .values({ claimId: insertedClaim.id, evidenceId: evId })
              .onConflictDoNothing();
          }
        }
      }

      // Mark answered questions & add new follow-up questions
      for (const answeredText of parsedOutput.answeredQuestions ?? []) {
        const matchQ = openQs.find((q) => q.question.toLowerCase() === answeredText.toLowerCase());
        if (matchQ) {
          await db
            .update(researchQuestions)
            .set({ status: 'answered' })
            .where(eq(researchQuestions.id, matchQ.id));
        }
      }

      for (const newQ of (parsedOutput.newQuestions ?? []).slice(0, 3)) {
        if (newQ.trim()) {
          await db.insert(researchQuestions).values({
            sessionId,
            question: newQ.trim(),
            priority: 1,
          });
        }
      }

      const cost = estimateCostForModel(turnUsage, adapter, resolved.model.modelId, resolved.model);
      const turnCost = cost?.totalCost ?? 0;

      if (userId) {
        await recordUsage({
          workspaceId: project.workspaceId,
          userId,
          providerId: resolved.provider.id,
          modelId: resolved.model.id,
          researchSessionId: sessionId,
          operation: `research_${role}`,
          inputTokens: turnUsage.inputTokens,
          outputTokens: turnUsage.outputTokens,
          totalTokens: turnUsage.totalTokens,
          costEstimate: turnCost,
        });
      }

      turnCount++;
      totalTokensUsed += turnUsage.totalTokens;
      totalCostEstimate += turnCost;

      const nextStatus = role === 'investigator' ? 'analyzing' : 'investigating';
      await db
        .update(researchSessions)
        .set({
          status: nextStatus,
          turnCount,
          totalTokensUsed,
          totalCostEstimate: totalCostEstimate.toFixed(6),
          updatedAt: new Date(),
        })
        .where(eq(researchSessions.id, sessionId));

      await publishProgress(sessionId, {
        type: 'turn',
        turnId: insertedTurn.id,
        role,
        turnCount,
        totalTokensUsed,
        status: nextStatus,
      });
    }

    // Check cancellation right before synthesizing
    if (await redis.get(`research:cancel:${sessionId}`)) {
      await db
        .update(researchSessions)
        .set({ status: 'cancelled', completedAt: new Date(), updatedAt: new Date() })
        .where(eq(researchSessions.id, sessionId));
      await publishProgress(sessionId, { type: 'status', status: 'cancelled' });
      return;
    }

    await db
      .update(researchSessions)
      .set({ status: 'synthesizing', updatedAt: new Date() })
      .where(eq(researchSessions.id, sessionId));
    await publishProgress(sessionId, { type: 'status', status: 'synthesizing' });

    const report = await generateReport(sessionId);
    try {
      await redis.set(`research:report:${sessionId}`, JSON.stringify(report), 'EX', 60 * 60 * 24 * 30);
    } catch {
      // non-fatal
    }

    await db
      .update(researchSessions)
      .set({ status: 'complete', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(researchSessions.id, sessionId));
    await publishProgress(sessionId, { type: 'status', status: 'complete' });
    await publishProgress(sessionId, { type: 'done' });
  } finally {
    await redis.del(`research:cancel:${sessionId}`).catch(() => {});
  }
}

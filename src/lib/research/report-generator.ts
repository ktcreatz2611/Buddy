import { db } from '@/lib/db';
import {
  researchSessions,
  claims,
  sources,
  agentTurns,
  researchQuestions,
} from '@/lib/db/schema/research';
import { toolCalls } from '@/lib/db/schema/audit';
import { models } from '@/lib/db/schema/providers';
import { eq, inArray } from 'drizzle-orm';

export interface ResearchReport {
  title: string;
  executiveSummary: string;
  researchQuestions: string[];
  methodology: { agents: string[]; tools: string[]; turns: number; models: string[] };
  keyFindings: Array<{ finding: string; status: string; confidence: string; evidenceCount: number }>;
  conflictingEvidence: Array<{ claim: string; supporting: string[]; refuting: string[] }>;
  analysis: string;
  limitations: string[];
  conclusion: string;
  sources: Array<{ url?: string; title?: string; publisher?: string; retrievedAt: string }>;
  totalTokensUsed: number;
  generatedAt: string;
}

export async function generateReport(sessionId: string): Promise<ResearchReport> {
  const session = await db.query.researchSessions.findFirst({
    where: eq(researchSessions.id, sessionId),
  });
  if (!session) throw new Error('Session not found');

  const [sessionClaims, sessionSources, questions, turns, calls] = await Promise.all([
    db.query.claims.findMany({
      where: eq(claims.sessionId, sessionId),
      with: {
        evidenceLinks: {
          with: { evidence: true },
        },
      },
    }),
    db.query.sources.findMany({ where: eq(sources.sessionId, sessionId) }),
    db.query.researchQuestions.findMany({ where: eq(researchQuestions.sessionId, sessionId) }),
    db.query.agentTurns.findMany({ where: eq(agentTurns.sessionId, sessionId) }),
    db.query.toolCalls.findMany({ where: eq(toolCalls.sessionId, sessionId) }),
  ]);

  const modelIds = [...new Set(turns.map((t) => t.modelId).filter((id): id is string => Boolean(id)))];
  const modelRecords =
    modelIds.length > 0
      ? await db.select({ name: models.name }).from(models).where(inArray(models.id, modelIds))
      : [];

  const turnFindings = turns
    .map((t) => {
      const content = t.content as { findings?: string } | null;
      return typeof content?.findings === 'string' ? `[${t.role}] ${content.findings}` : '';
    })
    .filter(Boolean);

  const conflictingEvidence = sessionClaims
    .filter((c) => c.status === 'conflicting')
    .map((c) => {
      const excerpts = c.evidenceLinks.map((l) => l.evidence.excerpt);
      return {
        claim: c.text,
        supporting: excerpts.slice(0, Math.ceil(excerpts.length / 2)),
        refuting: excerpts.slice(Math.ceil(excerpts.length / 2)),
      };
    });

  const verifiedCount = sessionClaims.filter((c) => c.status === 'verified').length;
  const probableCount = sessionClaims.filter((c) => c.status === 'probable').length;
  const conflictingCount = conflictingEvidence.length;

  const executiveSummary =
    turnFindings.length > 0
      ? `Investigation of "${session.question}" completed across ${session.turnCount ?? turns.length} agent turns, identifying ${sessionClaims.length} structured claims (${verifiedCount} verified, ${probableCount} probable, ${conflictingCount} conflicting) backed by ${sessionSources.length} sources.`
      : `Research session on "${session.question}" completed with ${sessionClaims.length} recorded claims.`;

  const analysis =
    turnFindings.length > 0
      ? turnFindings.join('\n\n')
      : 'No detailed agent turn findings were recorded during this session.';

  const conclusion =
    sessionClaims.length > 0
      ? `Based on ${sessionSources.length} retrieved sources, the strongest supported findings are reflected under Verified and Probable claims${conflictingCount > 0 ? `, while ${conflictingCount} conflicting claim(s) require further verification` : ''}.`
      : 'Insufficient evidence was gathered to establish verified conclusions.';

  const usedTools = [...new Set(calls.map((c) => c.toolName))];

  return {
    title: session.title || session.question,
    executiveSummary,
    researchQuestions: questions.map((q) => q.question),
    methodology: {
      agents: [...new Set(turns.map((t) => t.role))],
      tools: usedTools,
      turns: session.turnCount ?? turns.length,
      models: modelRecords.map((m) => m.name),
    },
    keyFindings: sessionClaims.map((c) => ({
      finding: c.text,
      status: c.status,
      confidence: c.confidence?.toString() || '0',
      evidenceCount: c.evidenceLinks.length,
    })),
    conflictingEvidence,
    analysis,
    limitations: [
      'Findings are bounded by session turn, token, and wall-clock budgets.',
      ...(usedTools.length === 0 ? ['No external search tools executed during this session.'] : []),
    ],
    conclusion,
    sources: sessionSources.map((s) => ({
      url: s.url || undefined,
      title: s.title || undefined,
      publisher: s.publisher || undefined,
      retrievedAt: (s.retrievedAt ?? session.createdAt).toISOString(),
    })),
    totalTokensUsed: session.totalTokensUsed ?? 0,
    generatedAt: (session.completedAt ?? new Date()).toISOString(),
  };
}

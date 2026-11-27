export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolCheckResult {
  allowed: boolean;
  reason?: string;
}

const INVESTIGATOR_TOOLS = new Set(['web_search', 'url_retrieve', 'calculator']);
const ANALYST_TOOLS = new Set(['web_search', 'url_retrieve', 'file_search', 'calculator']);

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

export function checkToolPermission(
  toolCall: ToolCall,
  agentRole: 'investigator' | 'analyst',
  remainingBudget: { turns: number; tokens: number; wallClockMs?: number },
  recentCalls: ToolCall[],
): ToolCheckResult {
  if (
    remainingBudget.turns <= 0 ||
    remainingBudget.tokens <= 0 ||
    (remainingBudget.wallClockMs !== undefined && remainingBudget.wallClockMs <= 0)
  ) {
    return { allowed: false, reason: 'Budget exhausted' };
  }

  if (agentRole === 'investigator' && !INVESTIGATOR_TOOLS.has(toolCall.name)) {
    return { allowed: false, reason: `Investigator cannot use tool ${toolCall.name}` };
  }

  if (agentRole === 'analyst' && !ANALYST_TOOLS.has(toolCall.name)) {
    return { allowed: false, reason: `Analyst cannot use tool ${toolCall.name}` };
  }

  const normalizedArgs = stableStringify(toolCall.arguments);
  const loopCount = recentCalls.filter(
    (c) => c.name === toolCall.name && stableStringify(c.arguments) === normalizedArgs,
  ).length;

  if (loopCount >= 3) {
    return { allowed: false, reason: 'Tool call loop detected' };
  }

  return { allowed: true };
}

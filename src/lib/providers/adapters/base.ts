import {
  generateText,
  streamText,
  tool,
  type CoreMessage,
  type LanguageModelV1,
  type ToolSet,
  type UserContent,
  type AssistantContent,
  type ToolContent,
} from 'ai';
import type {
  ContentBlock,
  CostEstimate,
  FinishReason,
  NormalizedChatRequest,
  NormalizedMessage,
  NormalizedStreamEvent,
  ProviderError,
  TokenUsage,
} from '../types';

const VALID_FINISH_REASONS = new Set<FinishReason>([
  'stop',
  'length',
  'content-filter',
  'tool-calls',
  'error',
  'other',
]);

export function sanitizeTokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

export function normalizeUsage(usage?: {
  promptTokens?: unknown;
  completionTokens?: unknown;
  totalTokens?: unknown;
}): TokenUsage {
  const inputTokens = sanitizeTokenCount(usage?.promptTokens);
  const outputTokens = sanitizeTokenCount(usage?.completionTokens);
  const rawTotal = sanitizeTokenCount(usage?.totalTokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: rawTotal > 0 ? rawTotal : inputTokens + outputTokens,
  };
}

export function normalizeFinishReason(reason: unknown): FinishReason {
  if (typeof reason === 'string' && VALID_FINISH_REASONS.has(reason as FinishReason)) {
    return reason as FinishReason;
  }
  return 'other';
}

export function calculateCostFromRates(
  usage: TokenUsage,
  inputPricePerMToken: number,
  outputPricePerMToken: number,
): CostEstimate {
  const safeIn = sanitizeTokenCount(usage.inputTokens);
  const safeOut = sanitizeTokenCount(usage.outputTokens);
  const inputCost = (safeIn * inputPricePerMToken) / 1_000_000;
  const outputCost = (safeOut * outputPricePerMToken) / 1_000_000;
  return {
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
    currency: 'USD',
  };
}

function blocksToPlainText(blocks: ContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'text' && block.text) {
      parts.push(block.text);
    } else if (block.type === 'code' && block.code) {
      parts.push(`\`\`\`${block.language || ''}\n${block.code}\n\`\`\``);
    } else if (block.type === 'citation') {
      parts.push(`[Source: ${block.url || block.sourceId}] ${block.excerpt}`);
    }
  }
  return parts.join('\n');
}

/**
 * Converts normalized messages to AI SDK CoreMessages while preserving multimodal parts,
 * code blocks, tool calls, and tool results.
 */
export function toCoreMessages(
  messages: NormalizedMessage[],
  options: { consolidateSystem?: boolean; supportImages?: boolean } = {},
): { system?: string; messages: CoreMessage[] } {
  const { consolidateSystem = false, supportImages = true } = options;
  const systemParts: string[] = [];
  const coreMessages: CoreMessage[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      const sysText = blocksToPlainText(msg.content).trim();
      if (!sysText) continue;
      if (consolidateSystem) {
        systemParts.push(sysText);
      } else {
        coreMessages.push({ role: 'system', content: sysText });
      }
      continue;
    }

    if (msg.role === 'user') {
      const userParts: Exclude<UserContent, string> = [];
      for (const block of msg.content) {
        if (block.type === 'text' && block.text) {
          userParts.push({ type: 'text', text: block.text });
        } else if (block.type === 'code' && block.code) {
          userParts.push({ type: 'text', text: `\`\`\`${block.language || ''}\n${block.code}\n\`\`\`` });
        } else if (block.type === 'image' && block.url && supportImages) {
          try {
            userParts.push({ type: 'image', image: new URL(block.url) });
          } catch {
            userParts.push({ type: 'image', image: block.url });
          }
        } else if (block.type === 'citation') {
          userParts.push({ type: 'text', text: `[Source: ${block.url || block.sourceId}] ${block.excerpt}` });
        }
      }
      if (userParts.length === 0) {
        userParts.push({ type: 'text', text: '' });
      }
      coreMessages.push({
        role: 'user',
        content: userParts.length === 1 && userParts[0].type === 'text' ? userParts[0].text : userParts,
      });
      continue;
    }

    if (msg.role === 'assistant') {
      const assistantParts: Exclude<AssistantContent, string> = [];
      for (const block of msg.content) {
        if (block.type === 'text' && block.text) {
          assistantParts.push({ type: 'text', text: block.text });
        } else if (block.type === 'code' && block.code) {
          assistantParts.push({ type: 'text', text: `\`\`\`${block.language || ''}\n${block.code}\n\`\`\`` });
        } else if (block.type === 'tool_call') {
          assistantParts.push({
            type: 'tool-call',
            toolCallId: block.toolCallId,
            toolName: block.name,
            args: block.args,
          });
        }
      }
      if (assistantParts.length === 0) continue;
      coreMessages.push({
        role: 'assistant',
        content:
          assistantParts.length === 1 && assistantParts[0].type === 'text'
            ? assistantParts[0].text
            : assistantParts,
      });
      continue;
    }

    if (msg.role === 'tool') {
      const toolParts: ToolContent = [];
      for (const block of msg.content) {
        if (block.type === 'tool_result') {
          toolParts.push({
            type: 'tool-result',
            toolCallId: block.toolCallId,
            toolName: block.toolName || msg.name || 'tool',
            result: block.result,
            isError: block.isError,
          });
        }
      }
      if (toolParts.length > 0) {
        coreMessages.push({ role: 'tool', content: toolParts });
      }
    }
  }

  return {
    system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    messages: coreMessages,
  };
}

function buildAiSdkTools(tools?: NormalizedChatRequest['tools']): ToolSet | undefined {
  if (!tools || tools.length === 0) return undefined;
  const toolSet: ToolSet = {};
  for (const def of tools) {
    if (def.execute) {
      const execFn = def.execute;
      toolSet[def.name] = tool({
        description: def.description,
        parameters: def.parameters,
        execute: async (args, opts) => execFn(args as Record<string, unknown>, { abortSignal: opts.abortSignal }),
      });
    } else {
      toolSet[def.name] = tool({
        description: def.description,
        parameters: def.parameters,
      });
    }
  }
  return toolSet;
}

export function mapProviderError(err: unknown): ProviderError {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    name?: string;
    message?: string;
    statusCode?: number;
    status?: number;
    code?: string;
    responseHeaders?: Record<string, string>;
    cause?: { code?: string; message?: string };
    data?: { error?: { code?: string; type?: string; message?: string } };
  };

  const status = errObj.statusCode ?? errObj.status;
  const rawMessage = errObj.data?.error?.message || errObj.message || 'Unknown provider error';
  const lower = rawMessage.toLowerCase();
  const errCode = (errObj.data?.error?.code || errObj.data?.error?.type || errObj.code || errObj.cause?.code || '').toLowerCase();

  let retryAfterMs: number | undefined;
  const retryAfterHeader = errObj.responseHeaders?.['retry-after'];
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      retryAfterMs = Math.round(seconds * 1000);
    }
  }

  let type: ProviderError['type'] = 'unknown';

  if (errObj.name === 'AbortError' || lower.includes('aborted') || lower.includes('timeout') || status === 408 || status === 504 || errCode === 'etimedout' || errCode === 'esockettimedout') {
    type = 'timeout';
  } else if (status === 429 || errCode === 'rate_limit_exceeded' || errCode === 'resource_exhausted' || lower.includes('rate limit') || lower.includes('quota')) {
    type = 'rate_limit';
  } else if (status === 401 || status === 403 || errCode === 'invalid_api_key' || errCode === 'authentication_error') {
    type = 'auth_error';
  } else if (
    errCode === 'context_length_exceeded' ||
    lower.includes('maximum context') ||
    lower.includes('context length') ||
    lower.includes('prompt is too long') ||
    lower.includes('too many tokens')
  ) {
    type = 'context_exceeded';
  } else if (
    errCode === 'content_policy_violation' ||
    lower.includes('content policy') ||
    lower.includes('safety') ||
    lower.includes('blocked by content filter')
  ) {
    type = 'content_policy';
  } else if (
    (typeof status === 'number' && status >= 500) ||
    errCode === 'overloaded_error' ||
    errCode === 'econnreset' ||
    errCode === 'econnrefused' ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed')
  ) {
    type = 'provider_outage';
  }

  return {
    type,
    message: rawMessage,
    statusCode: status,
    retryable: type === 'rate_limit' || type === 'timeout' || type === 'provider_outage',
    retryAfterMs,
  };
}

export async function* streamLanguageModel(options: {
  model: LanguageModelV1;
  req: NormalizedChatRequest;
  supportsStreaming?: boolean;
  supportsPenalties?: boolean;
  consolidateSystem?: boolean;
  supportImages?: boolean;
}): AsyncIterable<NormalizedStreamEvent> {
  const {
    model,
    req,
    supportsStreaming = true,
    supportsPenalties = true,
    consolidateSystem = false,
    supportImages = true,
  } = options;

  const { system, messages } = toCoreMessages(req.messages, { consolidateSystem, supportImages });
  const tools = buildAiSdkTools(req.tools);

  const commonParams = {
    model,
    ...(system ? { system } : {}),
    messages,
    temperature: req.temperature,
    maxTokens: req.maxTokens,
    topP: req.topP,
    ...(supportsPenalties ? { frequencyPenalty: req.frequencyPenalty, presencePenalty: req.presencePenalty } : {}),
    ...(req.stop && req.stop.length > 0 ? { stopSequences: req.stop } : {}),
    ...(tools ? { tools, maxSteps: req.maxSteps ?? 5 } : {}),
    abortSignal: req.signal,
  };

  try {
    if (!supportsStreaming) {
      const result = await generateText(commonParams);
      if (result.text) {
        yield { type: 'text-delta', textDelta: result.text };
      }
      yield {
        type: 'finish',
        usage: normalizeUsage(result.usage),
        finishReason: normalizeFinishReason(result.finishReason),
      };
      return;
    }

    const result = streamText(commonParams);
    let sawError = false;

    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        yield { type: 'text-delta', textDelta: part.textDelta };
      } else if (part.type === 'tool-call-streaming-start') {
        yield { type: 'tool-call-start', toolCallId: part.toolCallId, toolName: part.toolName };
      } else if (part.type === 'tool-call-delta') {
        yield { type: 'tool-call-delta', toolCallId: part.toolCallId, argsDelta: part.argsTextDelta };
      } else if (part.type === 'tool-call') {
        yield { type: 'tool-call-start', toolCallId: part.toolCallId, toolName: part.toolName };
        yield {
          type: 'tool-call-complete',
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          args: (part.args ?? {}) as Record<string, unknown>,
        };
      } else if ((part as { type: string }).type === 'tool-result') {
        const resPart = part as unknown as {
          toolCallId?: string;
          toolName?: string;
          result?: unknown;
        };
        if (resPart.toolCallId && resPart.toolName) {
          yield {
            type: 'tool-result',
            toolCallId: resPart.toolCallId,
            toolName: resPart.toolName,
            result: resPart.result,
          };
        }
      } else if (part.type === 'finish') {
        if (!sawError) {
          yield {
            type: 'finish',
            usage: normalizeUsage(part.usage),
            finishReason: normalizeFinishReason(part.finishReason),
          };
        }
      } else if (part.type === 'error') {
        sawError = true;
        yield { type: 'error', error: mapProviderError(part.error) };
      }
    }
  } catch (err) {
    yield { type: 'error', error: mapProviderError(err) };
  }
}

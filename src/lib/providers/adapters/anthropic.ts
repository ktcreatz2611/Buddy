import { createAnthropic } from '@ai-sdk/anthropic';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  NormalizedChatRequest,
  NormalizedStreamEvent,
  ProviderHealth,
  CostEstimate,
  TokenUsage,
} from '../types';
import { calculateCostFromRates, streamLanguageModel } from './base';

const ANTHROPIC_PRICING: Array<{ match: string; input: number; output: number }> = [
  { match: 'claude-3-5-haiku', input: 0.8, output: 4.0 },
  { match: 'haiku', input: 0.25, output: 1.25 },
  { match: 'sonnet', input: 3.0, output: 15.0 },
  { match: 'opus', input: 15.0, output: 75.0 },
];

export class AnthropicAdapter implements ProviderAdapter {
  readonly id = 'anthropic';
  readonly name = 'Anthropic';

  async getCapabilities(modelKey: string): Promise<ProviderCapabilities> {
    const isLegacyOpus = modelKey.includes('claude-3-opus');
    const isClaude35Plus =
      modelKey.includes('sonnet') ||
      modelKey.includes('3-5') ||
      modelKey.includes('3-7') ||
      modelKey.includes('claude-sonnet-4') ||
      modelKey.includes('claude-opus-4');

    return {
      chat: true,
      streaming: true,
      vision: isClaude35Plus || isLegacyOpus,
      fileInput: false,
      toolCalling: isClaude35Plus || isLegacyOpus,
      embeddings: false,
      maxContextTokens: 200000,
      maxOutputTokens: isLegacyOpus ? 4096 : 8192,
      modalities: ['text', 'image'],
      executionContext: 'server',
    };
  }

  async *chatStream(req: NormalizedChatRequest, apiKey: string): AsyncIterable<NormalizedStreamEvent> {
    const anthropic = createAnthropic({ apiKey });
    const capabilities = await this.getCapabilities(req.model);

    yield* streamLanguageModel({
      model: anthropic(req.model),
      req,
      supportsStreaming: true,
      supportsPenalties: false,
      consolidateSystem: true,
      supportImages: capabilities.vision,
    });
  }

  async healthCheck(apiKey: string): Promise<ProviderHealth> {
    try {
      const startTime = Date.now();
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(10000),
      });
      const latencyMs = Date.now() - startTime;

      if (!res.ok) {
        return { status: 'unhealthy', message: `HTTP ${res.status}`, checkedAt: new Date(), latencyMs };
      }
      return { status: 'healthy', checkedAt: new Date(), latencyMs };
    } catch (e) {
      return {
        status: 'unhealthy',
        message: e instanceof Error ? e.message : 'Health check failed',
        checkedAt: new Date(),
      };
    }
  }

  estimateCost(usage: TokenUsage, modelKey: string): CostEstimate | null {
    const match = ANTHROPIC_PRICING.find((p) => modelKey.includes(p.match));
    if (!match) return null;
    return calculateCostFromRates(usage, match.input, match.output);
  }
}

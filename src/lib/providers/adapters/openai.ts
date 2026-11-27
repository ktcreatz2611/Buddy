import { createOpenAI } from '@ai-sdk/openai';
import { embedMany } from 'ai';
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

const OPENAI_PRICING: Array<{ prefix: string; input: number; output: number }> = [
  { prefix: 'gpt-4o-mini', input: 0.15, output: 0.6 },
  { prefix: 'gpt-4o', input: 2.5, output: 10.0 },
  { prefix: 'gpt-4.1-mini', input: 0.4, output: 1.6 },
  { prefix: 'gpt-4.1-nano', input: 0.1, output: 0.4 },
  { prefix: 'gpt-4.1', input: 2.0, output: 8.0 },
  { prefix: 'o3-mini', input: 1.1, output: 4.4 },
  { prefix: 'o4-mini', input: 1.1, output: 4.4 },
  { prefix: 'o1-mini', input: 1.1, output: 4.4 },
  { prefix: 'o1', input: 15.0, output: 60.0 },
  { prefix: 'o3', input: 2.0, output: 8.0 },
];

export class OpenAIAdapter implements ProviderAdapter {
  readonly id = 'openai';
  readonly name = 'OpenAI';

  async getCapabilities(modelKey: string): Promise<ProviderCapabilities> {
    const isO1 = modelKey === 'o1' || modelKey.startsWith('o1-');
    const isReasoning = isO1 || modelKey.startsWith('o3') || modelKey.startsWith('o4');
    const supportsVision =
      modelKey.includes('gpt-4o') || modelKey.includes('gpt-4.1') || modelKey.startsWith('gpt-5');

    return {
      chat: true,
      streaming: !isO1,
      vision: supportsVision,
      fileInput: false,
      toolCalling: !isO1,
      embeddings: true,
      maxContextTokens: isReasoning || modelKey.includes('gpt-4.1') ? 200000 : 128000,
      maxOutputTokens: isReasoning ? 100000 : 16384,
      modalities: supportsVision ? ['text', 'image'] : ['text'],
      executionContext: 'server',
    };
  }

  async *chatStream(req: NormalizedChatRequest, apiKey: string): AsyncIterable<NormalizedStreamEvent> {
    const openai = createOpenAI({ apiKey, compatibility: 'strict' });
    const capabilities = await this.getCapabilities(req.model);

    yield* streamLanguageModel({
      model: openai(req.model),
      req,
      supportsStreaming: capabilities.streaming,
      supportsPenalties: !req.model.startsWith('o1') && !req.model.startsWith('o3') && !req.model.startsWith('o4'),
      supportImages: capabilities.vision,
    });
  }

  async embed(input: string[], apiKey: string): Promise<number[][]> {
    if (input.length === 0) return [];
    const openai = createOpenAI({ apiKey, compatibility: 'strict' });
    const { embeddings } = await embedMany({
      model: openai.textEmbeddingModel('text-embedding-3-small', { dimensions: 384 }),
      values: input,
    });
    return embeddings;
  }

  async healthCheck(apiKey: string): Promise<ProviderHealth> {
    try {
      const startTime = Date.now();
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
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
    const match = OPENAI_PRICING.find((p) => modelKey.includes(p.prefix));
    if (!match) return null;
    return calculateCostFromRates(usage, match.input, match.output);
  }
}

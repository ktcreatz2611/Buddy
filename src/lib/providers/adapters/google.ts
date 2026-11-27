import { createGoogleGenerativeAI } from '@ai-sdk/google';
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

const GOOGLE_PRICING: Array<{ match: string; input: number; output: number }> = [
  { match: 'gemini-2.5-pro', input: 1.25, output: 10.0 },
  { match: 'gemini-2.5-flash', input: 0.15, output: 0.6 },
  { match: 'gemini-2.0-flash', input: 0.1, output: 0.4 },
  { match: 'pro', input: 1.25, output: 5.0 },
  { match: 'flash', input: 0.075, output: 0.3 },
];

export class GoogleAdapter implements ProviderAdapter {
  readonly id = 'google';
  readonly name = 'Google Gemini';

  async getCapabilities(modelKey: string): Promise<ProviderCapabilities> {
    const is15Pro = modelKey.includes('1.5-pro');

    return {
      chat: true,
      streaming: true,
      vision: true,
      fileInput: false,
      toolCalling: true,
      embeddings: true,
      maxContextTokens: is15Pro ? 2000000 : 1000000,
      maxOutputTokens: 8192,
      modalities: ['text', 'image'],
      executionContext: 'server',
    };
  }

  async *chatStream(req: NormalizedChatRequest, apiKey: string): AsyncIterable<NormalizedStreamEvent> {
    const google = createGoogleGenerativeAI({ apiKey });

    yield* streamLanguageModel({
      model: google(req.model),
      req,
      supportsStreaming: true,
      supportsPenalties: true,
      consolidateSystem: true,
      supportImages: true,
    });
  }

  async embed(input: string[], apiKey: string): Promise<number[][]> {
    if (input.length === 0) return [];
    const google = createGoogleGenerativeAI({ apiKey });
    const { embeddings } = await embedMany({
      model: google.textEmbeddingModel('text-embedding-004', { outputDimensionality: 384 }),
      values: input,
    });
    return embeddings;
  }

  async healthCheck(apiKey: string): Promise<ProviderHealth> {
    try {
      const startTime = Date.now();
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': apiKey },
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
    const match = GOOGLE_PRICING.find((p) => modelKey.includes(p.match));
    if (!match) return null;
    return calculateCostFromRates(usage, match.input, match.output);
  }
}

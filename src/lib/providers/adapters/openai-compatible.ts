import { createOpenAI } from '@ai-sdk/openai';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  NormalizedChatRequest,
  NormalizedStreamEvent,
  ProviderHealth,
  CostEstimate,
} from '../types';
import { streamLanguageModel } from './base';
import { validateProviderBaseUrl } from '@/lib/tools/ssrf-guard';

export class OpenAICompatibleAdapter implements ProviderAdapter {
  readonly id: string;
  readonly name: string;
  private readonly baseUrl: string;
  private readonly defaultHeaders?: Record<string, string>;

  constructor(config: { id: string; name: string; baseUrl: string; defaultHeaders?: Record<string, string> }) {
    this.id = config.id;
    this.name = config.name;
    this.baseUrl = config.baseUrl;
    this.defaultHeaders = config.defaultHeaders;
  }

  async getCapabilities(modelKey: string): Promise<ProviderCapabilities> {
    const lower = modelKey.toLowerCase();
    const isVision = lower.includes('vision') || lower.includes('gpt-4o') || lower.includes('gemini');
    const isReasoner = lower.includes('reasoner') || lower.includes('r1');
    return {
      chat: true,
      streaming: true,
      vision: isVision,
      fileInput: false,
      toolCalling: !isReasoner,
      embeddings: false,
      maxContextTokens: 128000,
      maxOutputTokens: 8192,
      modalities: isVision ? ['text', 'image'] : ['text'],
      executionContext: 'server',
    };
  }

  async *chatStream(req: NormalizedChatRequest, apiKey: string): AsyncIterable<NormalizedStreamEvent> {
    if (!this.baseUrl) {
      yield {
        type: 'error',
        error: {
          type: 'unknown',
          message: `No baseUrl configured for provider '${this.name}'`,
          retryable: false,
        },
      };
      return;
    }

    const urlCheck = await validateProviderBaseUrl(this.baseUrl, this.id);
    if (!urlCheck.allowed) {
      yield {
        type: 'error',
        error: {
          type: 'auth_error',
          message: `Blocked provider baseUrl: ${urlCheck.reason}`,
          retryable: false,
        },
      };
      return;
    }

    const openai = createOpenAI({
      apiKey,
      baseURL: this.baseUrl,
      headers: this.defaultHeaders,
      compatibility: 'compatible',
    });

    const capabilities = await this.getCapabilities(req.model);

    yield* streamLanguageModel({
      model: openai.chat(req.model),
      req,
      supportsStreaming: true,
      supportsPenalties: true,
      supportImages: capabilities.vision,
    });
  }

  async healthCheck(apiKey: string): Promise<ProviderHealth> {
    if (!this.baseUrl) {
      return { status: 'unhealthy', message: 'Base URL not configured', checkedAt: new Date() };
    }

    const urlCheck = await validateProviderBaseUrl(this.baseUrl, this.id);
    if (!urlCheck.allowed) {
      return { status: 'unhealthy', message: urlCheck.reason || 'Blocked Base URL', checkedAt: new Date() };
    }

    try {
      const startTime = Date.now();
      const normalizedBase = this.baseUrl.replace(/\/+$/, '');
      const res = await fetch(`${normalizedBase}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...this.defaultHeaders,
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

  estimateCost(): CostEstimate | null {
    // DB model pricing is applied at the registry/worker layer via estimateCostForModel
    return null;
  }
}

import { ProviderAdapter, CostEstimate, TokenUsage } from './types';
import { calculateCostFromRates } from './adapters/base';
import { OpenAICompatibleAdapter } from './adapters/openai-compatible';

const globalForRegistry = globalThis as unknown as {
  providerAdapters?: Map<string, ProviderAdapter>;
};

class ProviderRegistry {
  private get adapters(): Map<string, ProviderAdapter> {
    if (!globalForRegistry.providerAdapters) {
      globalForRegistry.providerAdapters = new Map<string, ProviderAdapter>();
    }
    return globalForRegistry.providerAdapters;
  }

  register(adapter: ProviderAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: string): ProviderAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      throw new Error(`Provider adapter '${id}' not found. Available: ${[...this.adapters.keys()].join(', ')}`);
    }
    return adapter;
  }

  has(id: string): boolean {
    return this.adapters.has(id);
  }

  list(): ProviderAdapter[] {
    return [...this.adapters.values()];
  }

  listIds(): string[] {
    return [...this.adapters.keys()];
  }
}

export const providerRegistry = new ProviderRegistry();

/**
 * Resolves a ProviderAdapter for a DB provider record, honoring custom baseUrl overrides
 * and dynamically registered OpenAI-compatible providers ('custom', 'cerebras', 'ollama', 'lmstudio').
 */
export function resolveProviderAdapter(provider: {
  id?: string;
  type: string;
  name?: string;
  baseUrl?: string | null;
}): ProviderAdapter {
  const cleanBaseUrl = provider.baseUrl?.trim();

  if (cleanBaseUrl && !['openai', 'anthropic', 'google'].includes(provider.type)) {
    return new OpenAICompatibleAdapter({
      id: provider.type,
      name: provider.name || provider.type,
      baseUrl: cleanBaseUrl,
    });
  }

  if (providerRegistry.has(provider.type)) {
    return providerRegistry.get(provider.type);
  }

  if (cleanBaseUrl) {
    return new OpenAICompatibleAdapter({
      id: provider.type,
      name: provider.name || provider.type,
      baseUrl: cleanBaseUrl,
    });
  }

  throw new Error(`Provider adapter '${provider.type}' is not supported and has no baseUrl configured.`);
}

/**
 * Computes monetary cost using DB model pricing first, falling back to adapter heuristics.
 */
export function estimateCostForModel(
  usage: TokenUsage,
  adapter: ProviderAdapter,
  modelKey: string,
  dbModel?: { inputPricePerMToken?: string | null; outputPricePerMToken?: string | null } | null,
): CostEstimate | null {
  const inputPrice = dbModel?.inputPricePerMToken != null ? Number(dbModel.inputPricePerMToken) : NaN;
  const outputPrice = dbModel?.outputPricePerMToken != null ? Number(dbModel.outputPricePerMToken) : NaN;

  if (Number.isFinite(inputPrice) && Number.isFinite(outputPrice) && (inputPrice > 0 || outputPrice > 0)) {
    return calculateCostFromRates(usage, inputPrice, outputPrice);
  }

  return adapter.estimateCost(usage, modelKey);
}

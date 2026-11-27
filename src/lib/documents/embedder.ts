import { OpenAIAdapter } from '@/lib/providers/adapters/openai';
import { GoogleAdapter } from '@/lib/providers/adapters/google';

const EMBEDDING_DIMENSIONS = 384;
const BATCH_SIZE = 100;

/**
 * Deterministic local semantic hashing / character-trigram + word projection
 * producing unit-normalized 384-dimensional vectors without external downloads.
 * Used as fallback when no provider embedding key is configured.
 */
function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIMENSIONS);
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const tokens = normalized.split(/\s+/).filter(Boolean);

  const hashInto = (gram: string, weight: number) => {
    let h1 = 2166136261;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < gram.length; i++) {
      const c = gram.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619);
      h2 ^= c + i;
      h2 = Math.imul(h2, 2246822519);
    }
    const idx1 = (h1 >>> 0) % EMBEDDING_DIMENSIONS;
    const idx2 = (h2 >>> 0) % EMBEDDING_DIMENSIONS;
    const sign1 = (h1 & 1) === 0 ? 1 : -1;
    const sign2 = (h2 & 1) === 0 ? 1 : -1;
    vec[idx1] += sign1 * weight;
    vec[idx2] += sign2 * weight * 0.7;
  };

  for (const token of tokens) {
    hashInto(`w:${token}`, 2.0);
    if (token.length >= 3) {
      for (let i = 0; i <= token.length - 3; i++) {
        hashInto(`g:${token.slice(i, i + 3)}`, 0.8);
      }
    }
  }

  let magSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    magSq += vec[i] * vec[i];
  }

  if (magSq === 0) {
    vec[0] = 1;
    return Array.from(vec);
  }

  const invMag = 1 / Math.sqrt(magSq);
  const out = new Array<number>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    out[i] = vec[i] * invMag;
  }
  return out;
}

/**
 * Generates 384-dimensional embeddings in batches of up to 100.
 * Uses configured OpenAI / Google provider embeddings if available in environment,
 * falling back cleanly to deterministic local semantic hashing.
 */
export async function embedTexts(
  texts: string[],
  providerOpt?: { type: 'openai' | 'google'; apiKey: string },
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const apiKey =
    providerOpt?.apiKey ||
    process.env.OPENAI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();

  const useOpenAI =
    providerOpt?.type === 'openai' || (!providerOpt && Boolean(process.env.OPENAI_API_KEY?.trim()));
  const useGoogle =
    providerOpt?.type === 'google' || (!providerOpt && !useOpenAI && Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()));

  if (apiKey && (useOpenAI || useGoogle)) {
    try {
      const adapter = useOpenAI ? new OpenAIAdapter() : new GoogleAdapter();
      const all: number[][] = [];
      for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        const batch = texts.slice(i, i + BATCH_SIZE).map((t) => t || ' ');
        const vectors = await adapter.embed(batch, apiKey);
        all.push(...vectors);
      }
      if (all.length === texts.length && all.every((v) => v.length === EMBEDDING_DIMENSIONS)) {
        return all;
      }
    } catch (err) {
      console.warn('[Embedder] Cloud embedding failed, falling back to local embeddings:', err);
    }
  }

  return texts.map((text) => computeLocalEmbedding(text));
}

export async function embedQuery(
  query: string,
  providerOpt?: { type: 'openai' | 'google'; apiKey: string },
): Promise<number[]> {
  const [embedding] = await embedTexts([query], providerOpt);
  return embedding;
}

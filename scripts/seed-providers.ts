import 'dotenv/config';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/lib/db';
import { providers, models } from '../src/lib/db/schema';

interface SeedModelSpec {
  modelId: string;
  name: string;
  maxContext: number;
  maxOutput: number;
  inputPrice: string;
  outputPrice: string;
  capabilities: {
    chat: boolean;
    streaming: boolean;
    vision: boolean;
    tools: boolean;
    reasoning?: boolean;
  };
}

interface SeedProviderSpec {
  type: string;
  name: string;
  baseUrl?: string;
  models: SeedModelSpec[];
}

const PROVIDERS: SeedProviderSpec[] = [
  {
    type: 'openai',
    name: 'OpenAI',
    models: [
      {
        modelId: 'gpt-4o',
        name: 'GPT-4o',
        maxContext: 128000,
        maxOutput: 16384,
        inputPrice: '2.50',
        outputPrice: '10.00',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
      {
        modelId: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        maxContext: 128000,
        maxOutput: 16384,
        inputPrice: '0.150',
        outputPrice: '0.600',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
      {
        modelId: 'o3-mini',
        name: 'o3-mini',
        maxContext: 200000,
        maxOutput: 100000,
        inputPrice: '1.10',
        outputPrice: '4.40',
        capabilities: { chat: true, streaming: true, vision: false, tools: true, reasoning: true },
      },
    ],
  },
  {
    type: 'anthropic',
    name: 'Anthropic',
    models: [
      {
        modelId: 'claude-sonnet-4-20250514',
        name: 'Claude Sonnet 4',
        maxContext: 200000,
        maxOutput: 8192,
        inputPrice: '3.00',
        outputPrice: '15.00',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
      {
        modelId: 'claude-3-5-haiku-20241022',
        name: 'Claude 3.5 Haiku',
        maxContext: 200000,
        maxOutput: 8192,
        inputPrice: '0.80',
        outputPrice: '4.00',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
    ],
  },
  {
    type: 'google',
    name: 'Google Gemini',
    models: [
      {
        modelId: 'gemini-2.0-flash',
        name: 'Gemini 2.0 Flash',
        maxContext: 1000000,
        maxOutput: 8192,
        inputPrice: '0.10',
        outputPrice: '0.40',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
      {
        modelId: 'gemini-2.5-pro',
        name: 'Gemini 2.5 Pro',
        maxContext: 1000000,
        maxOutput: 8192,
        inputPrice: '1.25',
        outputPrice: '10.00',
        capabilities: { chat: true, streaming: true, vision: true, tools: true, reasoning: true },
      },
    ],
  },
  {
    type: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: [
      {
        modelId: 'llama-3.3-70b-versatile',
        name: 'Llama 3.3 70B',
        maxContext: 131072,
        maxOutput: 8192,
        inputPrice: '0.59',
        outputPrice: '0.79',
        capabilities: { chat: true, streaming: true, vision: false, tools: true },
      },
    ],
  },
  {
    type: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    models: [
      {
        modelId: 'deepseek-chat',
        name: 'DeepSeek V3',
        maxContext: 128000,
        maxOutput: 8192,
        inputPrice: '0.27',
        outputPrice: '1.10',
        capabilities: { chat: true, streaming: true, vision: false, tools: true },
      },
      {
        modelId: 'deepseek-reasoner',
        name: 'DeepSeek R1',
        maxContext: 128000,
        maxOutput: 8192,
        inputPrice: '0.55',
        outputPrice: '2.19',
        capabilities: { chat: true, streaming: true, vision: false, tools: false, reasoning: true },
      },
    ],
  },
  {
    type: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      {
        modelId: 'openrouter/auto',
        name: 'Auto (Best available)',
        maxContext: 128000,
        maxOutput: 8192,
        inputPrice: '0.00',
        outputPrice: '0.00',
        capabilities: { chat: true, streaming: true, vision: false, tools: true },
      },
      {
        modelId: 'anthropic/claude-sonnet-4',
        name: 'Claude Sonnet 4 (OpenRouter)',
        maxContext: 200000,
        maxOutput: 8192,
        inputPrice: '3.00',
        outputPrice: '15.00',
        capabilities: { chat: true, streaming: true, vision: true, tools: true },
      },
    ],
  },
  {
    type: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    models: [
      {
        modelId: 'llama-3.3-70b',
        name: 'Llama 3.3 70B (Cerebras)',
        maxContext: 128000,
        maxOutput: 8192,
        inputPrice: '0.60',
        outputPrice: '0.60',
        capabilities: { chat: true, streaming: true, vision: false, tools: true },
      },
    ],
  },
];

async function seed() {
  console.log('Seeding providers and models...');
  for (const p of PROVIDERS) {
    let provider = await db.query.providers.findFirst({
      where: eq(providers.type, p.type),
    });

    if (!provider) {
      const [inserted] = await db
        .insert(providers)
        .values({
          type: p.type,
          name: p.name,
          baseUrl: p.baseUrl ?? null,
        })
        .returning();
      provider = inserted;
    }

    for (const m of p.models) {
      const existingModel = await db.query.models.findFirst({
        where: and(eq(models.providerId, provider.id), eq(models.modelId, m.modelId)),
      });

      if (!existingModel) {
        await db
          .insert(models)
          .values({
            providerId: provider.id,
            modelId: m.modelId,
            name: m.name,
            maxContextTokens: m.maxContext,
            maxOutputTokens: m.maxOutput,
            inputPricePerMToken: m.inputPrice,
            outputPricePerMToken: m.outputPrice,
            capabilities: m.capabilities,
          })
          .onConflictDoNothing();
      }
    }
    console.log(`  Seeded: ${p.name} (${p.models.length} models)`);
  }
  console.log('Done!');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

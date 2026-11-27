import { providerRegistry } from '../registry';
import { OpenAIAdapter } from './openai';
import { AnthropicAdapter } from './anthropic';
import { GoogleAdapter } from './google';
import { OpenAICompatibleAdapter } from './openai-compatible';

providerRegistry.register(new OpenAIAdapter());
providerRegistry.register(new AnthropicAdapter());
providerRegistry.register(new GoogleAdapter());

providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
  }),
);
providerRegistry.register(
  new OpenAICompatibleAdapter({
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    baseUrl: '',
  }),
);

export { OpenAIAdapter, AnthropicAdapter, GoogleAdapter, OpenAICompatibleAdapter };

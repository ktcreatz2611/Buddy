import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api/auth-guard';
import { toolRegistry } from '@/lib/tools/implementations';
import { config } from '@/config';

const DEFAULT_TOOL_SCHEMAS: Record<string, Record<string, string | number>> = {
  calculator: { expression: '2 + 2 * 10' },
  web_search: { query: 'latest TypeScript release notes', maxResults: 5 },
  url_retrieve: { url: 'https://example.com' },
  file_search: { query: 'project architecture', projectId: '', topK: 5 },
  code_execute: { language: 'python', code: 'print("hello")' },
};

export async function GET() {
  const authRes = await requireAuth();
  if ('response' in authRes) return authRes.response;

  const tools = toolRegistry.list().map((tool) => {
    let status: 'active' | 'inactive' | 'error' = 'active';
    if (tool.name === 'code_execute') {
      status = 'inactive';
    } else if (tool.name === 'web_search' && !config.search.searxngUrl) {
      status = 'inactive';
    }

    return {
      id: tool.name,
      name: tool.name,
      description: tool.description,
      permissionScope: tool.permissionScope,
      status,
      schema: DEFAULT_TOOL_SCHEMAS[tool.name] ?? {},
    };
  });

  return NextResponse.json({ tools });
}

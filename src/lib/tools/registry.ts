import { Tool, PermissionScope } from './types';

const ROLE_ALLOWED_SCOPES: Record<string, Set<PermissionScope>> = {
  admin: new Set(['read_only', 'network', 'filesystem']),
  owner: new Set(['read_only', 'network', 'filesystem']),
  user: new Set(['read_only', 'network']),
  member: new Set(['read_only', 'network']),
  investigator: new Set(['read_only', 'network']),
  analyst: new Set(['read_only', 'network']),
};

const globalForTools = globalThis as unknown as {
  registeredTools?: Map<string, Tool<never, unknown>>;
};

/**
 * Registry for managing available tools in the workspace.
 */
class ToolRegistry {
  private get tools(): Map<string, Tool<never, unknown>> {
    if (!globalForTools.registeredTools) {
      globalForTools.registeredTools = new Map();
    }
    return globalForTools.registeredTools;
  }

  register<TInput, TOutput>(tool: Tool<TInput, TOutput>): void {
    this.tools.set(tool.name, tool as unknown as Tool<never, unknown>);
  }

  get(name: string): Tool<unknown, unknown> | undefined {
    return this.tools.get(name) as unknown as Tool<unknown, unknown> | undefined;
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): Tool<unknown, unknown>[] {
    return Array.from(this.tools.values()) as unknown as Tool<unknown, unknown>[];
  }

  listByScope(scope: PermissionScope): Tool<unknown, unknown>[] {
    return this.list().filter((tool) => tool.permissionScope === scope);
  }

  getForRole(role: string, allowlist: string[]): Tool<unknown, unknown>[] {
    const allowedScopes = ROLE_ALLOWED_SCOPES[role] ?? ROLE_ALLOWED_SCOPES.user;
    const allowAll = allowlist.includes('*');
    const candidates = allowAll
      ? this.list()
      : allowlist.map((name) => this.get(name)).filter((t): t is Tool<unknown, unknown> => t !== undefined);

    return candidates.filter((tool) => allowedScopes.has(tool.permissionScope));
  }
}

export const toolRegistry = new ToolRegistry();

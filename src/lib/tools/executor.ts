import './implementations';
import { toolRegistry } from './registry';
import { ToolExecutionContext, ToolResult } from './types';
import { logToolCall } from '@/lib/usage/audit-logger';

/**
 * Safely executes a tool by name with the given input and context.
 * Validates existence, allowlist, role permission scope, budget, schema, and enforces timeouts.
 */
export async function executeTool(
  toolName: string,
  input: unknown,
  ctx: ToolExecutionContext,
): Promise<ToolResult> {
  const startTime = Date.now();
  let timeoutId: NodeJS.Timeout | undefined;

  try {
    const tool = toolRegistry.get(toolName);
    if (!tool) {
      throw new Error(`Tool not found: ${toolName}`);
    }

    if (!ctx.allowedTools.includes(toolName) && !ctx.allowedTools.includes('*')) {
      throw new Error(`Tool execution denied: ${toolName} is not in the allowlist.`);
    }

    const rolePermitted = toolRegistry.getForRole(ctx.callerRole, [toolName]);
    if (rolePermitted.length === 0 && tool.permissionScope !== 'execute') {
      throw new Error(`Tool execution denied: role '${ctx.callerRole}' lacks '${tool.permissionScope}' permission.`);
    }

    if (
      ctx.remainingBudget.turns <= 0 ||
      ctx.remainingBudget.tokens <= 0 ||
      ctx.remainingBudget.wallClockMs <= 0
    ) {
      throw new Error('Execution budget exhausted');
    }

    const parseResult = tool.inputSchema.safeParse(input);
    if (!parseResult.success) {
      throw new Error(`Invalid input for tool ${toolName}: ${parseResult.error.message}`);
    }

    const timeoutMs =
      typeof ctx.timeout === 'number' && ctx.timeout > 0
        ? Math.min(ctx.timeout, ctx.remainingBudget.wallClockMs)
        : Math.min(10000, ctx.remainingBudget.wallClockMs);

    const abortController = new AbortController();
    const onParentAbort = () => abortController.abort();
    ctx.abortSignal?.addEventListener('abort', onParentAbort, { once: true });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        abortController.abort();
        reject(new Error(`Tool execution timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    const enrichedCtx: ToolExecutionContext = {
      ...ctx,
      abortSignal: abortController.signal,
    };

    try {
      const result = await Promise.race([
        tool.execute(parseResult.data, enrichedCtx),
        timeoutPromise,
      ]);

      const durationMs = Date.now() - startTime;
      void logToolCall({
        toolName,
        sessionId: ctx.sessionId,
        messageId: ctx.messageId,
        input: parseResult.data,
        output: result,
        durationMs,
        success: true,
      });

      return {
        success: true,
        data: result,
        executionTimeMs: durationMs,
      };
    } finally {
      ctx.abortSignal?.removeEventListener('abort', onParentAbort);
    }
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const message = error instanceof Error ? error.message : String(error);
    void logToolCall({
      toolName,
      sessionId: ctx.sessionId,
      messageId: ctx.messageId,
      input,
      output: { error: message },
      durationMs,
      success: false,
    });

    return {
      success: false,
      error: message,
      executionTimeMs: durationMs,
    };
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

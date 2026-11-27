import { z } from 'zod';

/**
 * The scope of permissions granted to a tool.
 * Determines what resources the tool can access.
 */
export type PermissionScope = 'read_only' | 'network' | 'execute' | 'filesystem';

/**
 * Context provided to a tool during execution.
 */
export interface ToolExecutionContext {
  userId: string;
  workspaceId?: string;
  projectId?: string;
  sessionId?: string;
  messageId?: string;
  remainingBudget: { turns: number; tokens: number; wallClockMs: number };
  timeout: number;
  callerRole: string;
  allowedTools: string[];
  abortSignal?: AbortSignal;
}

/**
 * Definition of a tool that can be executed by the AI or user.
 */
export interface Tool<TInput = Record<string, unknown>, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput, z.ZodTypeDef, unknown>;
  permissionScope: PermissionScope;
  execute(input: TInput, ctx: ToolExecutionContext): Promise<TOutput>;
}

/**
 * Standardized result format for tool execution.
 */
export interface ToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  executionTimeMs: number;
}

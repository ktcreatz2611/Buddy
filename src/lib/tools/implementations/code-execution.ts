import { z } from 'zod';
import { Tool } from '../types';

const inputSchema = z.object({
  language: z.string().min(1).max(32).describe('The programming language to execute (e.g., python, js)'),
  code: z.string().min(1).max(50000).describe('The source code to execute'),
});

type Input = z.infer<typeof inputSchema>;

/**
 * Code Execution Tool STUB.
 * Preserved as a non-executing stub until Phase 7 sandbox hardening is explicitly implemented.
 */
export const codeExecutionTool: Tool<Input, never> = {
  name: 'code_execute',
  description: 'Executes code in an isolated sandbox (not yet available).',
  permissionScope: 'execute',
  inputSchema,
  execute: async () => {
    throw new Error('Code execution is not yet available. This feature will be implemented in a dedicated security-focused phase.');
  },
};

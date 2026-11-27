import { z } from 'zod';
import { Tool } from '../types';

const inputSchema = z.object({
  expression: z.string().min(1).max(500).describe('The mathematical expression to evaluate'),
});

type Input = z.infer<typeof inputSchema>;

const TOKEN_PATTERN = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|[+\-*/^(),]|\s+/g;
const MAX_DEPTH = 64;

function tokenizeMath(expression: string): string[] {
  const tokens: string[] = [];
  let expectedIndex = 0;

  for (const match of expression.matchAll(TOKEN_PATTERN)) {
    if (match.index !== expectedIndex) {
      throw new Error(`Invalid character in expression at position ${expectedIndex}`);
    }
    expectedIndex += match[0].length;
    const token = match[0].trim();
    if (token) {
      tokens.push(token);
    }
  }

  if (expectedIndex !== expression.length) {
    throw new Error(`Invalid character in expression at position ${expectedIndex}`);
  }

  return tokens;
}

/**
 * Safe recursive-descent mathematical expression evaluator.
 * Rejects invalid tokens, enforces depth limits, and rejects non-finite outputs.
 */
export function evaluateMath(expression: string): number {
  const tokens = tokenizeMath(expression);
  if (tokens.length === 0) {
    throw new Error('Expression cannot be empty');
  }

  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function enterDepth<T>(fn: () => T): T {
    depth++;
    if (depth > MAX_DEPTH) {
      throw new Error('Expression exceeds maximum nesting depth');
    }
    try {
      return fn();
    } finally {
      depth--;
    }
  }

  function parsePrimary(): number {
    return enterDepth(() => {
      const token = consume();
      if (!token) throw new Error('Unexpected end of expression');

      if (token === '(') {
        const val = parseExpression();
        if (consume() !== ')') throw new Error('Expected )');
        return val;
      }

      if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
        const num = Number(token);
        if (!Number.isFinite(num)) throw new Error(`Numeric overflow: ${token}`);
        return num;
      }

      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(token)) {
        const lower = token.toLowerCase();
        if (lower === 'pi') return Math.PI;
        if (lower === 'e') return Math.E;

        if (consume() !== '(') throw new Error(`Expected ( after function ${token}`);
        const args: number[] = [];
        if (peek() !== ')') {
          args.push(parseExpression());
          while (peek() === ',') {
            consume();
            args.push(parseExpression());
          }
        }
        if (consume() !== ')') throw new Error(`Expected ) after function ${token} argument`);
        if (args.length === 0) throw new Error(`Function ${token} requires at least one argument`);

        const val = args[0];
        switch (lower) {
          case 'sin':
            return Math.sin(val);
          case 'cos':
            return Math.cos(val);
          case 'tan':
            return Math.tan(val);
          case 'log':
          case 'ln':
            return Math.log(val);
          case 'log10':
            return Math.log10(val);
          case 'sqrt':
            return Math.sqrt(val);
          case 'abs':
            return Math.abs(val);
          case 'round': {
            const digits = args[1] !== undefined ? Math.max(0, Math.min(12, Math.trunc(args[1]))) : 0;
            const factor = Math.pow(10, digits);
            return Math.round(val * factor) / factor;
          }
          case 'floor':
            return Math.floor(val);
          case 'ceil':
            return Math.ceil(val);
          case 'min':
            return Math.min(...args);
          case 'max':
            return Math.max(...args);
          case 'pow':
            if (args.length < 2) throw new Error('pow requires 2 arguments');
            return Math.pow(args[0], args[1]);
          default:
            throw new Error(`Unknown function: ${token}`);
        }
      }

      throw new Error(`Unexpected token: ${token}`);
    });
  }

  function parseUnary(): number {
    return enterDepth(() => {
      const token = peek();
      if (token === '-' || token === '+') {
        consume();
        const val = parseUnary();
        return token === '-' ? -val : val;
      }
      return parsePower();
    });
  }

  function parsePower(): number {
    return enterDepth(() => {
      const left = parsePrimary();
      if (peek() === '^') {
        consume();
        return Math.pow(left, parseUnary());
      }
      return left;
    });
  }

  function parseTerm(): number {
    return enterDepth(() => {
      let left = parseUnary();
      while (peek() === '*' || peek() === '/') {
        const op = consume();
        const right = parseUnary();
        if (op === '*') {
          left *= right;
        } else {
          if (right === 0) throw new Error('Division by zero');
          left /= right;
        }
      }
      return left;
    });
  }

  function parseExpression(): number {
    return enterDepth(() => {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    });
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Unexpected token: ${tokens[pos]}`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Calculation produced a non-finite result');
  }
  return result;
}

/**
 * Calculator tool for safe mathematical evaluation.
 */
export const calculatorTool: Tool<Input, { result: number; expression: string }> = {
  name: 'calculator',
  description: 'Safely evaluates mathematical expressions (+, -, *, /, ^, sin, cos, tan, sqrt, log, ln, log10, abs, pi, e).',
  permissionScope: 'read_only',
  inputSchema,
  execute: async (input) => {
    const result = evaluateMath(input.expression);
    return {
      result,
      expression: input.expression,
    };
  },
};

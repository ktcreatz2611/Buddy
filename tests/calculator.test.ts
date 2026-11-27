import { describe, it, expect } from 'vitest';
import { evaluateMath } from '@/lib/tools/implementations/calculator';

describe('Safe recursive-descent calculator', () => {
  it('evaluates arithmetic with standard precedence', () => {
    expect(evaluateMath('2 + 3 * 4')).toBe(14);
    expect(evaluateMath('(2 + 3) * 4')).toBe(20);
    expect(evaluateMath('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluateMath('-5 + 10')).toBe(5);
  });

  it('supports leading decimals and scientific notation', () => {
    expect(evaluateMath('.5 + .25')).toBeCloseTo(0.75);
    expect(evaluateMath('1e3 / 4')).toBe(250);
    expect(evaluateMath('2.5e-2 * 100')).toBeCloseTo(2.5);
  });

  it('supports whitelisted math functions and constants', () => {
    expect(evaluateMath('sqrt(16) + abs(-3)')).toBe(7);
    expect(evaluateMath('max(3, 9, 5)')).toBe(9);
    expect(evaluateMath('round(pi, 2)')).toBeCloseTo(3.14);
  });

  it('rejects arbitrary expressions, unknown identifiers, division by zero, and deep nesting', () => {
    expect(() => evaluateMath('process.exit(1)')).toThrow();
    expect(() => evaluateMath('1 / 0')).toThrow();
    expect(() => evaluateMath('2 + @ 3')).toThrow(/Invalid character/);
    const deep = '('.repeat(70) + '1' + ')'.repeat(70);
    expect(() => evaluateMath(deep)).toThrow(/maximum nesting depth/i);
  });
});

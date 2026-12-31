import { describe, expect, it } from 'vitest';
import { modelFamily, modelLabel, shortModel } from './model-tag';

describe('model-tag', () => {
  it('rotula nomes de modelo', () => {
    expect(shortModel('claude-opus-5-5')).toBe('opus 5.5');
    expect(shortModel('claude-sonnet-4-5-20250929')).toBe('sonnet 4.5');
    expect(shortModel('claude-3-5-haiku-20241022')).toBe('haiku 3.5');
    expect(shortModel('haiku')).toBe('haiku');
    expect(shortModel(undefined)).toBe('');
    expect(shortModel('  ')).toBe('');
  });
  it('junta modelo e effort', () => {
    expect(modelLabel('claude-opus-5-5', 'high')).toBe('opus 5.5 · high');
    expect(modelLabel('claude-opus-5-5')).toBe('opus 5.5');
    expect(modelLabel(undefined, 'Low')).toBe('low');
    expect(modelLabel(undefined)).toBe('');
  });
  it('família por nome', () => {
    expect(modelFamily('claude-opus-5-5')).toBe('opus');
    expect(modelFamily('haiku')).toBe('haiku');
    expect(modelFamily('claude-fable-1')).toBe('fable');
    expect(modelFamily('gpt-5.3-codex')).toBe('other');
    expect(modelFamily(undefined)).toBe('other');
  });
});

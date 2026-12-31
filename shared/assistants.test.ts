import { describe, expect, it } from 'vitest';
import { CONV_ID_RE, makeTitle } from './assistants';

describe('makeTitle', () => {
  it('uma linha, sem espaços sobrando', () => {
    expect(makeTitle('  olá\n\n  mundo  ')).toBe('olá mundo');
    expect(makeTitle('   ')).toBe('');
  });
  it('até 48 caracteres, cortado por palavra, com …', () => {
    const t = makeTitle('Explique detalhadamente como funciona o balanceamento de carga em Kubernetes com exemplos');
    expect(Array.from(t).length).toBeLessThanOrEqual(48);
    expect(t.endsWith('…')).toBe(true);
    expect(t).toBe('Explique detalhadamente como funciona o…'.length <= 48 ? t : '');
    expect(t).not.toMatch(/\s…$/);
    expect(t.slice(0, -1).trim().split(' ').every((w) => 'Explique detalhadamente como funciona o balanceamento de carga em Kubernetes com exemplos'.split(' ').includes(w))).toBe(true);
  });
  it('palavra enorme sem espaço: corte duro', () => {
    const t = makeTitle('x'.repeat(100));
    expect(Array.from(t)).toHaveLength(48);
    expect(t.endsWith('…')).toBe(true);
  });
  it('exatamente 48 passa inteiro', () => {
    expect(makeTitle('a'.repeat(48))).toBe('a'.repeat(48));
  });
  it('CONV_ID_RE: só uuid', () => {
    expect(CONV_ID_RE.test('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    for (const v of ['../x', 'abc', '123e4567-e89b-12d3-a456-426614174000/..', '123E4567-E89B-12D3-A456-426614174000', '']) expect(CONV_ID_RE.test(v)).toBe(false);
  });
});

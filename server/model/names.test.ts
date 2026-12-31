import { describe, expect, it } from 'vitest';
import { NameStore } from './names';

describe('nome brasileiro guardado + pool anime (office.json)', () => {
  it('troca o nome do pool brasileiro por um anime quando há pool; sem pool, mantém', () => {
    const s = new NameStore(null);
    s.remember('k', { name: 'Helena', look: 'f' });
    expect(s.assign('k', new Set()).name).toBe('Helena');
    const p = s.assign('k', new Set(), ['Goku', 'Luffy']);
    expect(p.name).not.toBe('Helena');
    expect(s.assign('k', new Set(), ['Goku', 'Luffy']).name).toBe(p.name);
  });
});

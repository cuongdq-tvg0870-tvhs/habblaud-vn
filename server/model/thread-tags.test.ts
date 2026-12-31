import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TAG_MAX_AGE_MS, ThreadTagStore } from './thread-tags';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'tags-'));
  dirs.push(d);
  return join(d, 'thread-tags.json');
};
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('ThreadTagStore', () => {
  it('define, troca e remove tags em lote', () => {
    const s = new ThreadTagStore(null, { now: () => 100 });
    expect(s.set(['a', 'b'], 'DOING')).toBe(2);
    expect(s.set(['a', 'b'], 'DOING')).toBe(0);
    expect(s.set(['a'], 'DONE')).toBe(1);
    expect(s.all()).toEqual({ a: { tag: 'DONE', at: 100 }, b: { tag: 'DOING', at: 100 } });
    expect(s.set(['a', 'zzz'], null)).toBe(1);
    expect(Object.keys(s.all())).toEqual(['b']);
  });

  it('grava e relê do arquivo (atômico, sem .tmp sobrando)', () => {
    const f = tmp();
    const s = new ThreadTagStore(f);
    s.set(['s1'], 'PENDING');
    s.flush();
    const t = new ThreadTagStore(f);
    t.load();
    expect(t.all().s1.tag).toBe('PENDING');
    expect(JSON.parse(readFileSync(f, 'utf8')).tags.s1.tag).toBe('PENDING');
  });

  it('ignora entradas inválidas e arquivo ilegível', () => {
    const f = tmp();
    writeFileSync(f, JSON.stringify({ tags: { ok: { tag: 'DONE', at: 1 }, bad: { tag: 'XX', at: 1 }, '../x': { tag: 'DONE', at: 1 } } }));
    const s = new ThreadTagStore(f);
    s.load();
    expect(Object.keys(s.all())).toEqual(['ok']);
    writeFileSync(f, '{nope');
    const t = new ThreadTagStore(f);
    t.load();
    expect(t.all()).toEqual({});
  });

  it('sweep: sessão sumida há mais de 60 dias perde o tag; sessão aberta renova', () => {
    let now = 1_000;
    const s = new ThreadTagStore(null, { now: () => now });
    s.set(['vivo', 'sumido'], 'DONE');
    now += TAG_MAX_AGE_MS - 1;
    expect(s.sweep(['vivo'])).toBe(0);
    now += 2;
    expect(s.sweep(['vivo'])).toBe(1);
    expect(Object.keys(s.all())).toEqual(['vivo']);
    now += TAG_MAX_AGE_MS - 10;
    expect(s.sweep([])).toBe(0);
  });
});

describe('ThreadTagStore: nome personalizado', () => {
  it('define, troca e remove (vazio); sem mudança devolve false', () => {
    const s = new ThreadTagStore(null, { now: () => 5 });
    expect(s.setTitle('a', '  Meu nome ')).toBe(true);
    expect(s.setTitle('a', 'Meu nome')).toBe(false);
    expect(s.allTitles()).toEqual({ a: 'Meu nome' });
    expect(s.setTitle('a', '')).toBe(true);
    expect(s.setTitle('a', '')).toBe(false);
    expect(s.allTitles()).toEqual({});
    expect(s.setTitle('../x', 'a')).toBe(false);
    expect(s.setTitle('a', 'x'.repeat(121))).toBe(false);
  });

  it('grava e relê; arquivo antigo sem titles continua válido', () => {
    const f = tmp();
    const s = new ThreadTagStore(f);
    s.setTitle('a', 'Nome');
    s.set(['a'], 'DONE');
    s.flush();
    const r = new ThreadTagStore(f);
    r.load();
    expect(r.allTitles()).toEqual({ a: 'Nome' });
    expect(Object.keys(r.all())).toEqual(['a']);
    writeFileSync(f, JSON.stringify({ version: 1, tags: { b: { tag: 'DOING', at: 1, seen: 1 } } }));
    const old = new ThreadTagStore(f);
    old.load();
    expect(old.allTitles()).toEqual({});
    expect(old.all().b.tag).toBe('DOING');
  });

  it('sweep remove o nome de sessão sumida há mais de 60 dias', () => {
    let now = 1000;
    const s = new ThreadTagStore(null, { now: () => now });
    s.setTitle('a', 'A');
    s.setTitle('b', 'B');
    now += TAG_MAX_AGE_MS - 1;
    s.sweep(['b']);
    now += 2;
    expect(s.sweep(['b'])).toBe(1);
    expect(s.allTitles()).toEqual({ b: 'B' });
  });
});

describe('ThreadTagStore.move (conversa seguiu para outra sessão)', () => {
  it('leva tag e nome do id antigo para o novo; ids inválidos/iguais/sem dados não fazem nada', () => {
    const s = new ThreadTagStore(null, { now: () => 100 });
    s.set(['old'], 'DOING');
    s.setTitle('old', 'Meu nome');
    s.move('old', 'new');
    expect(s.all()).toEqual({ new: { tag: 'DOING', at: 100 } });
    expect(s.allTitles()).toEqual({ new: 'Meu nome' });
    s.move('new', 'new');
    s.move('nada', 'x');
    s.move('new', '../bad');
    expect(s.all()).toEqual({ new: { tag: 'DOING', at: 100 } });
  });
});

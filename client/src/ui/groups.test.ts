import { describe, expect, it } from 'vitest';
import { filterByProject, groupBySession, groupByProject, projectName, validProject } from './groups';

describe('projectName', () => {
  it('repo vence; senão a última pasta; senão "Sem projeto"', () => {
    expect(projectName('loja', '/x/y/new')).toBe('loja');
    expect(projectName(undefined, '/Users/a/new/')).toBe('new');
    expect(projectName(undefined, 'C:\\dev\\blog')).toBe('blog');
    expect(projectName(' ', '')).not.toBe('');
  });
});

describe('groupByProject', () => {
  const it_ = (project: string, at: number, need = false) => ({ project, at, need });
  it('atividade mais recente primeiro (esperas não furam a fila); conta as esperas', () => {
    const g = groupByProject([it_('new', 900), it_('blog', 100, true), it_('api', 500), it_('blog', 50, true), it_('loja', 800, true)]);
    expect(g.map((x) => x.project)).toEqual(['new', 'loja', 'api', 'blog']);
    expect(g[3]).toMatchObject({ need: 2, at: 100 });
    expect(g[3].items).toHaveLength(2);
  });
  it('com `order`, a ordem dos grupos segue ele (fixo) e `at` fica só para exibir', () => {
    const o = (project: string, at: number, order: number) => ({ project, at, order });
    const g = groupByProject([o('a', 999, 1), o('b', 1, 50), o('a', 5, 10)]);
    expect(g.map((x) => x.project)).toEqual(['b', 'a']);
    expect(g[1].at).toBe(999);
  });
  it('lista vazia e empate pelo nome', () => {
    expect(groupByProject([])).toEqual([]);
    expect(groupByProject([it_('b', 1), it_('a', 1)]).map((x) => x.project)).toEqual(['a', 'b']);
  });
});

describe('groupBySession', () => {
  const e = (session: string, at: number, need = false) => ({ session, sessionTitle: `T-${session}`, at, need });
  it('sessões pela mais recente (esperas não furam a fila) e itens do mais novo para o mais antigo', () => {
    const g = groupBySession([e('s1', 10), e('s2', 50), e('s1', 90), e('s3', 5, true)]);
    expect(g.map((x) => x.session)).toEqual(['s1', 's2', 's3']);
    expect(g[0].items.map((x) => x.at)).toEqual([90, 10]);
    expect(g[0].title).toBe('T-s1');
  });
});

describe('filtro', () => {
  it('chip e validade', () => {
    const items = [{ project: 'a' }, { project: 'b' }];
    expect(filterByProject(items, null)).toHaveLength(2);
    expect(filterByProject(items, 'b')).toEqual([{ project: 'b' }]);
    expect(validProject('x', ['a', 'b'])).toBeNull();
    expect(validProject('a', ['a', 'b'])).toBe('a');
  });
});

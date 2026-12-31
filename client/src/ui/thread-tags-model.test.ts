import { describe, expect, it } from 'vitest';
import { displayTitle, originalTitleHint, parseTitles, closedLast, filterByTag, parseTags, pruneSelection, tagCounts, taggedTitle, toggleGroupSelection, type TagMap } from './thread-tags-model';
import { filterByProject } from './groups';

const tags: TagMap = {
  a: { tag: 'DOING', at: 1 },
  b: { tag: 'DONE', at: 1 },
  c: { tag: 'CANCEL', at: 1 },
  d: { tag: 'PENDING', at: 1 },
};
const item = (sessionId: string, project = 'p') => ({ sessionId, project });
const items = [item('a'), item('b'), item('c', 'q'), item('d', 'q'), item('e')];

describe('thread-tags-model', () => {
  it('filtra por tag, "Chưa gắn" e todos', () => {
    expect(filterByTag(items, tags, 'ALL')).toHaveLength(5);
    expect(filterByTag(items, tags, 'DOING').map((i) => i.sessionId)).toEqual(['a']);
    expect(filterByTag(items, tags, 'NONE').map((i) => i.sessionId)).toEqual(['e']);
  });
  it('combina com o chip de projeto', () => {
    const r = filterByTag(filterByProject(items, 'q'), tags, 'PENDING');
    expect(r.map((i) => i.sessionId)).toEqual(['d']);
    expect(filterByTag(filterByProject(items, 'q'), tags, 'DOING')).toEqual([]);
  });
  it('conta por filtro', () => {
    expect(tagCounts(items, tags)).toEqual({ ALL: 5, NONE: 1, DONE: 1, DOING: 1, PENDING: 1, CANCEL: 1 });
  });
  it('DONE e CANCEL vão para o fim do grupo, mantendo a ordem', () => {
    const r = closedLast([item('b'), item('a'), item('c'), item('e'), item('d')], tags);
    expect(r.map((i) => i.sessionId)).toEqual(['a', 'e', 'd', 'b', 'c']);
  });
  it('chọn cả nhóm: marca tudo, e desmarca se já estava tudo marcado', () => {
    const one = toggleGroupSelection(new Set(['x']), ['a', 'b']);
    expect([...one].sort()).toEqual(['a', 'b', 'x']);
    const two = toggleGroupSelection(one, ['a', 'b']);
    expect([...two]).toEqual(['x']);
    expect(toggleGroupSelection(new Set(['a']), ['a', 'b']).size).toBe(2);
    expect(toggleGroupSelection(new Set(), []).size).toBe(0);
  });
  it('remove da seleção o que sumiu da lista', () => {
    expect([...pruneSelection(new Set(['a', 'z']), ['a', 'b'])]).toEqual(['a']);
  });
  it('parseTags ignora lixo', () => {
    expect(parseTags({ tags: { a: { tag: 'DONE', at: 5 }, b: { tag: 'x' }, c: null } })).toEqual({ a: { tag: 'DONE', at: 5 } });
    expect(parseTags(null)).toEqual({});
    expect(parseTags({ tags: [] })).toEqual({});
  });
});

describe('nome personalizado', () => {
  it('parseTitles ignora lixo', () => {
    expect(parseTitles({ titles: { a: 'Nome', b: 5, c: '  ', d: null } })).toEqual({ a: 'Nome' });
    expect(parseTitles({})).toEqual({});
    expect(parseTitles({ titles: [] })).toEqual({});
  });
  it('o nome personalizado ganha do original; sem ele, o original', () => {
    expect(displayTitle({ s: 'Meu' }, 's', 'Orig')).toBe('Meu');
    expect(displayTitle({ s: 'Meu' }, 'x', 'Orig')).toBe('Orig');
    expect(displayTitle({}, undefined, 'Orig')).toBe('Orig');
    expect(originalTitleHint({ s: 'Meu' }, 's', 'Orig')).toBe('Orig');
    expect(originalTitleHint({}, 's', 'Orig')).toBeNull();
    expect(originalTitleHint({ s: 'Orig' }, 's', 'Orig')).toBeNull();
  });
});

import { evalSync, planRename, SYNC_TIMEOUT_MS } from './thread-tags-model';

describe('/rename para o Claude Code', () => {
  const ok = { canMessage: true, status: 'idle', provider: 'claude' };
  it('envia /rename só quando a sessão recebe tin e não espera pergunta/permissão', () => {
    expect(planRename(ok, 'Novo')).toEqual({ send: true, text: '/rename Novo' });
    expect(planRename({ ...ok, canMessage: false }, 'Novo').send).toBe(false);
    expect(planRename({ ...ok, status: 'waiting' }, 'Novo').send).toBe(false);
    expect(planRename({ ...ok, permission: {} }, 'Novo').send).toBe(false);
    expect(planRename({ ...ok, provider: 'codex' }, 'Novo').send).toBe(false);
    expect(planRename(ok, '').send).toBe(false);
    expect(planRename(undefined, 'x').send).toBe(false);
  });
  it('sincroniza quando o título do transcript vira o nome novo; timeout após 60s', () => {
    const s = { name: 'Novo', since: 1000 };
    expect(evalSync(s, 'Antigo', 2000)).toBe('pending');
    expect(evalSync(s, 'Novo', 2000)).toBe('synced');
    expect(evalSync(s, 'Antigo', 1000 + SYNC_TIMEOUT_MS + 1)).toBe('timeout');
    expect(evalSync(s, undefined, 1000 + SYNC_TIMEOUT_MS)).toBe('pending');
    const long = { name: 'x'.repeat(100), since: 0 };
    expect(evalSync(long, `${'x'.repeat(89)}…`, 5)).toBe('synced');
  });
});

import { isDesktop, titlesWithoutDesktop } from './thread-tags-model';
describe('phiên app desktop: không đổi tên', () => {
  it('bỏ qua override khi origin desktop', () => {
    expect(displayTitle({ s1: 'Tên lệch' }, 's1', 'Gốc', 'desktop')).toBe('Gốc');
    expect(displayTitle({ s1: 'Tên lệch' }, 's1', 'Gốc', 'cli')).toBe('Tên lệch');
    expect(originalTitleHint({ s1: 'Tên lệch' }, 's1', 'Gốc', 'desktop')).toBeNull();
    expect(isDesktop({ origin: 'desktop' })).toBe(true);
    expect(isDesktop({ origin: 'cli' })).toBe(false);
    expect(titlesWithoutDesktop({ a: 'x', b: 'y' }, [{ sessionId: 'a', origin: 'desktop' }, { sessionId: 'b', origin: 'cli' }])).toEqual({ b: 'y' });
  });
});

describe('tên phiên theo thẻ (/rename <TAG>: <tên>)', () => {
  it('thêm thẻ vào tên chưa có tiền tố', () => {
    expect(taggedTitle('Việc A', 'DONE')).toBe('DONE: Việc A');
  });
  it('thay tiền tố thẻ cũ', () => {
    expect(taggedTitle('DOING: Việc A', 'DONE')).toBe('DONE: Việc A');
    expect(taggedTitle('DONE: Việc A', 'PENDING')).toBe('PENDING: Việc A');
  });
  it('không phân biệt hoa thường và khoảng trắng quanh dấu :', () => {
    expect(taggedTitle('doing :   Việc A', 'CANCEL')).toBe('CANCEL: Việc A');
    expect(taggedTitle('  DONE:Việc A  ', 'DOING')).toBe('DOING: Việc A');
  });
  it('bỏ thẻ: bỏ tiền tố, giữ nguyên tên còn lại', () => {
    expect(taggedTitle('DONE: Việc A', null)).toBe('Việc A');
    expect(taggedTitle('Việc A', null)).toBe('Việc A');
  });
  it('chỉ bỏ tiền tố đầu tiên và tên có dấu : giữa chừng giữ nguyên', () => {
    expect(taggedTitle('Báo cáo: Q1', 'DOING')).toBe('DOING: Báo cáo: Q1');
    expect(taggedTitle('DONE: Báo cáo: Q1', null)).toBe('Báo cáo: Q1');
  });
  it('từ không phải thẻ đứng đầu không bị coi là tiền tố', () => {
    expect(taggedTitle('DONEish: Việc', 'DOING')).toBe('DOING: DONEish: Việc');
    expect(taggedTitle('DONE Việc', 'DOING')).toBe('DOING: DONE Việc');
  });
  it('tên rỗng sau khi bỏ tiền tố trả về rỗng', () => {
    expect(taggedTitle('DONE:', 'DOING')).toBe('');
    expect(taggedTitle('   ', null)).toBe('');
  });
});

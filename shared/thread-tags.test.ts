import { describe, expect, it } from 'vitest';
import { parseTagRequest } from './thread-tags';

describe('parseTagRequest', () => {
  it('aceita ids seguros e tag válido ou null, sem repetidos', () => {
    expect(parseTagRequest({ ids: ['a-1', 'a-1', 'b.2'], tag: 'DONE' })).toEqual({ ids: ['a-1', 'b.2'], tag: 'DONE' });
    expect(parseTagRequest({ ids: ['x'], tag: null })).toEqual({ ids: ['x'], tag: null });
  });
  it('recusa corpo ruim', () => {
    expect(parseTagRequest(null)).toHaveProperty('error');
    expect(parseTagRequest({ tag: 'DONE' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: [], tag: 'DONE' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: ['a'], tag: 'done' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: ['a'] })).toHaveProperty('error');
    expect(parseTagRequest({ ids: [1], tag: 'DONE' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: ['../x'], tag: 'DONE' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: ['a b'], tag: 'DONE' })).toHaveProperty('error');
    expect(parseTagRequest({ ids: ['a'.repeat(201)], tag: 'DONE' })).toHaveProperty('error');
  });
  it('limita a 500 ids', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
    expect(parseTagRequest({ ids: ids(500), tag: 'DOING' })).not.toHaveProperty('error');
    expect(parseTagRequest({ ids: ids(501), tag: 'DOING' })).toHaveProperty('error');
  });
});

import { cleanTitle, MAX_TITLE, parseTitleRequest } from './thread-tags';

describe('parseTitleRequest', () => {
  it('apara, junta espaços e troca controle/quebra de linha por espaço', () => {
    expect(parseTitleRequest({ id: 's1', title: '  Meu \n\t thread\u0007 ' })).toEqual({ id: 's1', title: 'Meu thread' });
    expect(cleanTitle('a\r\nb')).toBe('a b');
  });
  it('vazio (ou só controle) = remover', () => {
    expect(parseTitleRequest({ id: 's1', title: '' })).toEqual({ id: 's1', title: '' });
    expect(parseTitleRequest({ id: 's1', title: ' \n\u0000 ' })).toEqual({ id: 's1', title: '' });
  });
  it('limite de 120 caracteres', () => {
    expect(parseTitleRequest({ id: 's1', title: 'x'.repeat(MAX_TITLE) })).not.toHaveProperty('error');
    expect(parseTitleRequest({ id: 's1', title: 'x'.repeat(MAX_TITLE + 1) })).toHaveProperty('error');
    expect(parseTitleRequest({ id: 's1', title: 'x'.repeat(5000) })).toHaveProperty('error');
  });
  it('recusa id/título inválidos', () => {
    expect(parseTitleRequest(null)).toHaveProperty('error');
    expect(parseTitleRequest({ id: '../x', title: 'a' })).toHaveProperty('error');
    expect(parseTitleRequest({ title: 'a' })).toHaveProperty('error');
    expect(parseTitleRequest({ id: 's1', title: 5 })).toHaveProperty('error');
    expect(parseTitleRequest({ id: 's1' })).toHaveProperty('error');
  });
});

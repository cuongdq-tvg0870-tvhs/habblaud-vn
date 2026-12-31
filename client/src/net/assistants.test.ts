import { describe, expect, it, vi } from 'vitest';
import { createConversation, deleteConversation, fetchAssistants, fetchConversations, fetchHistory, parseConversations, parseInfos, parseMessages, renameConversation, sendAssistantMessage } from './assistants';

const C1 = '123e4567-e89b-12d3-a456-426614174000';
const calls = (spy: unknown) => (spy as { mock: { calls: [string, RequestInit][] } }).mock.calls;

const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const f = (r: Response | Error) => vi.fn(async () => (r instanceof Error ? Promise.reject(r) : r)) as unknown as typeof fetch;

describe('parse', () => {
  it('só contatos válidos; cor ruim vira cinza', () => {
    expect(parseInfos({ assistants: [{ id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'x' }, { id: 'zzz' }, 5, { id: 'codex', name: 'C', chip: 'X', color: 'red;x', model: 'm' }] }).map((a) => [a.id, a.color])).toEqual([
      ['codex', '#4aa8e8'],
      ['codex', '#8b98b3'],
    ]);
    expect(parseInfos(null)).toEqual([]);
  });
  it('só mensagens válidas', () => {
    expect(parseMessages({ messages: [{ id: 'a', role: 'user', text: 't', at: 1 }, { id: 'b', role: 'x', text: 't', at: 1 }, { id: 'c', role: 'system', text: 's', at: 2, error: true }] })).toEqual([
      { id: 'a', role: 'user', text: 't', at: 1 },
      { id: 'c', role: 'system', text: 's', at: 2, error: true },
    ]);
  });
});

describe('chamadas', () => {
  it('fetchAssistants: falha ou 403 = nenhum contato', async () => {
    expect(await fetchAssistants(f(res(403)))).toEqual([]);
    expect(await fetchAssistants(f(new Error('x')))).toEqual([]);
    expect(await fetchAssistants(f(res(200, { assistants: [{ id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'x' }] })))).toHaveLength(1);
  });
  it('fetchHistory', async () => {
    expect(await fetchHistory('codex', C1, f(res(404)))).toBeNull();
    expect(await fetchHistory('codex', C1, f(res(200, { messages: [], busy: true })))).toEqual({ messages: [], busy: true });
  });
  it('send: ok, bloqueio 422, 409, outros erros e rede', async () => {
    const ok = await sendAssistantMessage('codex', C1, 'oi', f(res(200, { messages: [{ id: 'a', role: 'user', text: 'oi', at: 1 }], failed: true })));
    expect(ok).toMatchObject({ kind: 'ok', failed: true });
    expect(await sendAssistantMessage('codex', C1, 'oi', f(res(422, { error: 'x', code: 'token' })))).toEqual({ kind: 'blocked', code: 'token', error: 'x' });
    expect(await sendAssistantMessage('codex', C1, 'oi', f(res(422, { error: 'x', code: 'inventado' })))).toEqual({ kind: 'error', status: 422 });
    expect(await sendAssistantMessage('codex', C1, 'oi', f(res(409)))).toEqual({ kind: 'busy' });
    expect(await sendAssistantMessage('codex', C1, 'oi', f(res(500)))).toEqual({ kind: 'error', status: 500 });
    expect(await sendAssistantMessage('codex', C1, 'oi', f(new Error('rede')))).toEqual({ kind: 'error', status: 0 });
  });
  it('send manda JSON {text} para a rota da conversa; 404 = gone', async () => {
    const spy = f(res(200, { messages: [] }));
    await sendAssistantMessage('codex', C1, 'olá', spy);
    const [url, init] = (spy as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe(`/api/assistants/codex/conversations/${C1}/messages`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ text: 'olá' });
    expect(await sendAssistantMessage('codex', C1, 'x', f(res(404)))).toEqual({ kind: 'gone' });
  });
});

describe('conversas', () => {
  const C2 = '223e4567-e89b-12d3-a456-426614174000';
  it('parseConversations: só id uuid + título; números ruins viram 0', () => {
    const list = parseConversations({ conversations: [{ id: C1, title: 'a', createdAt: 1, updatedAt: 2, messages: 3, lastText: 'x', lastAt: 4, busy: true }, { id: '../x', title: 'b' }, { id: C2, title: 'c', messages: 'x' }, 7] });
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ id: C1, title: 'a', createdAt: 1, updatedAt: 2, messages: 3, lastText: 'x', lastAt: 4, busy: true });
    expect(list[1]).toMatchObject({ id: C2, messages: 0, lastText: '', lastAt: 0 });
    expect(parseConversations(null)).toEqual([]);
  });
  it('fetchConversations: lê a lista; falha = null', async () => {
    const spy = f(res(200, { conversations: [{ id: C1, title: 'a' }] }));
    expect(await fetchConversations('codex', spy)).toHaveLength(1);
    expect(calls(spy)[0][0]).toBe('/api/assistants/codex/conversations');
    expect(await fetchConversations('codex', f(res(404)))).toBeNull();
    expect(await fetchConversations('codex', f(new Error('x')))).toBeNull();
  });
  it('createConversation: POST e devolve o id; id estranho ou erro = null', async () => {
    const spy = f(res(201, { id: C1 }));
    expect(await createConversation('codex', spy)).toBe(C1);
    expect(calls(spy)[0][1].method).toBe('POST');
    expect(await createConversation('codex', f(res(201, { id: '../x' })))).toBeNull();
    expect(await createConversation('codex', f(res(404)))).toBeNull();
    expect(await createConversation('codex', f(new Error('x')))).toBeNull();
  });
  it('renameConversation manda PATCH {title}; deleteConversation: ok, 404 = ok, 409 = busy, resto = error', async () => {
    const spy = f(res(200, { ok: true }));
    expect(await renameConversation('codex', C1, 'novo nome', spy)).toBe(true);
    expect(calls(spy)[0][0]).toBe(`/api/assistants/codex/conversations/${C1}`);
    expect(calls(spy)[0][1].method).toBe('PATCH');
    expect(JSON.parse(calls(spy)[0][1].body as string)).toEqual({ title: 'novo nome' });
    expect(await renameConversation('codex', C1, '', f(res(422)))).toBe(false);
    const del = f(res(200, { ok: true }));
    expect(await deleteConversation('codex', C1, del)).toBe('ok');
    expect(calls(del)[0][1].method).toBe('DELETE');
    expect(await deleteConversation('codex', C1, f(res(404)))).toBe('ok');
    expect(await deleteConversation('codex', C1, f(res(409)))).toBe('busy');
    expect(await deleteConversation('codex', C1, f(res(500)))).toBe('error');
    expect(await deleteConversation('codex', C1, f(new Error('x')))).toBe('error');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { threadTags } from './thread-tags';

const agent = { id: 'a1', sessionId: 's1', canMessage: true, status: 'idle', permission: undefined, provider: 'claude' } as never;
const calls: { url: string; body: unknown }[] = [];

function mockFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ url, body });
      if (url.endsWith('/title')) return { ok: true, json: async () => ({ titles: body.title ? { [body.id]: body.title } : {} }) };
      return { ok: true, json: async () => ({}) };
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
  threadTags.sync.clear();
  threadTags.titles = {};
});

describe('renameThread', () => {
  it('grava o nome e manda /rename pela fila de mensagens; depois sincroniza e solta o override', async () => {
    mockFetch();
    expect(await threadTags.renameThread(agent, '  Novo nome ')).toBeNull();
    expect(calls.map((c) => c.url)).toEqual(['/api/thread-tags/title', '/api/messages']);
    expect(calls[1].body).toEqual({ agentId: 'a1', text: '/rename Novo nome' });
    expect(threadTags.sync.get('s1')?.state).toBe('pending');
    expect(threadTags.checkSync('s1', 'Antigo')).toBe('pending');
    expect(threadTags.checkSync('s1', 'Novo nome')).toBe('synced');
    await Promise.resolve();
    expect(threadTags.sync.has('s1')).toBe(false);
    expect(calls.at(-1)).toEqual({ url: '/api/thread-tags/title', body: { id: 's1', title: '' } });
  });

  it('sem entrega (espera/sem plugin): não envia e mostra o aviso (timeout); passou de 60s também', async () => {
    mockFetch();
    await threadTags.renameThread({ ...(agent as object), status: 'waiting' } as never, 'N1');
    expect(calls.map((c) => c.url)).toEqual(['/api/thread-tags/title']);
    expect(threadTags.sync.get('s1')?.state).toBe('timeout');
    threadTags.sync.clear();
    await threadTags.renameThread(agent, 'N2');
    expect(threadTags.checkSync('s1', 'Antigo', Date.now() + 61_000)).toBe('timeout');
    expect(threadTags.titles.s1).toBe('N2'); // override mantido
  });

  it('restaurar o nome original só remove o override (nada de /rename vazio)', async () => {
    mockFetch();
    await threadTags.renameThread(agent, '');
    expect(calls.map((c) => c.url)).toEqual(['/api/thread-tags/title']);
    expect(calls[0].body).toEqual({ id: 's1', title: '' });
  });
});

describe('planRename: ký tự điều khiển không lọt vào /rename', () => {
  it('ESC, NEL, xuống dòng thành khoảng trắng', async () => {
    const { planRename } = await import('./thread-tags-model');
    const a = { canMessage: true, status: 'idle', provider: 'claude' };
    const p = planRename(a, 'Tên\u001b[31m đỏ\u0085dòng2\nlệnh');
    expect(p.text).toBe('/rename Tên [31m đỏ dòng2 lệnh');
    expect(/[\u0000-\u001f\u007f-\u009f]/.test(p.text)).toBe(false);
  });
});

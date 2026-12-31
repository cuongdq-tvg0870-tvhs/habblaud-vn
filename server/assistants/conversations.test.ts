// Várias conversas por contato: migração do formato antigo, criar/renomear/apagar, título, rotas.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssistantRoutes } from './http';
import { AssistantService, type AssistantDef } from './service';

const dirs: string[] = [];
const closers: (() => void)[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'hab-conv-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  while (closers.length) closers.pop()!();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const CODEX: AssistantDef = { id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'm', url: 'http://codex.test', key: 'k', timeoutMs: 1000 };
// Segundo contato (só de teste): a conversa de um não vale no outro.
const OUTRO: AssistantDef = { ...CODEX, id: 'outro' as AssistantDef['id'], name: 'Outro' };
function fetcher() {
  return vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'resposta' } }] }))) as unknown as typeof fetch;
}
const make = (dir = tmp(), defs = [CODEX, OUTRO]) => ({ dir, svc: new AssistantService(defs, { dir, fetch: fetcher() }) });

describe('migração do formato antigo (<contato>.json)', () => {
  const legacy = [
    { id: 'a', role: 'user', text: 'pergunta antiga bem longa que passa de quarenta e oito caracteres com certeza', at: 1000 },
    { id: 'b', role: 'assistant', text: 'resposta antiga', at: 2000 },
  ];
  function seed() {
    const dir = tmp();
    mkdirSync(join(dir, 'assistants'), { recursive: true });
    writeFileSync(join(dir, 'assistants', 'codex.json'), JSON.stringify(legacy));
    writeFileSync(join(dir, 'assistants', 'outro.json'), JSON.stringify(legacy));
    return dir;
  }

  it('vira a 1ª conversa, continua nela e o arquivo vira .migrated.bak', async () => {
    const dir = seed();
    const { svc } = make(dir);
    const list = svc.conversations('codex')!;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ messages: 2, lastText: 'resposta antiga', createdAt: 1000, updatedAt: 2000 });
    expect(list[0].title.length).toBeLessThanOrEqual(48);
    expect(list[0].title.startsWith('pergunta antiga')).toBe(true);
    expect(existsSync(join(dir, 'assistants', 'codex.json'))).toBe(false);
    expect(existsSync(join(dir, 'assistants', 'codex.json.migrated.bak'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'assistants', 'codex.json.migrated.bak'), 'utf8'))).toHaveLength(2);
    await svc.send('codex', 'continua');
    expect(svc.history('codex')).toHaveLength(4);
  });

  it('só migra uma vez: reiniciar não duplica; índice e conversa ficam em disco', () => {
    const dir = seed();
    make(dir).svc.conversations('codex');
    const again = make(dir).svc.conversations('codex')!;
    expect(again).toHaveLength(1);
    const files = readdirSync(join(dir, 'assistants', 'codex'));
    expect(files).toContain('index.json');
    expect(files).toHaveLength(2);
  });

  it('arquivo antigo vazio ou corrompido: nenhuma conversa, sem quebrar', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'assistants'), { recursive: true });
    writeFileSync(join(dir, 'assistants', 'codex.json'), '{nao json');
    writeFileSync(join(dir, 'assistants', 'outro.json'), '[]');
    const { svc } = make(dir);
    expect(svc.conversations('codex')).toEqual([]);
    expect(svc.conversations('outro')).toEqual([]);
  });
});

describe('conversas', () => {
  it('criar não apaga; a lista vem da mais recente para a mais antiga e traz resumo', async () => {
    let t = 1000;
    const dir = tmp();
    const svc = new AssistantService([CODEX], { dir, fetch: fetcher(), now: () => (t += 1000) });
    const a = svc.createConversation('codex')!.id;
    await svc.send('codex', 'primeira conversa', a);
    const b = svc.createConversation('codex')!.id;
    await svc.send('codex', 'segunda conversa', b);
    expect(svc.conversations('codex')!.map((c) => c.id)).toEqual([b, a]);
    await svc.send('codex', 'de novo na primeira', a); // sobe ao topo
    const list = svc.conversations('codex')!;
    expect(list.map((c) => c.id)).toEqual([a, b]);
    expect(list[0]).toMatchObject({ messages: 4, lastText: 'resposta' });
    expect(list[1].title).toBe('segunda conversa');
    expect(svc.history('codex', b)!.map((m) => m.text)).toEqual(['segunda conversa', 'resposta']);
  });

  it('conversa nova nasce sem título; o título vem da 1ª mensagem do usuário e não muda depois', async () => {
    const { svc } = make();
    const c = svc.createConversation('codex')!.id;
    expect(svc.conversations('codex')![0]).toMatchObject({ title: '', messages: 0, lastText: '', lastAt: 0 });
    await svc.send('codex', 'Como funciona\no   balanceamento de carga em um cluster Kubernetes de produção?', c);
    await svc.send('codex', 'outra pergunta', c);
    const title = svc.conversations('codex')![0].title;
    expect(title).not.toContain('\n');
    expect(Array.from(title).length).toBeLessThanOrEqual(48);
    expect(title.startsWith('Como funciona o balanceamento')).toBe(true);
  });

  it('renomear: ok, trim, limite de 80, vazio recusado, desconhecido', () => {
    const { svc } = make();
    const c = svc.createConversation('codex')!.id;
    expect(svc.rename('codex', c, '  Meu   projeto \n novo ')).toBe('ok');
    expect(svc.conversations('codex')![0].title).toBe('Meu projeto novo');
    expect(svc.rename('codex', c, 'x'.repeat(200))).toBe('ok');
    expect(Array.from(svc.conversations('codex')![0].title)).toHaveLength(80);
    expect(svc.rename('codex', c, '   ')).toBe('empty');
    expect(svc.rename('codex', c, 42)).toBe('empty');
    expect(svc.rename('codex', '123e4567-e89b-12d3-a456-426614174000', 'x')).toBe('not-found');
    expect(svc.rename('nada', c, 'x')).toBe('not-found');
  });

  it('apagar remove a conversa e o arquivo dela; as outras ficam; ocupada = busy', async () => {
    const dir = tmp();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let slow = false;
    const f = (async () => {
      if (slow) await gate;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'r' } }] }));
    }) as unknown as typeof fetch;
    const svc = new AssistantService([CODEX], { dir, fetch: f });
    const a = svc.createConversation('codex')!.id;
    const b = svc.createConversation('codex')!.id;
    await svc.send('codex', 'texto na a', a);
    await svc.send('codex', 'texto na b', b);
    expect(existsSync(join(dir, 'assistants', 'codex', `${a}.json`))).toBe(true);
    slow = true;
    const pending = svc.send('codex', 'lenta', b);
    await Promise.resolve();
    expect(svc.remove('codex', b)).toBe('busy');
    expect(svc.conversations('codex')!.find((c) => c.id === b)!.busy).toBe(true);
    release();
    await pending;
    expect(svc.remove('codex', a)).toBe('ok');
    expect(existsSync(join(dir, 'assistants', 'codex', `${a}.json`))).toBe(false);
    expect(svc.history('codex', a)).toBeUndefined();
    expect(svc.conversations('codex')!.map((c) => c.id)).toEqual([b]);
    expect(svc.remove('codex', a)).toBe('not-found');
  });

  it('busy é por conversa: outra conversa do mesmo contato aceita mensagem', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const f = (async () => {
      if (++n === 1) await gate;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'r' } }] }));
    }) as unknown as typeof fetch;
    const svc = new AssistantService([CODEX], { dir: tmp(), fetch: f });
    const a = svc.createConversation('codex')!.id;
    const b = svc.createConversation('codex')!.id;
    const first = svc.send('codex', 'a', a);
    await Promise.resolve();
    expect(await svc.send('codex', 'outra', a)).toEqual({ kind: 'busy' });
    expect((await svc.send('codex', 'em b', b)).kind).toBe('ok');
    expect(svc.isBusy('codex', a)).toBe(true);
    expect(svc.isBusy('codex', b)).toBe(false);
    release();
    await first;
  });

  it('id de conversa que não é do índice (path traversal, outro contato) = não existe', async () => {
    const { svc, dir } = make();
    writeFileSync(join(dir, 'segredo.json'), '[]');
    const c = svc.createConversation('codex')!.id;
    for (const bad of ['../segredo', '..', '../../etc/passwd', 'index', 'index.json', '', c.toUpperCase(), `${c}/../${c}`, '123e4567-e89b-12d3-a456-426614174000']) {
      expect(svc.history('codex', bad), bad).toBeUndefined();
      expect(await svc.send('codex', 'oi', bad), bad).toEqual({ kind: 'not-found' });
      expect(svc.remove('codex', bad), bad).toBe('not-found');
    }
    expect(svc.history('outro', c)).toBeUndefined(); // conversa de um contato não vale no outro
    expect(existsSync(join(dir, 'segredo.json'))).toBe(true);
  });

  it('sem conversa, send cria a primeira (compatível com a rota antiga); history() cai na mais recente', async () => {
    const { svc } = make();
    expect(svc.history('codex')).toEqual([]);
    const out = await svc.send('codex', 'oi');
    expect(out).toMatchObject({ kind: 'ok', conv: svc.conversations('codex')![0].id });
    expect(svc.conversations('codex')).toHaveLength(1);
    const second = svc.createConversation('codex')!.id;
    await svc.send('codex', 'na mais recente'); // sem id: vai para a mais recente
    expect(svc.history('codex', second)!.map((m) => m.text)).toContain('na mais recente');
  });

  it('mensagem bloqueada não cria conversa', async () => {
    const { svc } = make();
    expect((await svc.send('codex', 'chave ' + 'ghp_' + 'abcdefgh1234')).kind).toBe('blocked');
    expect(svc.conversations('codex')).toEqual([]);
  });

  it('o diário de uso continua por contato (não por conversa)', async () => {
    const { ChatUsageLedger } = await import('./usage');
    const now = Date.UTC(2026, 11, 6, 5);
    const ledger = new ChatUsageLedger(null, () => now);
    const svc = new AssistantService([CODEX], { dir: tmp(), fetch: fetcher(), usage: ledger });
    const a = svc.createConversation('codex')!.id;
    const b = svc.createConversation('codex')!.id;
    await svc.send('codex', 'x', a);
    await svc.send('codex', 'y', b);
    expect(ledger.sum(now - 3_600_000, now + 3_600_000).codexCalls).toBe(2);
  });

  it('conversas guardam no máximo 200 mensagens', async () => {
    const { svc } = make(tmp(), [CODEX]);
    const c = svc.createConversation('codex')!.id;
    for (let i = 0; i < 105; i++) await svc.send('codex', `p${i}`, c);
    expect(svc.history('codex', c)).toHaveLength(200);
  });
});

describe('rotas /conversations', () => {
  async function serve() {
    const dir = tmp();
    const svc = new AssistantService([CODEX, OUTRO], { dir, fetch: fetcher() });
    const routes = createAssistantRoutes(svc);
    const server = http.createServer((req, res) => routes(req, res, new URL(req.url ?? '/', 'http://x').pathname));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, json: (await res.json()) as any };
    };
    return { call, svc, dir };
  }

  it('fluxo completo: criar, mandar, listar, renomear, apagar', async () => {
    const { call } = await serve();
    expect((await call('GET', '/api/assistants/codex/conversations')).json).toEqual({ conversations: [] });
    const made = await call('POST', '/api/assistants/codex/conversations', {});
    expect(made.status).toBe(201);
    const id = made.json.id as string;
    const sent = await call('POST', `/api/assistants/codex/conversations/${id}/messages`, { text: 'olá' });
    expect(sent.status).toBe(200);
    expect(sent.json.conv).toBe(id);
    expect((await call('GET', `/api/assistants/codex/conversations/${id}/messages`)).json).toMatchObject({ conv: id, busy: false, messages: [{ role: 'user' }, { role: 'assistant' }] });
    const list = (await call('GET', '/api/assistants/codex/conversations')).json.conversations;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, title: 'olá', messages: 2 });
    expect((await call('PATCH', `/api/assistants/codex/conversations/${id}`, { title: 'Novo nome' })).status).toBe(200);
    expect((await call('PATCH', `/api/assistants/codex/conversations/${id}`, { title: '  ' })).status).toBe(422);
    expect((await call('GET', '/api/assistants/codex/conversations')).json.conversations[0].title).toBe('Novo nome');
    expect((await call('DELETE', `/api/assistants/codex/conversations/${id}`, {})).json).toEqual({ ok: true });
    expect((await call('GET', `/api/assistants/codex/conversations/${id}/messages`)).status).toBe(404);
    expect((await call('DELETE', `/api/assistants/codex/conversations/${id}`, {})).status).toBe(404);
  });

  it('422 com segredo; 404 para conversa de outro contato', async () => {
    const { call } = await serve();
    const id = (await call('POST', '/api/assistants/codex/conversations', {})).json.id as string;
    expect((await call('POST', `/api/assistants/codex/conversations/${id}/messages`, { text: 'x ' + 'ghp_' + 'abcdefgh1234' })).status).toBe(422);
    expect((await call('POST', `/api/assistants/outro/conversations/${id}/messages`, { text: 'oi' })).status).toBe(404);
  });

  it('rotas antigas apontam para a conversa mais recente; /reset cria uma nova sem apagar', async () => {
    const { call } = await serve();
    await call('POST', '/api/assistants/codex/messages', { text: 'primeira' });
    const reset = await call('POST', '/api/assistants/codex/reset', {});
    expect(reset.json).toMatchObject({ ok: true });
    expect(typeof reset.json.conv).toBe('string');
    expect((await call('GET', '/api/assistants/codex/messages')).json.messages).toEqual([]);
    await call('POST', '/api/assistants/codex/messages', { text: 'segunda' });
    const list = (await call('GET', '/api/assistants/codex/conversations')).json.conversations;
    expect(list).toHaveLength(2);
    expect(list.map((c: any) => c.title).sort()).toEqual(['primeira', 'segunda']);
  });

  it('ids com traversal, métodos errados e contato desconhecido', async () => {
    const { call, dir } = await serve();
    writeFileSync(join(dir, 'assistants-segredo.json'), '[]');
    for (const bad of ['..%2F..%2Fx', 'index', 'abc', '%2Fetc%2Fpasswd']) {
      expect((await call('GET', `/api/assistants/codex/conversations/${bad}/messages`)).status, bad).toBe(404);
      expect((await call('DELETE', `/api/assistants/codex/conversations/${bad}`, {})).status, bad).toBe(404);
      expect((await call('PATCH', `/api/assistants/codex/conversations/${bad}`, { title: 'x' })).status, bad).toBe(404);
    }
    expect((await call('GET', '/api/assistants/codex/conversations/%E0%A4%A/messages')).status).toBe(400);
    const id = (await call('POST', '/api/assistants/codex/conversations', {})).json.id as string;
    expect((await call('PUT', `/api/assistants/codex/conversations/${id}`, {})).status).toBe(405);
    expect((await call('GET', `/api/assistants/codex/conversations/${id}/images`)).status).toBe(404);
    expect((await call('PUT', '/api/assistants/codex/conversations', {})).status).toBe(405);
    expect((await call('GET', '/api/assistants/nada/conversations')).status).toBe(404);
    expect((await call('POST', '/api/assistants/nada/conversations', {})).status).toBe(404);
  });

  it('sem configuração: conversations = 404', async () => {
    const routes = createAssistantRoutes(undefined);
    const server = http.createServer((req, res) => routes(req, res, new URL(req.url ?? '/', 'http://x').pathname));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => server.close());
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assistants/codex/conversations`);
    expect(res.status).toBe(404);
  });
});

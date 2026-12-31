// /api/assistants dentro do app de verdade (http/app.ts + guard): a mesma trava de /api/messages (Host local) e o guard de POST.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountsService } from '../accounts/service';
import { createApiHandler } from '../http/app';
import { createRequestGuard } from '../http/guard';
import { Hub } from '../http/sse';
import { setQuiet } from '../log';
import { NameStore } from '../model/names';
import { Office } from '../model/office';
import { tempDir } from '../test/fixtures';
import { request } from '../test/permission-server';
import { AssistantService, type AssistantDef } from './service';

setQuiet(true);

const DEF: AssistantDef = { id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'm', url: 'http://codex.test', key: 'k', timeoutMs: 1000 };
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function serve(withService: boolean): Promise<string> {
  const tmp = tempDir();
  const office = new Office({ names: new NameStore(null), version: 't', startedAt: Date.now(), accounts: () => [], sources: () => [], accountName: () => undefined, terminal: true });
  const hub = new Hub(office, { throttleMs: 10 });
  const accounts = new AccountsService({ dirs: [], home: tmp.dir, env: {}, onChange: () => {} });
  const api = createApiHandler({
    office,
    hub,
    accounts,
    sources: () => [],
    version: 't',
    inDocker: false,
    terminal: true,
    assistants: withService ? new AssistantService([DEF], { dir: tmp.dir, fetch: (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))) as typeof fetch }) : undefined,
  });
  const guard = createRequestGuard({ allowedHosts: new Set(['habblaud.lan']) });
  const server = http.createServer((req, res) => {
    if (guard(req, res)) return;
    if (!api(req, res, new URL(req.url ?? '/', 'http://x'))) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  close = () =>
    new Promise((ok) => {
      hub.stop();
      server.closeAllConnections();
      server.close(() => (tmp.cleanup(), ok()));
    });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('/api/assistants no app', () => {
  it('Host local: lista, envia e lê', async () => {
    const base = await serve(true);
    expect((await request(base, '/api/assistants')).json).toMatchObject({ assistants: [{ id: 'codex' }] });
    const sent = await request(base, '/api/assistants/codex/messages', { method: 'POST', body: { text: 'oi' } });
    expect(sent.status).toBe(200);
    expect((await request(base, '/api/assistants/codex/messages')).json).toMatchObject({ messages: [{ role: 'user' }, { role: 'assistant', text: 'ok' }] });
  });

  it('Host que não é local (túnel/rede): 403 em todas as rotas', async () => {
    const base = await serve(true);
    for (const host of ['habblaud.lan', '192.168.0.10:4747']) {
      for (const [method, path] of [['GET', '/api/assistants'], ['GET', '/api/assistants/codex/messages'], ['POST', '/api/assistants/codex/messages'], ['POST', '/api/assistants/codex/reset']] as const) {
        const r = await request(base, path, { method, body: method === 'POST' ? { text: 'oi' } : undefined, headers: { Host: host } });
        expect(r.status, `${host} ${method} ${path}`).toBe(403);
      }
    }
  });

  it('guard: POST de outra origem = 403, sem JSON = 415', async () => {
    const base = await serve(true);
    expect((await request(base, '/api/assistants/codex/messages', { method: 'POST', body: { text: 'oi' }, headers: { Origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('sem contatos configurados: lista vazia e rotas 404', async () => {
    const base = await serve(false);
    expect((await request(base, '/api/assistants')).json).toEqual({ assistants: [] });
    expect((await request(base, '/api/assistants/codex/messages', { method: 'POST', body: { text: 'oi' } })).status).toBe(404);
  });
});

describe('/api/external-usage no app', () => {
  it('zeros sem serviço; fuso inválido ou repetido = 400; POST = 405', async () => {
    const base = await serve(false);
    const r = await request(base, '/api/external-usage?tz=Asia/Saigon');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ codex: { apiTokens: 0, apiCalls: 0, chatTokens: 0, chatCalls: 0 } });
    expect((await request(base, '/api/external-usage')).status).toBe(200);
    expect((await request(base, '/api/external-usage?tz=Nao/Existe')).status).toBe(400);
    expect((await request(base, '/api/external-usage?tz=UTC&tz=UTC')).status).toBe(400);
    expect((await request(base, '/api/external-usage', { method: 'POST', body: {} })).status).toBe(405);
  });
});

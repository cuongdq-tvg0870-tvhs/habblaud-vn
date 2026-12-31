// Rotas /api/assistants (server/assistants/http.ts) numa porta livre, com o fetch do serviço simulado (sem rede).
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAssistantRoutes } from './http';
import { AssistantService, type AssistantDef } from './service';

const DEF: AssistantDef = { id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'modelo-teste', url: 'http://codex.test', key: 'k', timeoutMs: 1000 };
const closers: (() => void)[] = [];
afterEach(() => {
  while (closers.length) closers.pop()!();
});

async function serve(enabled: boolean, reply: () => Promise<Response> = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'oi!' } }] }))) {
  const dir = mkdtempSync(join(tmpdir(), 'hab-assist-http-'));
  const svc = enabled ? new AssistantService([DEF], { dir, fetch: reply as unknown as typeof fetch }) : undefined;
  const routes = createAssistantRoutes(svc);
  const server = http.createServer((req, res) => routes(req, res, new URL(req.url ?? '/', 'http://x').pathname));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  closers.push(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };
  return { call, svc };
}

describe('/api/assistants', () => {
  it('lista os contatos configurados, sem URL nem chave', async () => {
    const { call } = await serve(true);
    const r = await call('GET', '/api/assistants');
    expect(r.status).toBe(200);
    expect(r.json.assistants).toEqual([{ id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'modelo-teste' }]);
  });

  it('sem configuração: lista vazia e o resto 404', async () => {
    const { call } = await serve(false);
    expect((await call('GET', '/api/assistants')).json.assistants).toEqual([]);
    expect((await call('GET', '/api/assistants/codex/messages')).status).toBe(404);
    expect((await call('POST', '/api/assistants/codex/messages', { text: 'oi' })).status).toBe(404);
    expect((await call('POST', '/api/assistants/codex/reset', {})).status).toBe(404);
  });

  it('fluxo: envia, lê o histórico, zera', async () => {
    const { call } = await serve(true);
    const sent = await call('POST', '/api/assistants/codex/messages', { text: 'olá' });
    expect(sent.status).toBe(200);
    expect(sent.json.failed).toBe(false);
    expect(sent.json.messages.map((m: any) => [m.role, m.text])).toEqual([
      ['user', 'olá'],
      ['assistant', 'oi!'],
    ]);
    const hist = await call('GET', '/api/assistants/codex/messages');
    expect(hist.json.messages).toHaveLength(2);
    expect(hist.json.busy).toBe(false);
    expect((await call('POST', '/api/assistants/codex/reset', {})).json).toMatchObject({ ok: true });
    expect((await call('GET', '/api/assistants/codex/conversations')).json.conversations).toHaveLength(2); // a antiga NÃO foi apagada
    expect((await call('GET', '/api/assistants/codex/messages')).json.messages).toEqual([]);
  });

  it('segredo = 422 com code, e nada é salvo', async () => {
    const { call } = await serve(true);
    const r = await call('POST', '/api/assistants/codex/messages', { text: 'tenho ' + 'ghp_' + 'abcdefghijklmnopqrstuv' });
    expect(r.status).toBe(422);
    expect(r.json.code).toBe('token');
    expect(typeof r.json.error).toBe('string');
    expect((await call('GET', '/api/assistants/codex/messages')).json.messages).toEqual([]);
  });

  it('erro do serviço = 200 com failed:true (não 500)', async () => {
    const { call } = await serve(true, async () => new Response('', { status: 429 }));
    const r = await call('POST', '/api/assistants/codex/messages', { text: 'oi' });
    expect(r.status).toBe(200);
    expect(r.json.failed).toBe(true);
    expect(r.json.messages[1]).toMatchObject({ role: 'system', error: true });
  });

  it('segunda mensagem durante a espera = 409', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call } = await serve(true, async () => {
      await gate;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
    });
    const first = call('POST', '/api/assistants/codex/messages', { text: 'a' });
    await new Promise((r) => setTimeout(r, 30));
    const second = await call('POST', '/api/assistants/codex/messages', { text: 'b' });
    expect(second.status).toBe(409);
    expect((await call('GET', '/api/assistants/codex/messages')).json.busy).toBe(true);
    release();
    expect((await first).status).toBe(200);
  });

  it('métodos e ids errados', async () => {
    const { call } = await serve(true);
    expect((await call('POST', '/api/assistants', {})).status).toBe(405);
    expect((await call('GET', '/api/assistants/codex/reset')).status).toBe(405);
    expect((await call('PUT', '/api/assistants/codex/messages', {})).status).toBe(405);
    expect((await call('GET', '/api/assistants/nao/messages')).status).toBe(404);
    expect((await call('GET', '/api/assistants/%E0%A4%A/messages')).status).toBe(400);
    expect((await call('GET', '/api/assistants/codex/x')).status).toBe(404);
  });

  it('corpo sem text = 422 vazio', async () => {
    const { call } = await serve(true);
    const r = await call('POST', '/api/assistants/codex/messages', {});
    expect(r.status).toBe(422);
    expect(r.json.code).toBe('empty');
  });
});

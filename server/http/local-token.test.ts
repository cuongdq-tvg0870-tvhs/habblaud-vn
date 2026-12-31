import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../accounts/service';
import { setQuiet } from '../log';
import { NameStore } from '../model/names';
import { Office } from '../model/office';
import { tempDir } from '../test/fixtures';
import { createApiHandler, sendJson, type ApiDeps } from './app';
import { createRequestGuard } from './guard';
import {
  checkLocalToken,
  LOCAL_TOKEN_COOKIE,
  loadLocalToken,
  localTokenPath,
  maybeIssueLocalCookie,
  needsLocalToken,
  readLocalToken,
  tokenEquals,
} from './local-token';
import { Hub } from './sse';

setQuiet(true);

const TOKEN = 'cd'.repeat(32);
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function start(extra: Partial<ApiDeps> = {}, remote = false) {
  const tmp = tempDir();
  const dir = join(tmp.dir, '.claude');
  mkdirSync(join(dir, 'sessions'), { recursive: true });
  const accounts = new AccountsService({ dirs: [dir], home: tmp.dir, env: {}, onChange: () => {} });
  const office = new Office({ names: new NameStore(null), version: '1', startedAt: Date.now(), accounts: (s) => accounts.list(s), sources: () => [], accountName: () => undefined });
  const hub = new Hub(office, { throttleMs: 10 });
  hub.start();
  const hit = vi.fn();
  const stub = (req: http.IncomingMessage, res: http.ServerResponse, path: string) => {
    hit(path);
    req.resume();
    sendJson(res, 200, { ok: true, path });
  };
  const api = createApiHandler({
    office,
    hub,
    accounts,
    sources: () => [],
    version: '1',
    inDocker: false,
    terminal: true,
    permissions: stub,
    messages: stub,
    localToken: TOKEN,
    remote: { is: () => remote, allows: () => true },
    ...extra,
  });
  const guard = createRequestGuard();
  const server = http.createServer((req, res) => {
    if (guard(req, res)) return;
    const url = new URL(req.url ?? '/', 'http://x');
    maybeIssueLocalCookie(req, res, url.pathname, TOKEN);
    if (!api(req, res, url)) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html>');
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(
    () =>
      new Promise<void>((ok) => {
        hub.stop();
        server.closeAllConnections();
        server.close(() => ok());
      }),
    tmp.cleanup,
  );
  return { base, hit };
}

const post = (base: string, path: string, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' });

describe('rotas protegidas pela chave local', () => {
  const SENSITIVE = ['/api/permissions/abc/decision', '/api/messages', '/api/mod/inbox', '/api/mod/inbox/ack', '/api/codex/bridge/poll', '/api/claude/control/poll', '/api/host/spawn/poll', '/api/spawn', '/api/thread-tags'];

  it.each(SENSITIVE)('%s sem chave = 401, chave errada = 403, nada chega à rota', async (path) => {
    const { base, hit } = await start();
    const r1 = await post(base, path);
    expect(r1.status).toBe(401);
    expect(((await r1.json()) as { code: string }).code).toBe('local_token_required');
    const r2 = await post(base, path, { 'X-Habblaud-Token': 'ef'.repeat(32) });
    expect(r2.status).toBe(403);
    const r3 = await post(base, path, { Cookie: `${LOCAL_TOKEN_COOKIE}=errada` });
    expect(r3.status).toBe(403);
    expect(hit).not.toHaveBeenCalled();
  });

  it('chave certa no cabeçalho passa (permissões e mensagens)', async () => {
    const { base, hit } = await start();
    expect((await post(base, '/api/permissions/abc/decision', { 'X-Habblaud-Token': TOKEN })).status).toBe(200);
    expect((await post(base, '/api/mod/inbox', { 'X-Habblaud-Token': TOKEN })).status).toBe(200);
    expect(hit).toHaveBeenCalledTimes(2);
  });

  it('GET de rota de hook (permissions/:id/wait) também exige a chave', async () => {
    const { base } = await start();
    expect((await fetch(`${base}/api/permissions/abc/wait`)).status).toBe(401);
    expect((await fetch(`${base}/api/permissions/abc/wait`, { headers: { 'X-Habblaud-Token': TOKEN } })).status).toBe(200);
  });

  it('leituras públicas da página seguem abertas', async () => {
    const { base } = await start();
    expect((await fetch(`${base}/api/snapshot`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/mod/summary`)).status).toBe(200);
  });

  it('cookie da página: posto na navegação local e aceito no POST', async () => {
    const { base, hit } = await start();
    // O fetch do Node reescreve Sec-Fetch-*: navegação simulada com http.get.
    const set = await new Promise<string>((ok, bad) => {
      http
        .get(`${base}/`, { headers: { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' } }, (r) => {
          r.resume();
          ok((r.headers['set-cookie'] ?? []).join('\n'));
        })
        .on('error', bad);
    });
    expect(set).toContain(`${LOCAL_TOKEN_COOKIE}=${TOKEN}`);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Strict');
    const cookie = set.split(';')[0];
    const r = await post(base, '/api/messages', { Cookie: cookie, Origin: base });
    expect(r.status).toBe(200);
    expect(hit).toHaveBeenCalledWith('/api/messages');
    // A barreira de Origin continua valendo com o cookie.
    expect((await post(base, '/api/messages', { Cookie: cookie, Origin: 'http://evil.example' })).status).toBe(403);
  });

  it('cookie não é dado a fetch comum, a /api nem a Host que não é loopback', async () => {
    const { base } = await start();
    expect((await fetch(`${base}/`)).headers.get('set-cookie')).toBeNull();
    expect((await fetch(`${base}/api/snapshot`, { headers: { 'Sec-Fetch-Mode': 'navigate' } })).headers.get('set-cookie')).toBeNull();
    const res = { setHeader: vi.fn() } as unknown as http.ServerResponse;
    const req = { method: 'GET', headers: { host: '192.168.0.5:4747', 'sec-fetch-mode': 'navigate' } } as unknown as http.IncomingMessage;
    expect(maybeIssueLocalCookie(req, res, '/', TOKEN)).toBe(false);
  });

  it('GET /api/access da própria origem também entrega o cookie (PWA), com Max-Age; outra porta/cross-site não', () => {
    const mk = (headers: Record<string, string>, cookie?: string) => {
      const res = { setHeader: vi.fn() } as unknown as http.ServerResponse;
      const req = { method: 'GET', headers: { host: 'localhost:4747', ...(cookie ? { cookie } : {}), ...headers } } as unknown as http.IncomingMessage;
      return { res, req };
    };
    const own = mk({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' });
    expect(maybeIssueLocalCookie(own.req, own.res, '/api/access', TOKEN)).toBe(true);
    const [name, value] = (own.res.setHeader as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(name).toBe('Set-Cookie');
    expect(value).toContain(`${LOCAL_TOKEN_COOKIE}=${TOKEN}`);
    expect(value).toContain('Max-Age=');
    expect(value).toContain('HttpOnly');
    // já tem o cookie certo: não repete
    const again = mk({ 'sec-fetch-site': 'same-origin' }, `${LOCAL_TOKEN_COOKIE}=${TOKEN}`);
    expect(maybeIssueLocalCookie(again.req, again.res, '/api/access', TOKEN)).toBe(false);
    // outra porta do localhost é same-site, não same-origin; sem o cabeçalho (curl) também não; outras rotas /api não
    for (const [h, p] of [[{ 'sec-fetch-site': 'same-site' }, '/api/access'], [{ 'sec-fetch-site': 'cross-site' }, '/api/access'], [{}, '/api/access'], [{ 'sec-fetch-site': 'same-origin' }, '/api/snapshot']] as const) {
      const x = mk({ ...h });
      expect(maybeIssueLocalCookie(x.req, x.res, p, TOKEN)).toBe(false);
    }
  });

  it('porta remota não é afetada pela chave local', async () => {
    const { base, hit } = await start({}, true);
    expect((await post(base, '/api/permissions/abc/decision')).status).toBe(200);
    expect(hit).toHaveBeenCalled();
  });
});

describe('funções da chave', () => {
  it('needsLocalToken', () => {
    expect(needsLocalToken('/api/snapshot', 'GET')).toBe(false);
    expect(needsLocalToken('/api/stream', 'GET')).toBe(false);
    expect(needsLocalToken('/index.html', 'POST')).toBe(false);
    expect(needsLocalToken('/api/anything', 'POST')).toBe(true);
    expect(needsLocalToken('/api/host/files/poll', 'GET')).toBe(true);
    expect(needsLocalToken('/api/agents/x/terminal', 'GET')).toBe(true);
  });

  it('tokenEquals: tempo constante sobre digests de mesmo tamanho (tamanhos diferentes não lançam)', () => {
    expect(tokenEquals(TOKEN, TOKEN)).toBe(true);
    expect(tokenEquals('x', TOKEN)).toBe(false);
    expect(tokenEquals('', TOKEN)).toBe(false);
    expect(tokenEquals(TOKEN.slice(0, 63) + 'e', TOKEN)).toBe(false);
  });

  it('checkLocalToken: cabeçalho tem prioridade; vazio = missing', () => {
    const req = (headers: Record<string, string>) => ({ headers }) as unknown as http.IncomingMessage;
    expect(checkLocalToken(req({}), TOKEN)).toBe('missing');
    expect(checkLocalToken(req({ 'x-habblaud-token': TOKEN }), TOKEN)).toBe('ok');
    expect(checkLocalToken(req({ cookie: `a=1; ${LOCAL_TOKEN_COOKIE}=${TOKEN}` }), TOKEN)).toBe('ok');
    expect(checkLocalToken(req({ 'x-habblaud-token': 'nope' }), TOKEN)).toBe('invalid');
  });

  it('loadLocalToken cria com 0600, relê a mesma; sem criar = efêmera', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const file = join(tmp.dir, 'sub', 'local-token');
    const a = loadLocalToken(file);
    expect(a.ephemeral).toBe(false);
    expect(a.token).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, 'utf8')).toBe(a.token);
    expect(loadLocalToken(file).token).toBe(a.token);
    const missing = loadLocalToken(join(tmp.dir, 'nada'), false);
    expect(missing.ephemeral).toBe(true);
    writeFileSync(join(tmp.dir, 'ruim'), 'xyz');
    expect(readLocalToken({ HABBLAUD_LOCAL_TOKEN_FILE: join(tmp.dir, 'ruim') })).toBeUndefined();
    expect(readLocalToken({ HABBLAUD_LOCAL_TOKEN_FILE: file })).toBe(a.token);
    expect(localTokenPath({}, '/h')).toBe(join('/h', '.habblaud', 'local-token'));
  });
});

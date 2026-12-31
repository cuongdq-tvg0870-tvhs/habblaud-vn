// Chave secreta local (~/.habblaud/local-token): a porta local (127.0.0.1:4747) não confia só no Host loopback para as
// rotas que AGEM (decidir permissões, mandar mensagens, começar agentes, as rodadas do auxiliar do host, a caixa de
// entrada do plugin...). Qualquer processo da máquina fala com o loopback; só quem lê o arquivo da chave (o mesmo
// usuário, quiçá) passa. Os hooks/plugins/auxiliar mandam a chave no cabeçalho X-Habblaud-Token; a página aberta pelo
// próprio computador a recebe num cookie HttpOnly SameSite=Strict, posto ao carregar a página. A porta remota (login)
// não usa nada disto. A chave nunca vai para o log.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isLoopbackHost } from './guard';

export const LOCAL_TOKEN_HEADER = 'x-habblaud-token';
export const LOCAL_TOKEN_COOKIE = 'habblaud_local';
const TOKEN_RE = /^[0-9a-f]{64}$/;

/** Caminho da chave: HABBLAUD_LOCAL_TOKEN_FILE ou <home>/.habblaud/local-token (o mesmo que os hooks leem). */
export function localTokenPath(env: NodeJS.ProcessEnv, home: string): string {
  const explicit = env.HABBLAUD_LOCAL_TOKEN_FILE?.trim();
  return explicit || join(home, '.habblaud', 'local-token');
}

/**
 * Lê a chave (64 hex). Faltando/inválida e `create`: gera 32 bytes, grava com 0600 e devolve. Sem criar (arquivo montado
 * só leitura no Docker) ou falhou a gravação: devolve uma chave efêmera (ninguém de fora a conhece: as rotas protegidas
 * ficam fechadas para os clientes do host, o que é o lado seguro) e `ephemeral: true`.
 */
export function loadLocalToken(file: string, create = true): { token: string; ephemeral: boolean } {
  try {
    if (existsSync(file)) {
      const hex = readFileSync(file, 'utf8').trim().toLowerCase();
      if (TOKEN_RE.test(hex)) return { token: hex, ephemeral: false };
    }
    if (create) {
      const token = randomBytes(32).toString('hex');
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, token, { mode: 0o600 });
      chmodSync(file, 0o600);
      return { token, ephemeral: false };
    }
  } catch {
    // cai na chave efêmera
  }
  return { token: randomBytes(32).toString('hex'), ephemeral: true };
}

/** Só lê (clientes do host: auxiliar, scripts): a chave válida ou undefined. Nunca cria nem lança. */
export function readLocalToken(env: NodeJS.ProcessEnv = process.env, home: string = env.HOME || env.USERPROFILE || ''): string | undefined {
  try {
    const hex = readFileSync(localTokenPath(env, home), 'utf8').trim().toLowerCase();
    return TOKEN_RE.test(hex) ? hex : undefined;
  } catch {
    return undefined;
  }
}

/** Compara em tempo constante (digests do mesmo tamanho, qualquer que seja o tamanho do que chegou). */
export function tokenEquals(given: string, expected: string): boolean {
  const h = (s: string) => createHash('sha256').update(s, 'utf8').digest();
  return timingSafeEqual(h(given), h(expected));
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** O que a requisição trouxe: cabeçalho (hooks/auxiliar) ou cookie (página). */
export function presentedToken(req: IncomingMessage): string | undefined {
  const h = req.headers[LOCAL_TOKEN_HEADER];
  const header = Array.isArray(h) ? h[0] : h;
  if (header) return header.trim();
  const c = req.headers.cookie;
  return cookieValue(Array.isArray(c) ? c.join(';') : c, LOCAL_TOKEN_COOKIE);
}

/** 'ok' | 'missing' (401) | 'invalid' (403). */
export function checkLocalToken(req: IncomingMessage, expected: string): 'ok' | 'missing' | 'invalid' {
  const got = presentedToken(req);
  if (!got) return 'missing';
  return tokenEquals(got, expected) ? 'ok' : 'invalid';
}

/**
 * Rota que exige a chave na porta local: tudo que muda estado (POST/PUT/DELETE...) e, mesmo em GET, o que lê conteúdo
 * das sessões ou serve aos hooks/auxiliar (permissões, mensagens, caixa do plugin, codex/claude/host, terminal,
 * sessões, entregas). Ficam abertas as leituras da página: snapshot, stream, health, access, mod/summary, estáticos...
 */
export function needsLocalToken(path: string, method: string): boolean {
  if (path !== '/api' && !path.startsWith('/api/')) return false;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return true;
  return (
    path === '/api/permissions' ||
    path.startsWith('/api/permissions/') ||
    path === '/api/messages' ||
    path.startsWith('/api/messages/') ||
    path.startsWith('/api/assistants/') ||
    path.startsWith('/api/mod/inbox') ||
    path.startsWith('/api/codex/') ||
    path.startsWith('/api/claude/') ||
    path.startsWith('/api/host/') ||
    path === '/api/pty' ||
    path.startsWith('/api/pty/') ||
    /^\/api\/agents\/[^/]+\/terminal$/.test(path) ||
    path.startsWith('/api/sessions/') ||
    path.startsWith('/api/deliveries/file/')
  );
}

/**
 * Entrega a chave à página: navegação (Sec-Fetch-Mode: navigate) de documento fora de /api, com Host loopback, na
 * porta local. HttpOnly (o JS da página não a lê), SameSite=Strict (outro site não a usa). Devolve se pôs o cookie.
 */
export function maybeIssueLocalCookie(req: IncomingMessage, res: ServerResponse, path: string, token: string): boolean {
  const method = req.method ?? 'GET';
  if (method !== 'GET') return false;
  if (!isLoopbackHost(req.headers.host)) return false;
  if (path === '/api' || path.startsWith('/api/')) {
    // Rede de segurança do app instalado (PWA): quando a navegação passa pelo service worker o cookie pode não ser
    // entregue. A página sempre chama GET /api/access ao abrir, então ele também entrega a chave, mas só para o
    // fetch da PRÓPRIA origem (outra porta do localhost é "same-site", não "same-origin": não recebe).
    if (path !== '/api/access' || req.headers['sec-fetch-site'] !== 'same-origin') return false;
  } else {
    if (req.headers['sec-fetch-mode'] !== 'navigate') return false;
    const dest = req.headers['sec-fetch-dest'];
    if (dest !== undefined && dest !== 'document') return false;
  }
  const existing = cookieValue(typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined, LOCAL_TOKEN_COOKIE);
  if (existing && tokenEquals(existing, token)) return false;
  // Max-Age: sem ele o cookie some quando o navegador/app fecha e o chat deixa de abrir até recarregar.
  res.setHeader('Set-Cookie', `${LOCAL_TOKEN_COOKIE}=${token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`);
  return true;
}

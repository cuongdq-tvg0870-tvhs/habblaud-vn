// Cliente das rotas /api/assistants (server/assistants/http.ts): contatos de IA de fora (Codex) no Chat.
// Nada de rede além do próprio servidor do Habblaud. Os erros viram valores (nunca lançam), para a tela mostrar o motivo.
import { type AssistantInfo, type AssistantMessage, type AssistantSendResult, type ConversationInfo, CONV_ID_RE, type ScreenCode } from '../../../shared/assistants';

const TIMEOUT_MS = 8_000;
/** O serviço pode demorar a responder; o servidor corta antes deste limite. */
const SEND_TIMEOUT_MS = 330_000;
const CODES: readonly ScreenCode[] = ['token', 'private-key', 'db-url', 'password', 'people', 'too-long', 'empty'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseInfos(v: unknown): AssistantInfo[] {
  const list = isObj(v) && Array.isArray(v.assistants) ? v.assistants : [];
  const out: AssistantInfo[] = [];
  for (const a of list) {
    if (isObj(a) && a.id === 'codex' && typeof a.name === 'string' && typeof a.chip === 'string' && typeof a.color === 'string' && typeof a.model === 'string') {
      out.push({ id: a.id, name: a.name, chip: a.chip, color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#8b98b3', model: a.model });
    }
  }
  return out;
}

export function parseMessages(v: unknown): AssistantMessage[] {
  const list = isObj(v) && Array.isArray(v.messages) ? v.messages : [];
  const out: AssistantMessage[] = [];
  for (const m of list) {
    if (isObj(m) && typeof m.id === 'string' && typeof m.text === 'string' && typeof m.at === 'number' && (m.role === 'user' || m.role === 'assistant' || m.role === 'system')) {
      out.push({ id: m.id, role: m.role, text: m.text, at: m.at, ...(m.error === true ? { error: true } : {}) });
    }
  }
  return out;
}

const json = (res: Response): Promise<unknown> => res.json().catch(() => ({}));
const init = (method: string, ms: number, body?: unknown): RequestInit => ({
  method,
  credentials: 'same-origin',
  cache: 'no-store',
  headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
  signal: AbortSignal.timeout(ms),
});

/** Contatos configurados; qualquer falha (403 pelo acesso remoto, servidor antigo, rede) = nenhum. */
export async function fetchAssistants(f: typeof fetch = fetch): Promise<AssistantInfo[]> {
  try {
    const res = await f('/api/assistants', init('GET', TIMEOUT_MS));
    return res.ok ? parseInfos(await json(res)) : [];
  } catch {
    return [];
  }
}

export function parseConversations(v: unknown): ConversationInfo[] {
  const list = isObj(v) && Array.isArray(v.conversations) ? v.conversations : [];
  const out: ConversationInfo[] = [];
  for (const c of list) {
    if (isObj(c) && typeof c.id === 'string' && CONV_ID_RE.test(c.id) && typeof c.title === 'string') {
      const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
      out.push({ id: c.id, title: c.title, createdAt: n(c.createdAt), updatedAt: n(c.updatedAt), messages: n(c.messages), lastText: typeof c.lastText === 'string' ? c.lastText : '', lastAt: n(c.lastAt), ...(c.busy === true ? { busy: true } : {}) });
    }
  }
  return out;
}

type AssistantId = AssistantInfo['id'];
const base = (id: AssistantId): string => `/api/assistants/${id}/conversations`;

/** Conversas de um contato (a mais recente primeiro); null = falhou. */
export async function fetchConversations(id: AssistantId, f: typeof fetch = fetch): Promise<ConversationInfo[] | null> {
  try {
    const res = await f(base(id), init('GET', TIMEOUT_MS));
    return res.ok ? parseConversations(await json(res)) : null;
  } catch {
    return null;
  }
}

/** Abre uma conversa nova e vazia; devolve o id (null = falhou). Nunca apaga nada. */
export async function createConversation(id: AssistantId, f: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await f(base(id), init('POST', TIMEOUT_MS, {}));
    const body = await json(res);
    return res.ok && isObj(body) && typeof body.id === 'string' && CONV_ID_RE.test(body.id) ? body.id : null;
  } catch {
    return null;
  }
}

export async function fetchHistory(id: AssistantId, conv: string, f: typeof fetch = fetch): Promise<{ messages: AssistantMessage[]; busy: boolean } | null> {
  try {
    const res = await f(`${base(id)}/${encodeURIComponent(conv)}/messages`, init('GET', TIMEOUT_MS));
    if (!res.ok) return null;
    const body = await json(res);
    return { messages: parseMessages(body), busy: isObj(body) && body.busy === true };
  } catch {
    return null;
  }
}

export type SendOutcome =
  | { kind: 'ok'; messages: AssistantMessage[]; failed: boolean }
  | { kind: 'blocked'; code: ScreenCode; error: string }
  | { kind: 'busy' }
  | { kind: 'gone' }
  | { kind: 'error'; status: number };

export async function sendAssistantMessage(id: AssistantId, conv: string, text: string, f: typeof fetch = fetch): Promise<SendOutcome> {
  try {
    const res = await f(`${base(id)}/${encodeURIComponent(conv)}/messages`, init('POST', SEND_TIMEOUT_MS, { text }));
    const body = await json(res);
    if (res.status === 409) return { kind: 'busy' };
    if (res.status === 404) return { kind: 'gone' };
    if (res.status === 422 && isObj(body)) {
      const code = CODES.find((c) => c === body.code);
      if (code) return { kind: 'blocked', code, error: typeof body.error === 'string' ? body.error : '' };
    }
    if (!res.ok) return { kind: 'error', status: res.status };
    const r = body as Partial<AssistantSendResult>;
    return { kind: 'ok', messages: parseMessages(body), failed: r.failed === true };
  } catch {
    return { kind: 'error', status: 0 };
  }
}

export async function renameConversation(id: AssistantId, conv: string, title: string, f: typeof fetch = fetch): Promise<boolean> {
  try {
    return (await f(`${base(id)}/${encodeURIComponent(conv)}`, init('PATCH', TIMEOUT_MS, { title }))).ok;
  } catch {
    return false;
  }
}

/** Apaga a conversa. 'busy' = ainda esperando resposta (o servidor recusa). */
export async function deleteConversation(id: AssistantId, conv: string, f: typeof fetch = fetch): Promise<'ok' | 'busy' | 'error'> {
  try {
    const res = await f(`${base(id)}/${encodeURIComponent(conv)}`, init('DELETE', TIMEOUT_MS, {}));
    return res.ok || res.status === 404 ? 'ok' : res.status === 409 ? 'busy' : 'error';
  } catch {
    return 'error';
  }
}

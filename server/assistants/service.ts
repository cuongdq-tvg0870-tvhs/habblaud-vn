// Conversa com o Codex (serviço de fora, API no estilo OpenAI) dentro do Chat. Cada contato guarda o histórico em
// <dados>/assistants/<id>/ (várias conversas por contato, no máximo 200 mensagens cada; ver store.ts). Antes de sair qualquer texto, screen.ts recusa segredos e
// dados de pessoas. Nunca registra no log o texto das mensagens nem a chave.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tr } from '../../shared/i18n';
import {
  ASSISTANT_CONTEXT,
  ASSISTANT_HISTORY_MAX,
  type AssistantId,
  type AssistantInfo,
  type AssistantMessage,
  type ConversationInfo,
  type ScreenCode,
  makeTitle,
} from '../../shared/assistants';
import { ConversationStore, type ConvMeta } from './store';
import { screenMessage } from './screen';
import type { ChatUsageLedger } from './usage';

export const SYSTEM_PROMPT =
  'Bạn là chuyên gia cố vấn kỹ thuật cho một kỹ sư phần mềm / quản lý dự án người Việt: góp ý, phân tích, review code, thiết kế ca test, tìm hiểu kiến thức, nháp nội dung. ' +
  "Bạn đang được gọi từ Habblaud — một văn phòng ảo hiển thị các agent AI; đó chỉ là tên ứng dụng, KHÔNG liên quan nhà ở/bất động sản. " +
  'Bạn không có quyền đọc file hay máy của người dùng; chỉ dựa vào nội dung được gửi. ' +
  'Không yêu cầu mật khẩu/khoá/token. Trả lời tiếng Việt, gọn, ghi rõ chỗ CHẮC/chỗ ĐOÁN.';

const CODEX_TIMEOUT_MS = 180_000;
const DEFAULT_CODEX_MODEL = 'cx/gpt-5.6-terra';
const REPLY_MAX = 60_000;

export interface AssistantDef extends AssistantInfo {
  url: string;
  key: string;
  timeoutMs: number;
}

function httpOrigin(v: string | undefined): string | undefined {
  const s = v?.trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : undefined;
  } catch {
    return undefined;
  }
}

/** Contatos ligados pelas variáveis: Codex (HABBLAUD_CODEX_CHAT_URL/KEY/MODEL). */
export function parseAssistantDefs(env: Record<string, string | undefined>): AssistantDef[] {
  const out: AssistantDef[] = [];
  const url = httpOrigin(env.HABBLAUD_CODEX_CHAT_URL);
  const key = env.HABBLAUD_CODEX_CHAT_KEY?.trim();
  if (url && key) {
    out.push({ id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: env.HABBLAUD_CODEX_CHAT_MODEL?.trim() || DEFAULT_CODEX_MODEL, url, key, timeoutMs: CODEX_TIMEOUT_MS });
  }
  return out;
}

export type SendOutcome =
  | { kind: 'not-found' }
  | { kind: 'blocked'; code: ScreenCode; reason: string }
  | { kind: 'busy' }
  | { kind: 'ok'; messages: AssistantMessage[]; failed: boolean; conv: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `usage.total_tokens` da resposta (0 se faltar ou não for número). */
export function replyTokens(body: unknown): number {
  const u = isObj(body) ? body.usage : undefined;
  const n = isObj(u) ? u.total_tokens : undefined;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** `choices[0].message.content` (texto, ou lista de partes com `text`). */
export function replyText(body: unknown): string {
  if (!isObj(body) || !Array.isArray(body.choices) || !isObj(body.choices[0]) || !isObj(body.choices[0].message)) return '';
  const c = body.choices[0].message.content;
  if (typeof c === 'string') return c.trim();
  if (Array.isArray(c)) return c.map((p) => (isObj(p) && typeof p.text === 'string' ? p.text : '')).join('').trim();
  return '';
}

export class AssistantService {
  private busy = new Set<string>();
  private store: ConversationStore;

  constructor(
    private defs: readonly AssistantDef[],
    private opts: {
      dir: string;
      fetch?: typeof fetch;
      now?: () => number;
      /** Id das mensagens. */
      newId?: () => string;
      /** Id das conversas (uuid). */
      newConvId?: () => string;
      usage?: ChatUsageLedger;
      onUsage?: () => void;
    },
  ) {
    this.store = new ConversationStore(join(opts.dir, 'assistants'), { now: opts.now, newId: opts.newConvId });
  }

  get enabled(): boolean {
    return this.defs.length > 0;
  }

  list(): AssistantInfo[] {
    return this.defs.map(({ id, name, chip, color, model }) => ({ id, name, chip, color, model }));
  }

  private def(id: string): AssistantDef | undefined {
    return this.defs.find((d) => d.id === id);
  }

  /** Carrega (e, uma vez, migra) as conversas do contato. */
  private open(id: string): AssistantDef | undefined {
    const d = this.def(id);
    if (d) this.store.ensure(d.id);
    return d;
  }

  private newMeta(d: AssistantDef): ConvMeta {
    return this.store.create(d.id);
  }

  /** Conversa pedida (ou, sem id, a mais recente). */
  private pick(d: AssistantDef, conv: string | undefined): ConvMeta | undefined {
    return conv === undefined ? this.store.list(d.id)[0] : this.store.get(d.id, conv);
  }

  private key(d: AssistantDef, conv: string): string {
    return `${d.id}:${conv}`;
  }

  isBusy(id: string, conv?: string): boolean {
    const d = this.open(id);
    const meta = d ? this.pick(d, conv) : undefined;
    return !!d && !!meta && this.busy.has(this.key(d, meta.id));
  }

  /** Conversas do contato, a mais recente primeiro. undefined = contato desconhecido. */
  conversations(id: string): ConversationInfo[] | undefined {
    const d = this.open(id);
    if (!d) return undefined;
    return this.store.list(d.id).map((m) => {
      const list = this.store.messages(d.id, m.id).filter((x) => x.role !== 'system');
      const last = list.at(-1);
      const lastText = last ? last.text.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
      return { id: m.id, title: m.title, createdAt: m.createdAt, updatedAt: m.updatedAt, messages: list.length, lastText, lastAt: last?.at ?? 0, ...(this.busy.has(this.key(d, m.id)) ? { busy: true } : {}) };
    });
  }

  /** Conversa nova e vazia (nunca apaga as outras). */
  createConversation(id: string): { id: string } | undefined {
    const d = this.open(id);
    return d ? { id: this.newMeta(d).id } : undefined;
  }

  /** Mensagens da conversa (sem id: a mais recente; sem nenhuma: lista vazia). undefined = contato ou conversa desconhecidos. */
  history(id: string, conv?: string): AssistantMessage[] | undefined {
    const d = this.open(id);
    if (!d) return undefined;
    const meta = this.pick(d, conv);
    if (!meta) return conv === undefined ? [] : undefined;
    return [...this.store.messages(d.id, meta.id)];
  }

  rename(id: string, conv: string, title: unknown): 'ok' | 'not-found' | 'empty' {
    const d = this.open(id);
    if (!d || !this.store.get(d.id, conv)) return 'not-found';
    return typeof title === 'string' && this.store.rename(d.id, conv, title) ? 'ok' : 'empty';
  }

  /** Apaga a conversa. Esperando resposta = 'busy'. */
  remove(id: string, conv: string): 'ok' | 'not-found' | 'busy' {
    const d = this.open(id);
    if (!d || !this.store.get(d.id, conv)) return 'not-found';
    if (this.busy.has(this.key(d, conv))) return 'busy';
    this.store.remove(d.id, conv);
    return 'ok';
  }

  /** Rota antiga /reset: agora abre uma conversa NOVA (não apaga nada). Devolve o id dela. */
  reset(id: string): string | undefined {
    return this.createConversation(id)?.id;
  }

  private msg(role: AssistantMessage['role'], text: string, error?: boolean): AssistantMessage {
    const m: AssistantMessage = { id: (this.opts.newId ?? randomUUID)(), role, text, at: (this.opts.now ?? Date.now)() };
    if (error) m.error = true;
    return m;
  }

  /** Grava as mensagens (no máximo 200). */
  private put(d: AssistantDef, meta: ConvMeta, list: AssistantMessage[]): AssistantMessage[] {
    const kept = list.slice(-ASSISTANT_HISTORY_MAX);
    this.store.save(d.id, meta.id, kept);
    return kept;
  }

  async send(id: string, text: unknown, conv?: string): Promise<SendOutcome> {
    const d = this.open(id);
    if (!d) return { kind: 'not-found' };
    if (conv !== undefined && !this.store.get(d.id, conv)) return { kind: 'not-found' };
    const screened = screenMessage(typeof text === 'string' ? text : '');
    if (!screened.ok) return { kind: 'blocked', code: screened.code, reason: screened.reason };
    const meta = this.pick(d, conv) ?? this.newMeta(d);
    const k = this.key(d, meta.id);
    if (this.busy.has(k)) return { kind: 'busy' };
    this.busy.add(k);
    try {
      const body = (text as string).trim();
      const user = this.msg('user', body);
      const history = this.put(d, meta, [...this.store.messages(d.id, meta.id), user]);
      this.store.setTitleIfEmpty(d.id, meta.id, makeTitle(body));
      const context = history.filter((m) => m.role !== 'system').slice(-ASSISTANT_CONTEXT);
      const out = await this.ask(d, context);
      if ('text' in out) {
        this.opts.usage?.record(out.tokens);
        this.opts.onUsage?.();
      }
      const reply = 'text' in out ? this.msg('assistant', out.text.slice(0, REPLY_MAX)) : this.msg('system', tr('não disponível: {0}', [out.reason]), true);
      this.put(d, meta, [...this.store.messages(d.id, meta.id), reply]);
      return { kind: 'ok', messages: [user, reply], failed: !('text' in out), conv: meta.id };
    } finally {
      this.busy.delete(k);
    }
  }

  /** Chama o serviço. Os motivos de erro são frases curtas e fixas: nunca ecoam URL, chave nem corpo da resposta. */
  private async ask(d: AssistantDef, context: readonly AssistantMessage[]): Promise<{ text: string; tokens: number } | { reason: string }> {
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...context.map((m) => ({ role: m.role, content: m.text }))];
    try {
      const res = await (this.opts.fetch ?? fetch)(`${d.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${d.key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ model: d.model, messages }),
        signal: AbortSignal.timeout(d.timeoutMs),
      });
      if (res.status === 401 || res.status === 403) return { reason: tr('chave recusada ({0})', [res.status]) };
      if (res.status === 429) return { reason: tr('limite de uso atingido (429)') };
      if (!res.ok) return { reason: tr('HTTP {0}', [res.status]) };
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        return { reason: tr('resposta inválida') };
      }
      const text = replyText(json);
      return text ? { text, tokens: replyTokens(json) } : { reason: tr('resposta vazia') };
    } catch (err) {
      const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { reason: timeout ? tr('tempo esgotado') : tr('sem conexão') };
    }
  }
}

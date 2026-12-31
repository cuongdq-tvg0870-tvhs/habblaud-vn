// Modelo/esforço que cada sessão usa depois de um /model ou /effort pelo Habblaud (o transcript traz o modelo, mas não o
// esforço). Fica na memória e no localStorage, por id de sessão. Também guarda a troca de id quando o Claude Code
// retoma a sessão como cópia (--fork-session): o Chat segue a conversa para o thread novo.
const KEY = 'habblaud.session-settings';

export interface SessionSettings {
  model?: string;
  effort?: string;
}

interface Stored {
  [sessionId: string]: SessionSettings & { follow?: string };
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Stored) : {};
  } catch {
    return {};
  }
}

let cache: Stored | undefined;

function store(): Stored {
  return (cache ??= load());
}

function save(): void {
  try {
    // Só as 50 sessões mais recentes: o resto é lixo de sessões que já saíram.
    const keys = Object.keys(store());
    for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete store()[k];
    localStorage.setItem(KEY, JSON.stringify(store()));
  } catch {
    // sem armazenamento (modo privado): só na memória
  }
}

/** Guarda o que o servidor confirmou (OutboxMessage.control); com `sessionShort`, a conversa seguiu para a cópia. */
export function rememberSessionSettings(sessionId: string, c: { model?: string; effort?: string; forked?: boolean; sessionShort?: string }): void {
  const all = store();
  const prev = all[sessionId] ?? {};
  const next: SessionSettings & { follow?: string } = { ...prev, ...(c.model ? { model: c.model } : {}), ...(c.effort ? { effort: c.effort } : {}) };
  if (c.forked && c.sessionShort) {
    next.follow = c.sessionShort;
    all[c.sessionShort] = { model: next.model, effort: next.effort };
  }
  all[sessionId] = next;
  save();
}

/** O que se sabe da sessão (o id completo ou o curto da cópia). */
export function sessionSettings(sessionId: string): SessionSettings {
  const all = store();
  const hit = all[sessionId] ?? all[sessionId.slice(0, 8)];
  return hit ? { ...(hit.model ? { model: hit.model } : {}), ...(hit.effort ? { effort: hit.effort } : {}) } : {};
}

/** Id curto do thread novo para o qual a conversa de `sessionId` seguiu (cópia), se houve. */
export function followedSession(sessionId: string): string | undefined {
  return store()[sessionId]?.follow;
}

/** Testes: zera a memória. */
export function resetSessionSettings(): void {
  cache = {};
}

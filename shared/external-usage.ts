// Uso do Codex fora das sessões do CLI, para os cartões da barra superior: (1) os logs do auxiliar de agentes no
// host (codex-api.log, montado só leitura no Docker) e (2) o diário das conversas do próprio Chat
// (server/assistants/usage.ts). Código puro, compartilhado servidor/cliente e testado em external-usage.test.ts.
import { dayKeyOf, dayStart, hourStart, parseDayKey } from './daystats';

/** Corpo de GET /api/external-usage. */
export interface ExternalUsage {
  codex: { apiTokens: number; apiCalls: number; chatTokens: number; chatCalls: number };
}

export const EMPTY_EXTERNAL_USAGE: ExternalUsage = {
  codex: { apiTokens: 0, apiCalls: 0, chatTokens: 0, chatCalls: 0 },
};

/** Os logs só têm hora local do host, sem fuso: "2026-12-06T00:44:55". */
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
/** Passa disto, a coluna não é um número de tokens de verdade. */
const MAX_TOKENS = 1_000_000_000;

/** Instante (ms) de uma hora local do log (`logTz` = fuso do host); null se a linha não tem hora válida. */
export function logStampToMs(stamp: string, logTz: string): number | null {
  const m = STAMP.exec(stamp);
  if (!m || !parseDayKey(m[1])) return null;
  const h = Number(m[2]);
  const mi = Number(m[3]);
  const s = Number(m[4]);
  if (h > 23 || mi > 59 || s > 59) return null;
  return dayStart(m[1], logTz) + ((h * 60 + mi) * 60 + s) * 1000;
}

export interface LogCount {
  calls: number;
  tokens: number;
}

/**
 * Conta as linhas de `text` com hora em [from, to) (ms). Colunas separadas por TAB, a 1ª é a hora.
 * - `hora<TAB>modelo<TAB>pasta<TAB>tokens`. O número inteiro da ÚLTIMA coluna soma como tokens; linha antiga sem
 *   número (3 colunas, ou última coluna que não é inteiro) conta a chamada com 0 token; `UNAVAILABLE…` em qualquer coluna é
 *   falha: ignorada.
 * Linhas quebradas (sem TAB, sem hora, hora impossível) são ignoradas, nunca lançam.
 */
export function countAgentLog(text: string, from: number, to: number, logTz: string): LogCount {
  const out: LogCount = { calls: 0, tokens: 0 };
  for (const raw of text.split('\n')) {
    const cols = raw.replace(/\r$/, '').split('\t');
    if (cols.length < 2) continue;
    const at = logStampToMs(cols[0].trim(), logTz);
    if (at === null || at < from || at >= to) continue;
    if (cols.some((c) => c.trim().startsWith('UNAVAILABLE'))) continue;
    out.calls += 1;
    const last = cols.length >= 3 ? cols[cols.length - 1].trim() : '';
    if (/^\d{1,10}$/.test(last)) {
      const n = Number(last);
      if (n <= MAX_TOKENS) out.tokens += n;
    }
  }
  return out;
}

/** Diário das conversas do Chat: um balde por hora (epoch ms do começo da hora, em UTC), dá para fechar o "dia" de qualquer fuso. */
export interface ChatLedger {
  hours: Record<string, { codexTokens: number; codexCalls: number }>;
}

export const LEDGER_RETENTION_DAYS = 60;

export function emptyLedger(): ChatLedger {
  return { hours: {} };
}

/** Lê o arquivo do diário (qualquer lixo vira diário vazio / baldes inválidos são descartados). */
export function parseLedger(raw: unknown): ChatLedger {
  const out = emptyLedger();
  const hours = typeof raw === 'object' && raw !== null ? (raw as { hours?: unknown }).hours : undefined;
  if (typeof hours !== 'object' || hours === null) return out;
  for (const [k, v] of Object.entries(hours)) {
    const t = Number(k);
    const b = v as Record<string, unknown> | null;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
    if (!Number.isFinite(t) || t <= 0 || typeof b !== 'object' || b === null) continue;
    out.hours[String(hourStart(t))] = { codexTokens: num(b.codexTokens), codexCalls: num(b.codexCalls) };
  }
  return out;
}

/** Soma uma chamada (e os tokens) no balde da hora de `now`, e descarta o que passou da retenção. */
export function recordChat(ledger: ChatLedger, tokens: number, now: number): void {
  const key = String(hourStart(now));
  const b = (ledger.hours[key] ??= { codexTokens: 0, codexCalls: 0 });
  b.codexCalls += 1;
  b.codexTokens += Number.isFinite(tokens) && tokens > 0 ? Math.min(Math.floor(tokens), MAX_TOKENS) : 0;
  const oldest = now - LEDGER_RETENTION_DAYS * 86_400_000;
  for (const k of Object.keys(ledger.hours)) if (Number(k) < oldest) delete ledger.hours[k];
}

/** Soma o diário em [from, to): o balde conta pelo MEIO da hora (fusos de meia hora ficam certos). */
export function sumChat(ledger: ChatLedger, from: number, to: number): { codexTokens: number; codexCalls: number } {
  const out = { codexTokens: 0, codexCalls: 0 };
  for (const [k, b] of Object.entries(ledger.hours)) {
    const mid = Number(k) + 1_800_000;
    if (mid < from || mid >= to) continue;
    out.codexTokens += b.codexTokens;
    out.codexCalls += b.codexCalls;
  }
  return out;
}

/** "Hoje" no fuso `tz`: [início, fim) em ms. */
export function todayRange(now: number, tz: string): { from: number; to: number; day: string } {
  const day = dayKeyOf(now, tz);
  const next = dayKeyOf(dayStart(day, tz) + 36 * 3_600_000, tz);
  return { day, from: dayStart(day, tz), to: dayStart(next, tz) };
}

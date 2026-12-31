// Uso do Codex fora das sessões do CLI nos cartões da barra (GET /api/external-usage): agentes por API (logs do
// host) e conversas do Chat. A parte pura é testada em external-usage.test.ts; o DOM fica em usage.ts.
import { EMPTY_EXTERNAL_USAGE, type ExternalUsage } from '../../../shared/external-usage';
import { tr } from '../../../shared/i18n';
import { formatTokens } from './format';

const nat = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/** Corpo do servidor -> números seguros (campo faltando = 0); null só quando nem é objeto. */
export function parseExternalUsage(body: unknown): ExternalUsage | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const c = obj((body as Record<string, unknown>).codex);
  return {
    codex: { apiTokens: nat(c.apiTokens), apiCalls: nat(c.apiCalls), chatTokens: nat(c.chatTokens), chatCalls: nat(c.chatCalls) },
  };
}

export interface CodexTokenSplit {
  total: number;
  cli: number;
  api: number;
  chat: number;
}

/** Tokens de hoje do Codex: sessões do CLI + agentes por API + Chat. null enquanto nenhuma fonte respondeu. */
export function codexTokenSplit(cli: { in: number; out: number } | null, ext: ExternalUsage | null): CodexTokenSplit | null {
  if (!cli && !ext) return null;
  const c = cli ? cli.in + cli.out : 0;
  const e = ext ?? EMPTY_EXTERNAL_USAGE;
  return { total: c + e.codex.apiTokens + e.codex.chatTokens, cli: c, api: e.codex.apiTokens, chat: e.codex.chatTokens };
}

const calls = (n: number) => (n === 1 ? tr('1 chamada') : tr('{0} chamadas', [n]));

/** Linhas da dica do cartão do Codex: o total e a origem de cada parte (com o número de chamadas). */
export function codexUsageRows(cli: { in: number; out: number } | null, ext: ExternalUsage | null): [string, string][] {
  const s = codexTokenSplit(cli, ext);
  if (!s) return [];
  const e = ext ?? EMPTY_EXTERNAL_USAGE;
  const rows: [string, string][] = [[tr('Tokens hoje'), formatTokens(s.total)]];
  if (cli) rows.push([tr('Sessões do CLI'), formatTokens(s.cli)]);
  if (ext) {
    rows.push([tr('Agentes (API)'), `${formatTokens(s.api)} · ${calls(e.codex.apiCalls)}`]);
    rows.push([tr('Chat'), `${formatTokens(s.chat)} · ${calls(e.codex.chatCalls)}`]);
  }
  return rows;
}

// "Meu dia" > "Por agente": protocolo de GET /api/stats/agents e a parte pura do agrupamento (sem Node nem DOM).
// O servidor (server/history/agent-usage.ts) lê os transcripts e devolve, por agente (lead ou subagent_type),
// chamadas, tokens, tempo e modelo; a lista de agentes declarados sem nenhuma chamada no período vem à parte.

/** Janela pedida: o dia escolhido (1) ou ele e os 6 anteriores (7). */
export const AGENT_USAGE_RANGES = [1, 7] as const;
export type AgentUsageRange = (typeof AGENT_USAGE_RANGES)[number];
/** Um agente é "pesado" (alerta) acima desta fatia dos tokens (quando há mais de um agente). */
export const HEAVY_SHARE = 0.4;

export interface AgentUsageRow {
  /** "lead" ou o subagent_type. */
  key: string;
  /** Nome de exibição (papel do office.json). */
  label: string;
  /** Sessões principais ou subagentes (um por arquivo de transcript) com uso no período. */
  calls: number;
  /** Entrada sem cache + criação de cache. */
  tokensIn: number;
  /** Entrada lida do cache. */
  cacheRead: number;
  tokensOut: number;
  /** tokensIn + cacheRead + tokensOut (o mesmo total do "Tokens" dos destaques). */
  total: number;
  /** Tempo ativo somado (intervalos entre mensagens de até 5 min). */
  ms: number;
  /** Modelo com mais tokens (id como o transcript grava). */
  model?: string;
  /** Fatia dos tokens do período (0-100). */
  share: number;
  /** total / calls. */
  avgPerCall: number;
}

export interface AgentUsageResponse {
  /** Último dia da janela (AAAA-MM-DD, no fuso `tz`). */
  day: string;
  days: AgentUsageRange;
  tz: string;
  rows: AgentUsageRow[];
  /** Agentes declarados (activeAgents) sem nenhuma chamada no período. */
  unused: Array<{ key: string; label: string }>;
  total: number;
  totalMs: number;
  /** Havia arquivos demais e os mais antigos ficaram de fora. */
  truncated: boolean;
  serverTime: number;
}

export type AgentSortKey = 'total' | 'calls' | 'ms' | 'avgPerCall' | 'label';

/** Ordena uma cópia: números do maior para o menor, nome de A a Z; empate pelo nome. */
export function sortAgentRows(rows: readonly AgentUsageRow[], by: AgentSortKey = 'total', desc = by !== 'label'): AgentUsageRow[] {
  const dir = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    const d = by === 'label' ? a.label.localeCompare(b.label) : a[by] - b[by];
    return d * dir || a.label.localeCompare(b.label) || a.key.localeCompare(b.key);
  });
}

export function isHeavy(row: Pick<AgentUsageRow, 'share'>, count: number): boolean {
  return count > 1 && row.share > HEAVY_SHARE * 100;
}

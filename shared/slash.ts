// Comandos de barra da caixa de mensagem (/model, /effort). Código puro (sem Node nem DOM), usado pela página (gợi ý,
// validação rápida), pelo servidor (POST /api/messages) e pelo auxiliar do host (que monta os argumentos do `claude`).
// /model e /effort NÃO vão à sessão como texto: o Habblaud pede ao auxiliar do Mac para reiniciar a sessão em segundo
// plano com --model/--effort. Qualquer outro `/algo` (skills, comandos do projeto, /rename...) segue como texto.
import { tr } from './i18n';

/** Níveis de esforço aceitos pelo `claude --effort`. */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

/** Apelidos de modelo do Claude Code (o mais recente de cada família) aceitos como estão. */
export const MODEL_ALIASES = ['default', 'sonnet', 'opus', 'haiku', 'fable', 'opusplan', 'sonnet[1m]', 'opus[1m]'] as const;

/** Nome completo: `claude-` + letras minúsculas, dígitos, `.` e `-` (nunca começa com `-`, sem espaço nem aspas), com `[1m]` opcional. */
const FULL_MODEL = /^claude-[a-z0-9][a-z0-9.-]{0,62}(\[1m\])?$/;

export function isModel(v: unknown): v is string {
  return typeof v === 'string' && ((MODEL_ALIASES as readonly string[]).includes(v) || FULL_MODEL.test(v));
}

export function isEffort(v: unknown): v is Effort {
  return typeof v === 'string' && (EFFORTS as readonly string[]).includes(v);
}

export type SlashControl = { kind: 'control'; model?: string; effort?: Effort };
export type SlashParse = { kind: 'none' } | SlashControl | { kind: 'invalid'; error: string };

/**
 * Lê o texto da caixa. `none` = não é /model nem /effort (vai como texto, nunca alterado). `invalid` = é um desses
 * comandos mas o argumento não vale (o servidor devolve 400 com o motivo; nada é mandado à sessão).
 */
export function parseSlash(text: string): SlashParse {
  const m = /^\/(model|effort)(?=\s|$)([\s\S]*)$/i.exec(text.trim());
  if (!m) return { kind: 'none' };
  const cmd = m[1].toLowerCase();
  const arg = m[2].trim();
  if (/[\r\n]/.test(arg)) return { kind: 'invalid', error: tr('use só uma linha: /{0} <valor>', [cmd]) };
  if (!arg || /\s/.test(arg)) return { kind: 'invalid', error: cmd === 'model' ? tr('uso: /model <nome> (ex.: sonnet, opus, haiku, claude-sonnet-5-5)') : tr('uso: /effort <{0}>', [EFFORTS.join('|')]) };
  const v = arg.toLowerCase();
  if (cmd === 'model') return isModel(v) ? { kind: 'control', model: v } : { kind: 'invalid', error: tr('modelo desconhecido: {0}', [arg.slice(0, 60)]) };
  return isEffort(v) ? { kind: 'control', effort: v } : { kind: 'invalid', error: tr('esforço inválido: use {0}', [EFFORTS.join(', ')]) };
}

/** Frase do resultado ("Já está em sonnet · effort high"), a partir do que foi pedido. */
export function controlSummary(c: { model?: string; effort?: string }): string {
  const parts: string[] = [];
  if (c.model) parts.push(c.model);
  if (c.effort) parts.push(`effort ${c.effort}`);
  return parts.join(' · ');
}

export interface SlashSuggestion {
  /** Texto que entra na caixa ao escolher (com a barra). */
  insert: string;
  /** Nome sem a barra (filtro). */
  name: string;
  hint: string;
}

/** Sugestões ao digitar "/": o que o Habblaud trata sozinho (model, effort) e os comandos mais usados (vão como texto). */
export function slashSuggestions(): SlashSuggestion[] {
  return [
    { name: 'model', insert: '/model ', hint: tr('Trocar o modelo da sessão (sonnet, opus, haiku…)') },
    { name: 'effort', insert: '/effort ', hint: tr('Trocar o esforço (low, medium, high, xhigh, max)') },
    { name: 'mon', insert: '/mon ', hint: tr('Skill: fazer a tarefa inteira e abrir PR') },
    { name: 'be', insert: '/be ', hint: tr('Skill: tarefa de backend') },
    { name: 'fe', insert: '/fe ', hint: tr('Skill: tarefa de frontend') },
    { name: 'mkt', insert: '/mkt ', hint: tr('Skill: tarefa de marketing') },
    { name: 'shopify', insert: '/shopify ', hint: tr('Skill: tarefa Shopify') },
    { name: 'rename', insert: '/rename ', hint: tr('Renomear a sessão (vai como texto para o Claude Code)') },
  ];
}

/**
 * Sugestões para o que está na caixa: só quando o texto é uma palavra com barra (`/` ou `/mo`), ainda sem espaço.
 * Vazio = não mostrar.
 */
export function suggestFor(text: string): SlashSuggestion[] {
  const m = /^\/([a-z0-9_-]*)$/i.exec(text);
  if (!m) return [];
  const q = m[1].toLowerCase();
  return slashSuggestions().filter((s) => s.name.startsWith(q));
}

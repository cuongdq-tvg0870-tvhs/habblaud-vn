// "💬 Chat" (ui/chat.ts), parte pura e testada em ui/chat-model.test.ts: a lista de conversas (uma por sessão principal)
// e sua ordem, a conversa do terminal agrupada em bolhas (você, resposta final do agente, passos de ferramentas
// recolhidos, subagentes), o que o agente está pedindo (pergunta, permissão, pergunta no texto) e a ligação das
// entregas (anexos) com a resposta do turno.
import { ASK_TOOL } from '../../../shared/answers';
import { tr } from '../../../shared/i18n';
import type { AgentInfo, DeliveryInfo, Provider } from '../../../shared/types';
import { projectName } from './groups';
import { activityFallback } from './model';
import type { ResultEntry, TerminalItem, ToolEntry } from './terminal';
import { splitToolTitle } from './terminal';
import type { TagMap } from './thread-tags-model';

// ---------------------------------------------------------------- lista de conversas

/** wait = precisa de você, work = trabalhando, idle = parado/terminou. */
export type ChatState = 'wait' | 'work' | 'idle';

export interface ChatListItem {
  id: string;
  /** Id da sessão do Claude Code/Codex (a chave dos tags de thread; o `id` muda com o processo). */
  sessionId: string;
  title: string;
  repo?: string;
  /** Projeto (grupo da lista): o repo ou a última pasta do cwd da sala. */
  project: string;
  /** Espera você (grupo e selo). */
  need: boolean;
  provider: Provider;
  /** Última atividade em uma linha (já rolada para o tamanho da lista). */
  line: string;
  at: number;
  state: ChatState;
  /** Mais antiga primeiro entre as que esperam: quando o agente começou a esperar. */
  waitingSince: number;
  /** Mốc hiển thị: o mais recente entre última atividade, mudança de status e gắn thẻ (NÃO usado para ordenar a lista). */
  mark: number;
  /** Quando a sessão começou: chave da ordem FIXA da lista (a lista não pula quando um agente trabalha). */
  started: number;
  /** Nơi mở phiên: 'desktop' (app Claude) hoặc 'cli'. */
  origin?: 'desktop' | 'cli';
}

const LINE_MAX = 90;

/** Corta em `max` caracteres (com …) e junta as quebras de linha. Puro. */
export function oneLine(text: string, max = LINE_MAX): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

export function chatState(a: Pick<AgentInfo, 'status' | 'permission'>): ChatState {
  if (a.permission || a.status === 'waiting') return 'wait';
  if (a.status === 'working' || a.status === 'shell') return 'work';
  return 'idle';
}

/** Conversas = sessões principais abertas (Claude Code e Codex), sem o Đại ca (NPC) nem subagentes. */
export function isChatSession(a: Pick<AgentInfo, 'kind' | 'npc' | 'status' | 'taskList'>): boolean {
  return a.kind === 'main' && !a.npc && a.taskList === undefined && a.status !== 'offline';
}

export function chatItem(a: AgentInfo, titles: Readonly<Record<string, string>> = {}, tags: TagMap = {}): ChatListItem {
  const act = a.activity?.text;
  const tagAt = tags[a.sessionId]?.at ?? 0;
  return {
    id: a.id,
    sessionId: a.sessionId,
    title: titles[a.sessionId] || a.title || a.name,
    repo: a.repo,
    project: projectName(a.repo, a.cwd ?? (a.roomId.startsWith('role:') ? undefined : a.roomId)),
    need: chatState(a) === 'wait',
    provider: a.provider === 'codex' ? 'codex' : 'claude',
    line: oneLine(act ?? activityFallback(a)),
    at: a.lastEventAt,
    state: chatState(a),
    waitingSince: a.statusSince,
    mark: Math.max(a.lastEventAt, a.statusSince, tagAt),
    started: a.startedAt,
    origin: a.origin,
  };
}

/**
 * Ordem FIXA: sessão iniciada mais recentemente primeiro, empate pelo id. Não depende de atividade, status nem tags,
 * então a lista não pula enquanto os agentes trabalham (quem precisa de você aparece no chip "Precisa de você").
 * Não altera a lista recebida.
 */
export function sortChats<T extends Pick<ChatListItem, 'id' | 'started'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.started - a.started || a.id.localeCompare(b.id));
}

/** A conversa a abrir sozinha no computador: a que espera você há mais tempo; sem nenhuma, a de atividade mais recente. */
export function pickAutoOpen<T extends Pick<ChatListItem, 'id' | 'state' | 'waitingSince' | 'mark'>>(items: readonly T[]): T | undefined {
  const wait = items.filter((i) => i.state === 'wait').sort((a, b) => a.waitingSince - b.waitingSince || a.id.localeCompare(b.id));
  if (wait.length) return wait[0];
  return [...items].sort((a, b) => b.mark - a.mark || a.id.localeCompare(b.id))[0];
}

export function chatList(sessions: readonly AgentInfo[], titles: Readonly<Record<string, string>> = {}, tags: TagMap = {}): ChatListItem[] {
  return sortChats(sessions.filter(isChatSession).map((a) => chatItem(a, titles, tags)));
}

/** Quantas conversas esperam por você (selo do botão e da lista). */
export function needCount(items: readonly Pick<ChatListItem, 'state'>[]): number {
  return items.filter((i) => i.state === 'wait').length;
}

// ---------------------------------------------------------------- conversa em bolhas

export interface StepItem {
  key: string;
  tool: string;
  title: string;
  input?: string;
  result?: string;
  error?: boolean;
  done: boolean;
}

export type ChatBlock =
  | { type: 'user'; key: string; at: number; text: string; turn: number }
  | { type: 'assistant'; key: string; at: number; text: string; turn: number }
  | { type: 'steps'; key: string; at: number; items: StepItem[]; running: boolean; turn: number }
  | { type: 'subagent'; key: string; at: number; title: string; state: 'running' | 'done' | 'error'; turn: number }
  | { type: 'system'; key: string; at: number; text: string; level: 'info' | 'warn' | 'error'; turn: number };

const SUB_TOOLS = new Set(['Agent', 'Task']);

function stepOf(t: ToolEntry, r?: ResultEntry): StepItem {
  return { key: t.id, tool: t.tool, title: t.title, input: t.input, result: r?.text, error: r?.error, done: !!r };
}

/** Primeira linha útil de um texto (para a nota de um passo). */
function firstLine(text: string): string {
  return oneLine(text.split('\n').find((l) => l.trim()) ?? '', 120);
}

type Raw =
  | { k: 'user'; key: string; at: number; text: string; turn: number }
  | { k: 'assistant'; key: string; at: number; text: string; turn: number }
  | { k: 'step'; key: string; at: number; item: StepItem; turn: number }
  | { k: 'sub'; key: string; at: number; title: string; state: 'running' | 'done' | 'error'; turn: number }
  | { k: 'system'; key: string; at: number; text: string; level: 'info' | 'warn' | 'error'; turn: number };

/**
 * Converte a conversa do terminal (TerminalLog) em bolhas: o que você escreveu, a resposta do agente que fecha o turno
 * (texto antes de uma ferramenta do mesmo turno vira nota dentro dos passos), os passos de ferramentas seguidos num só
 * bloco recolhido e cada subagente numa linha. Raciocínio e resultados órfãos ficam de fora. Puro.
 */
export function buildChatBlocks(items: Iterable<TerminalItem>): ChatBlock[] {
  const raw: Raw[] = [];
  let turn = 0;
  for (const it of items) {
    if (it.type === 'orphan') continue;
    if (it.type === 'tool') {
      const t = it.tool;
      if (SUB_TOOLS.has(t.tool)) {
        const { args } = splitToolTitle(t.title);
        raw.push({ k: 'sub', key: t.id, at: t.at, title: (args || t.tool).replace(/^\((.*)\)$/s, '$1'), state: !it.result ? 'running' : it.result.error ? 'error' : 'done', turn });
      } else raw.push({ k: 'step', key: t.id, at: t.at, item: stepOf(t, it.result), turn });
      continue;
    }
    const e = it.entry;
    if (e.kind === 'user') {
      turn++;
      raw.push({ k: 'user', key: it.key, at: e.at, text: e.text, turn });
    } else if (e.kind === 'assistant') {
      if (e.text.trim()) raw.push({ k: 'assistant', key: it.key, at: e.at, text: e.text, turn });
    } else if (e.kind === 'system') {
      raw.push({ k: 'system', key: it.key, at: e.at, text: e.detail ? `${e.text}: ${e.detail}` : e.text, level: e.level ?? 'info', turn });
    }
  }
  // Última ferramenta (passo ou subagente) de cada turno: o texto do agente antes dela é narração, não a resposta.
  const lastTool = new Map<number, number>();
  raw.forEach((r, i) => {
    if (r.k === 'step' || r.k === 'sub') lastTool.set(r.turn, i);
  });
  const out: ChatBlock[] = [];
  raw.forEach((r, i) => {
    const asNote = r.k === 'assistant' && i < (lastTool.get(r.turn) ?? -1);
    if (r.k === 'step' || asNote) {
      const item: StepItem =
        r.k === 'step' ? r.item : { key: r.key, tool: 'note', title: firstLine((r as Extract<Raw, { k: 'assistant' }>).text), input: (r as Extract<Raw, { k: 'assistant' }>).text, done: true };
      const last = out[out.length - 1];
      if (last?.type === 'steps' && last.turn === r.turn) {
        last.items.push(item);
        last.running = last.items.some((x) => !x.done);
      } else out.push({ type: 'steps', key: r.key, at: r.at, items: [item], running: !item.done, turn: r.turn });
      return;
    }
    if (r.k === 'user') out.push({ type: 'user', key: r.key, at: r.at, text: r.text, turn: r.turn });
    else if (r.k === 'assistant') out.push({ type: 'assistant', key: r.key, at: r.at, text: r.text, turn: r.turn });
    else if (r.k === 'sub') out.push({ type: 'subagent', key: r.key, at: r.at, title: r.title, state: r.state, turn: r.turn });
    else out.push({ type: 'system', key: r.key, at: r.at, text: r.text, level: r.level, turn: r.turn });
  });
  return out;
}

/** Passos de ferramenta de um bloco (as notas do agente não contam). */
export function toolItems(items: readonly StepItem[]): StepItem[] {
  return items.filter((i) => i.tool !== 'note');
}

/** "⚙ 12 passos (Bash, Edit…)": os três nomes mais usados e reticências se houver mais. */
export function stepsLabel(items: readonly StepItem[]): string {
  const tools = toolItems(items);
  const count = new Map<string, number>();
  for (const i of tools) count.set(i.tool, (count.get(i.tool) ?? 0) + 1);
  const names = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '');
  if (!tools.length) return tr('⚙ Notas do agente');
  return tools.length === 1 ? tr('⚙ 1 passo ({0})', [shown]) : tr('⚙ {0} passos ({1})', [tools.length, shown]);
}

// ---------------------------------------------------------------- o que o agente pede

export type PendingKind = 'ask' | 'perm' | 'reply' | 'text' | null;

/** O texto termina numa pergunta ("…?", mesmo com **negrito**, `código`, aspas ou parênteses no fim). Puro. */
export function endsWithQuestion(text: string): boolean {
  const t = text
    .trimEnd()
    .replace(/[\s*_`"'”’)\]]+$/u, '')
    .trimEnd();
  return t.endsWith('?') || t.endsWith('？');
}

/**
 * AskUserQuestion (ask), pedido de permissão (perm) ou a última resposta do agente terminando numa pergunta com a
 * sessão parada (text: responda pela caixa de mensagem). null = nada pendente.
 */
export function pendingKind(agent: Pick<AgentInfo, 'status' | 'permission' | 'waitingFor'> | undefined, blocks: readonly ChatBlock[]): PendingKind {
  if (!agent) return null;
  const p = agent.permission;
  if (p) return p.provider !== 'codex' && p.tool === ASK_TOOL && !!p.questions?.length ? 'ask' : 'perm';
  // Esperando você sem pedido respondível pelo escritório (app desktop parou numa pergunta, CLI no terminal): 'reply'.
  if (agent.status === 'waiting' && agent.waitingFor) return 'reply';
  if (agent.status === 'working' || agent.status === 'shell' || agent.status === 'offline' || agent.status === 'done') return null;
  const last = blocks[blocks.length - 1];
  return last?.type === 'assistant' && endsWithQuestion(last.text) ? 'text' : null;
}

// ---------------------------------------------------------------- entregas

/**
 * Liga cada entrega (de GET /api/deliveries, só as desta sessão) à resposta final do turno dela: o turno cujo pedido
 * começou junto com a entrega (±5 s) ou, sem achar, o último pedido anterior ao fim da entrega. Devolve chave da bolha
 * -> entregas com anexo. Puro.
 */
export function matchDeliveries(blocks: readonly ChatBlock[], deliveries: readonly DeliveryInfo[]): Map<string, DeliveryInfo[]> {
  const out = new Map<string, DeliveryInfo[]>();
  const users = blocks.filter((b): b is Extract<ChatBlock, { type: 'user' }> => b.type === 'user');
  for (const d of deliveries) {
    if (!d.attachments.length) continue;
    const exact = users.find((u) => Math.abs(u.at - d.startedAt) <= 5_000);
    const user = exact ?? [...users].reverse().find((u) => u.at <= d.finishedAt);
    if (!user) continue;
    const answer = [...blocks].reverse().find((b) => b.type === 'assistant' && b.turn === user.turn);
    if (!answer) continue;
    const list = out.get(answer.key) ?? [];
    if (!list.some((x) => x.id === d.id)) list.push(d);
    out.set(answer.key, list);
  }
  return out;
}

/** Só as conversas que esperam você (chip "Cần bạn"). Puro. */
export function onlyNeed<T extends Pick<ChatListItem, 'state'>>(items: readonly T[], on: boolean): T[] {
  return on ? items.filter((i) => i.state === 'wait') : [...items];
}

/** Para onde o botão "N cần bạn" leva: uma só conversa -> abre ela; várias -> o Chat filtrado; nenhuma -> nada. */
export function needTarget(items: readonly Pick<ChatListItem, 'id' | 'state'>[]): { id?: string; needOnly: boolean } | null {
  const need = items.filter((i) => i.state === 'wait');
  if (!need.length) return null;
  return need.length === 1 ? { id: need[0].id, needOnly: false } : { needOnly: true };
}

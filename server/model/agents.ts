// Tầng gộp (aggregate) của chế độ per-agent (office.json "agentMode": "per-agent"): đọc transcript/phiên/subagent như
// cũ (mô hình phiên trong office.ts không đổi), rồi sinh danh sách NHÂN VẬT cố định (mỗi loại agent một nhân vật) với
// các task (phiên chính / lần gọi subagent) của nó. Hàm thuần (không DOM, không I/O) để test.
import type { AgentInfo, AgentStats, AgentTaskInfo, AgentTaskStatus } from '../../shared/types';
import { hash32 } from '../../shared/hash';
import { tr } from '../../shared/i18n';
import type { PersonName } from '../../shared/names';
import { inWorkHours, LAYOFF_ROOM, restZoneOf, RESORT_ROOM, type OfficeLayout, type RestZone } from './office-config';

/** Task hiển thị tối đa cho mỗi nhân vật (phần cũ hơn thành "+N"). */
export const TASKS_PER_AGENT = 20;
export const AGENT_ID_PREFIX = 'agent:';

export const characterId = (key: string): string => `${AGENT_ID_PREFIX}${key}`;

/** Một phiên thật dưới dạng đầu vào của tầng gộp. */
export interface SessionView {
  info: AgentInfo;
  /** Phiên đã kết thúc và nằm trong lịch sử (retired): task "done". */
  retired: boolean;
  /** Subagent: id phiên chính đã gọi nó (kể cả khi parentId đã bị xoá lúc retire). */
  callerId?: string;
  callerTitle?: string;
}

export interface AggregateInput {
  now: number;
  layout: OfficeLayout;
  sessions: readonly SessionView[];
  /** Lần dùng cuối của từng loại agent (kể cả khi không còn task nào trong bộ nhớ): lịch sử nạp lúc boot. */
  lastUse: ReadonlyMap<string, number>;
  /** Tên anime cố định theo khoá "agent:<key>" (nameStyle "anime"). */
  assignName?: (storeKey: string, used: ReadonlySet<string>, pool: readonly string[]) => PersonName;
  /** Đầu ngày (epoch ms, giờ địa phương) để đếm "hôm nay". */
  dayStart: number;
}

export interface AggregateResult {
  characters: AgentInfo[];
  /** Phiên của các task đang hiển thị (đã gộp: client tra theo id). */
  sessions: AgentInfo[];
  /** Số nhân vật vượt giới hạn mỗi khu (resort/layoff), "+N" trên biển phòng. */
  more: Record<RestZone, number>;
}

/** Trạng thái task từ trạng thái phiên. */
export function taskStatusOf(info: Pick<AgentInfo, 'status'>, retired: boolean): AgentTaskStatus {
  if (retired || info.status === 'offline' || info.status === 'done') return 'done';
  if (info.status === 'waiting') return 'waiting';
  if (info.status === 'idle') return 'idle';
  return 'working';
}

const isRunning = (s: AgentTaskStatus): boolean => s === 'working' || s === 'waiting';

/** Đầu ngày địa phương của `now`. */
export function dayStartOf(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Vùng nghỉ của nhân vật: chạy task thì không; không có task đang chạy quá ngưỡng thì resort; lâu không dùng thì layoff. */
export function characterZone(layout: OfficeLayout, running: number, lastActiveAt: number, now: number, key?: string): RestZone | null {
  const lc = layout.lifecycle;
  if (!lc) return null;
  // agente que não existe mais (fora de activeAgents) e sem tarefa rodando: layoff direto
  if (key && running === 0 && layout.isRetiredAgent(key)) return lc.layoff === false ? 'resort' : 'layoff';
  const z = restZoneOf(lc, { kind: 'main', retired: false, idle: running === 0, lastActiveAt }, now);
  // ngoài giờ làm (tối, thứ 7, CN) mà không có task: đi nghỉ dưỡng
  if (!z && running === 0 && !inWorkHours(layout.workHours, now)) return 'resort';
  return z;
}

/**
 * Tên hiển thị của từng khoá khi nameStyle "agent": rótulo của vai trò; trùng nhãn (planner / planner-shopify / Plan đều là
 * "Planner") thì loại có tên giống nhãn (không phân biệt hoa thường) giữ nhãn trơn, các loại khác thêm "(loại)".
 */
export function agentNames(layout: OfficeLayout, keys: readonly string[]): Map<string, string> {
  const byLabel = new Map<string, string[]>();
  for (const k of keys) {
    const label = layout.agentLabel(k);
    const list = byLabel.get(label);
    if (list) list.push(k);
    else byLabel.set(label, [k]);
  }
  const out = new Map<string, string>();
  for (const [label, list] of byLabel) {
    const sorted = list.slice().sort((a, b) => Number(b.toLowerCase() === label.toLowerCase()) - Number(a.toLowerCase() === label.toLowerCase()) || a.length - b.length || a.localeCompare(b));
    sorted.forEach((k, i) => out.set(k, i === 0 ? label : `${label} (${k})`));
  }
  return out;
}

function sumStats(list: readonly AgentInfo[]): AgentStats {
  const s: AgentStats = { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
  for (const a of list) {
    s.toolCalls += a.stats.toolCalls;
    s.tokensIn += a.stats.tokensIn;
    s.tokensOut += a.stats.tokensOut;
    s.subagents += a.stats.subagents;
  }
  return s;
}

/** Gộp các phiên thành nhân vật. */
export function aggregateAgents(input: AggregateInput): AggregateResult {
  const { layout, now } = input;
  const groups = new Map<string, SessionView[]>();
  for (const s of input.sessions) {
    const key = layout.agentKeyOf(s.info.kind, s.info.role, s.info.provider);
    const g = groups.get(key);
    if (g) g.push(s);
    else groups.set(key, [s]);
  }
  for (const k of input.lastUse.keys()) if (!groups.has(k)) groups.set(k, []);
  // agentes declarados em activeAgents (nomes exatos, sem curinga) aparecem mesmo sem nunca terem sido chamados
  for (const k of layout.declaredAgents) if (!groups.has(k)) groups.set(k, []);
  const keys = [...groups.keys()].sort();
  const anime = layout.nameStyle === 'anime';
  const labels = anime ? new Map<string, string>() : agentNames(layout, keys);
  const usedNames = new Set<string>();
  const characters: AgentInfo[] = [];
  const sessions: AgentInfo[] = [];
  const hasLead = groups.has('lead');
  // conta padrão (a mais comum entre as sessões) para personagens sem tarefa com conta
  const accCount = new Map<string, number>();
  for (const l of groups.values()) for (const x of l) if (x.info.account) accCount.set(x.info.account, (accCount.get(x.info.account) ?? 0) + 1);
  const defaultAccount = [...accCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  for (const key of keys) {
    const list = groups.get(key)!;
    const room = layout.agentRoom(key);
    const tasks = list.map((s) => ({ s, st: taskStatusOf(s.info, s.retired) }));
    // mới nhất lên đầu; đang chạy trước
    tasks.sort((a, b) => Number(isRunning(b.st)) - Number(isRunning(a.st)) || b.s.info.lastEventAt - a.s.info.lastEventAt || a.s.info.id.localeCompare(b.s.info.id));
    const running = tasks.filter((t) => isRunning(t.st));
    const waiting = running.filter((t) => t.st === 'waiting').sort((a, b) => a.s.info.statusSince - b.s.info.statusSince);
    const lastActive = Math.max(input.lastUse.get(key) ?? 0, ...tasks.map((t) => t.s.info.lastEventAt));
    const today = tasks.filter((t) => t.s.info.lastEventAt >= input.dayStart || isRunning(t.st)).length;
    const shown = tasks.slice(0, TASKS_PER_AGENT);
    for (const t of shown) sessions.push(t.s.info);
    // task đại diện: đang chạy gần nhất; không có thì task gần nhất có hoạt động
    const byActivity = (a: (typeof tasks)[number], b: (typeof tasks)[number]) => (b.s.info.activity?.at ?? b.s.info.lastEventAt) - (a.s.info.activity?.at ?? a.s.info.lastEventAt);
    const rep = (running.length ? running.slice().sort(byActivity) : tasks.slice().sort(byActivity))[0]?.s.info;
    const status = waiting.length ? 'waiting' : running.length ? 'working' : 'idle';
    // nunca usado (declarado, sem histórico): sem trabalho há mais tempo que qualquer limite, vai direto ao resort
    // (volta para a sala do papel assim que receber uma tarefa)
    const zone = lastActive === 0 && !layout.isRetiredAgent(key) ? (running.length === 0 && layout.lifecycle ? 'resort' : null) : characterZone(layout, running.length, lastActive, now, key);
    const storeKey = characterId(key);
    let name: string;
    let look: 'f' | 'm';
    if (anime && input.assignName) {
      const p = input.assignName(storeKey, usedNames, layout.namePool(room) ?? []);
      name = p.name;
      look = p.look;
    } else {
      name = labels.get(key) ?? layout.agentLabel(key);
      look = hash32(storeKey) % 2 ? 'f' : 'm';
    }
    usedNames.add(name);
    const first = tasks.reduce((m, t) => Math.min(m, t.s.info.startedAt), Infinity);
    const info: AgentInfo = {
      id: storeKey,
      kind: 'main',
      roomId: zone ? (zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM) : room,
      workRoom: room,
      name,
      look,
      role: key === 'lead' ? tr('Agente principal') : key,
      roleLabel: layout.agentLabel(key),
      sessionId: storeKey,
      account: rep?.account || tasks.find((t) => t.s.info.account)?.s.info.account || defaultAccount,
      status,
      recent: rep ? rep.recent.slice() : [],
      tasks: [],
      startedAt: Number.isFinite(first) ? first : lastActive,
      lastEventAt: lastActive,
      statusSince: running.length ? (waiting[0] ?? running[0]).s.info.statusSince : lastActive,
      stats: sumStats(running.map((t) => t.s.info)),
      seed: hash32(storeKey),
      agentType: key,
      taskList: shown.map((t) => toTask(t.s, t.st)),
      taskRunning: running.length,
      taskToday: today,
    };
    if (tasks.length > shown.length) info.taskMore = tasks.length - shown.length;
    if (!anime) info.nameIsRole = true;
    const rule = layout.ruleOf(key === 'lead' || key === 'codex-lead' ? 'lead' : key);
    if (rule) info.roleRule = rule;
    if (key === 'codex-lead') info.provider = 'codex';
    if (key !== 'lead' && key !== 'codex-lead' && hasLead) info.deliverTo = characterId('lead');
    if (rep) {
      if (rep.activity) info.activity = rep.activity;
      if (rep.model) info.model = rep.model;
      if (rep.effort) info.effort = rep.effort;
      if (rep.repo) info.repo = rep.repo;
      if (rep.zone) info.zone = rep.zone;
      if (rep.title) info.title = rep.title;
    }
    if (waiting[0]?.s.info.waitingFor) info.waitingFor = waiting[0].s.info.waitingFor;
    if (zone) info.rest = { zone, since: lastActive || now };
    characters.push(info);
  }
  // limite de cada khu (os mais recentes ficam visíveis; o resto vira "+N")
  const more: Record<RestZone, number> = { resort: 0, layoff: 0 };
  const lc = layout.lifecycle;
  if (lc) {
    for (const zone of ['resort', 'layoff'] as const) {
      const max = zone === 'layoff' ? lc.layoffMax : lc.resortMax;
      const list = characters.filter((c) => c.rest?.zone === zone).sort((a, b) => b.rest!.since - a.rest!.since);
      list.slice(max).forEach((c) => (c.rest!.hidden = true));
      more[zone] = Math.max(0, list.length - max);
    }
  }
  return { characters, sessions, more };
}

function toTask(s: SessionView, st: AgentTaskStatus): AgentTaskInfo {
  const i = s.info;
  const t: AgentTaskInfo = {
    id: i.id,
    kind: i.kind,
    title: i.title?.trim() || i.activity?.text || '',
    status: st,
    startedAt: i.startedAt,
    lastEventAt: i.lastEventAt,
  };
  if (i.repo) t.repo = i.repo;
  if (i.model) t.model = i.model;
  if (i.effort) t.effort = i.effort;
  if (st === 'waiting' && i.waitingFor) t.waitingFor = i.waitingFor;
  if (s.callerId) t.callerId = s.callerId;
  if (s.callerTitle) t.callerTitle = s.callerTitle;
  return t;
}

// Configuração do escritório (office.json): nome, salas por papel (Lead, PM, Dev, QA, Research...), o "Đại ca"
// (o dono, que passa as tarefas), pastas-mãe com vários repositórios (que viram etiquetas), zonas, papéis e nomes.
// Sem o arquivo, o Habblaud se comporta como sempre (sala = cwd). Os caminhos dos transcripts vistos no Docker são os do
// host (ex.: /Users/...), por isso tudo aqui compara texto, sem tocar no disco.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { errMsg, log } from '../log';
import { ROLE_NAME_POOLS } from '../../shared/anime-names';
import { tr } from '../../shared/i18n';
import { ROOM_STYLES, type RoomStyle } from '../../shared/types';
import { normalizeCwd } from './rooms';

export interface OfficeZone {
  name: string;
  match: string[];
}

export interface OfficeRoomDef {
  id: string;
  name: string;
  /** Globs do subagent_type que vão para esta sala. */
  match: string[];
  /** Kiểu nội thất ghi đè (mặc định theo id). */
  style?: RoomStyle;
}

export interface BossConfig {
  name: string;
  title: string;
}

/** Vida depois do trabalho (office.json "lifecycle"): resort (descanso) e layoff; ausente = comportamento antigo. */
export interface LifecycleConfig {
  resortAfterIdleHours: number;
  layoffAfterDays: number;
  /** Máximo de personagens visíveis no mundo em cada zona (o resto vira "+N"). */
  resortMax: number;
  layoffMax: number;
  /** Phòng role:layoff có trong rooms; false = không có Layoff, ai quá hạn ở lại Resort (giới hạn resortMax). */
  layoff?: boolean;
  /** Depois de quantas horas no resort um subagente entregue some (nunca vai para o layoff). */
  subagentResortHours: number;
}

export const LIFECYCLE_DEFAULTS: LifecycleConfig = { resortAfterIdleHours: 6, layoffAfterDays: 15, resortMax: 12, layoffMax: 12, subagentResortHours: 24 };
/** Teto de sessões antigas carregadas dos transcripts no boot. */
export const LIFECYCLE_HISTORY_MAX = 400;
export const RESORT_ROOM_ID = 'resort';
export const LAYOFF_ROOM_ID = 'layoff';
export const RESORT_ROOM = 'role:resort';
export const LAYOFF_ROOM = 'role:layoff';
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Núcleo do prédio (office.json "core"): sem banheiro e/ou lounge servindo de resort. Ausente = comportamento original. */
export interface CoreConfig {
  restroom: boolean;
  loungeAsResort: boolean;
  /** Só a copa no núcleo (sem recepção/banheiro/jardim/lounge). */
  minimal?: boolean;
  /** Thành phố nhỏ quanh khu văn phòng (só cenário no cliente). */
  city?: boolean;
}

export interface OfficeConfig {
  officeName?: string;
  /** null = núcleo original (banheiro e lounge comuns). */
  core: CoreConfig | null;
  /** Salas fixas por papel, na ordem dos slots; vazio = salas por pasta (cwd), como sempre. */
  rooms: OfficeRoomDef[];
  /** Sala dos agentes principais (padrão: a primeira, ou "lead"). */
  roomForMain?: string;
  /** Sala dos subagentes que nenhuma regra pega (padrão: a dos principais). */
  defaultRoom?: string;
  /** Dono do escritório, como personagem fixo na sala "boss"; null desliga. */
  boss: BossConfig | null;
  /** Pastas que contêm vários repositórios: o repositório em que a sessão trabalha vira etiqueta. */
  parentDirs: string[];
  zones: OfficeZone[];
  /** Papel exibido por subagent_type (glob). */
  roles: Array<[string, string]>;
  /** Papel do agente principal (padrão "Lead"). */
  leadLabel: string;
  /** Resort/layoff; null = desligado. */
  lifecycle: LifecycleConfig | null;
  /** Mô tả ngắn theo vai trò (glob của subagent_type; "lead" = phiên chính). */
  roleRules: Array<[string, string]>;
  /** Nomes de personagem por id de sala (substituem os padrões em shared/names.ts). */
  namePools: Record<string, string[]>;
  /** "per-agent": cada agente (definição) é um personagem fixo e as sessões são tarefas dele; ausente = uma sessão, um personagem. */
  agentMode?: 'per-agent';
  /** Nome do personagem no modo per-agent: "agent" (o próprio agente, padrão) ou "anime" (pool de nomes). */
  nameStyle: 'agent' | 'anime';
  /** Agentes que ainda existem (globs de subagent_type; "lead"/"codex-lead" sempre contam); vazio = todos. Os outros vão direto para o layoff. */
  activeAgents: string[];
  /** Giờ làm việc: ngoài giờ (tối, cuối tuần) agent không có task thì đi nghỉ dưỡng. null = không áp dụng. */
  workHours: { tz: string; start: number; end: number; days: number[] } | null;
}

export const DEFAULT_LEAD_LABEL = 'Lead';
export const BOSS_ROOM_ID = 'boss';
const NAME_MAX = 60;

/** Id da sala de papel no snapshot (o `path` dela é o mesmo id: não é uma pasta). */
export const roleRoomId = (id: string): string => `role:${id}`;
export const BOSS_ROOM = roleRoomId(BOSS_ROOM_ID);

/** Onde fica o office.json: HABBLAUD_OFFICE_CONFIG, ou <dataDir>/office.json (/data/office.json no Docker). */
export function officeConfigPath(env: NodeJS.ProcessEnv, dataDir: string): string {
  const v = env.HABBLAUD_OFFICE_CONFIG?.trim();
  return v || join(dataDir, 'office.json');
}

/** Glob simples ("*" e "?"), sem diferenciar maiúsculas. */
export function globMatch(pattern: string, text: string): boolean {
  const re = pattern
    .split('*')
    .map((part) => part.split('?').map((s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('.'))
    .join('.*');
  return new RegExp(`^${re}$`, 'i').test(text);
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);
const clip = (s: string, max = NAME_MAX) => s.replace(/\s+/g, ' ').trim().slice(0, max);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const RULE_MAX = 240;

function pairs(v: unknown, max = NAME_MAX): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, val] of Object.entries(rec(v))) if (typeof val === 'string' && clip(val, max)) out.push([k, clip(val, max)]);
  return out;
}

const num = (v: unknown, def: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;

function parseWorkHours(v: unknown): OfficeConfig['workHours'] {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const tz = typeof o.tz === 'string' && o.tz.length < 64 ? o.tz : 'Asia/Ho_Chi_Minh';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { return null; }
  const h = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 24 ? x : d);
  const days = Array.isArray(o.days) ? o.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [1, 2, 3, 4, 5];
  return { tz, start: h(o.start, 8), end: h(o.end, 18), days };
}

/** Agora está dentro do horário de trabalho? (sem configuração = sempre) */
export function inWorkHours(wh: OfficeConfig['workHours'], now: number): boolean {
  if (!wh) return true;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: wh.tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const hour = Number(get('hour')) + Number(get('minute')) / 60;
  return wh.days.includes(day) && hour >= wh.start && hour < wh.end;
}

function parseLifecycle(v: unknown, rooms: OfficeRoomDef[]): LifecycleConfig | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  // Precisa das duas salas fixas no layout (role:resort e role:layoff).
  if (!rooms.some((r) => r.id === RESORT_ROOM_ID)) return null;
  const hasLayoff = rooms.some((r) => r.id === LAYOFF_ROOM_ID);
  const o = rec(v);
  const d = LIFECYCLE_DEFAULTS;
  return {
    resortAfterIdleHours: num(o.resortAfterIdleHours, d.resortAfterIdleHours, 0.01, 24 * 365),
    layoffAfterDays: num(o.layoffAfterDays, d.layoffAfterDays, 0.01, 3650),
    resortMax: Math.floor(num(o.resortMax, d.resortMax, 0, 200)),
    layoffMax: Math.floor(num(o.layoffMax, d.layoffMax, 0, 200)),
    subagentResortHours: num(o.subagentResortHours, d.subagentResortHours, 0.01, 24 * 365),
    ...(hasLayoff ? {} : { layoff: false }),
  };
}

const isRoomStyle = (v: unknown): v is RoomStyle => typeof v === 'string' && (ROOM_STYLES as readonly string[]).includes(v);

function parseCore(v: unknown): CoreConfig | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = rec(v);
  const core: CoreConfig = { restroom: o.restroom !== false, loungeAsResort: o.loungeAsResort === true, ...(o.minimal === true ? { minimal: true } : {}), ...(o.city === true ? { city: true } : {}) };
  return core.restroom && !core.loungeAsResort && !core.minimal && !core.city ? null : core;
}

export type RestZone = 'resort' | 'layoff';

/**
 * Zona de descanso de um agente (função pura). Principal que já encerrou (`retired`): resort, ou layoff passados
 * `layoffAfterDays` da última atividade. Principal aberto: só quando ocioso há `resortAfterIdleHours` (ou mais).
 * Subagente entregue: sempre resort (nunca layoff). null = fica na sala do papel.
 */
export function restZoneOf(
  cfg: LifecycleConfig,
  a: { kind: 'main' | 'sub'; retired: boolean; idle: boolean; lastActiveAt: number },
  now: number,
): RestZone | null {
  if (a.kind === 'sub') return a.retired ? 'resort' : null;
  const quiet = now - a.lastActiveAt;
  if (quiet >= cfg.layoffAfterDays * DAY_MS && (a.retired || a.idle)) return cfg.layoff === false ? 'resort' : 'layoff';
  if (a.retired) return 'resort';
  return a.idle && quiet >= cfg.resortAfterIdleHours * HOUR_MS ? 'resort' : null;
}

/** Valida o JSON lido; campos fora do formato são ignorados. */
export function parseOfficeConfig(raw: unknown): OfficeConfig {
  const j = rec(raw);
  const zones: OfficeZone[] = [];
  if (Array.isArray(j.zones)) {
    for (const z of j.zones) {
      const o = rec(z);
      const name = typeof o.name === 'string' ? clip(o.name) : '';
      const match = strList(o.match);
      if (name && match.length) zones.push({ name, match });
    }
  }
  const rooms: OfficeRoomDef[] = [];
  if (Array.isArray(j.rooms)) {
    for (const r of j.rooms) {
      const o = rec(r);
      const id = typeof o.id === 'string' ? o.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
      const name = typeof o.name === 'string' ? clip(o.name) : '';
      if (id && id !== BOSS_ROOM_ID && name && !rooms.some((x) => x.id === id)) rooms.push({ id, name, match: strList(o.match), ...(isRoomStyle(o.style) ? { style: o.style } : {}) });
    }
  }
  const idOf = (v: unknown) => (typeof v === 'string' && rooms.some((r) => r.id === v) ? v : undefined);
  const roomForMain = idOf(j.roomForMain) ?? rooms[0]?.id;
  const defaultRoom = idOf(j.defaultRoom) ?? roomForMain;
  // O dono só existe com salas por papel; "boss": null desliga, ausente = padrão.
  let boss: BossConfig | null = null;
  if (rooms.length && j.boss !== null) {
    const b = rec(j.boss);
    const name = typeof b.name === 'string' && clip(b.name) ? clip(b.name) : 'Đại ca';
    boss = { name, title: typeof b.title === 'string' && clip(b.title) ? clip(b.title) : name };
  }
  const namePools: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(rec(j.namePools))) {
    const list = strList(v).map(clip);
    if (list.length) namePools[k] = list;
  }
  const lead = typeof j.leadLabel === 'string' ? clip(j.leadLabel) : '';
  return {
    ...(typeof j.officeName === 'string' && clip(j.officeName) ? { officeName: clip(j.officeName) } : {}),
    core: parseCore(j.core),
    rooms,
    ...(roomForMain ? { roomForMain } : {}),
    ...(defaultRoom ? { defaultRoom } : {}),
    boss,
    parentDirs: strList(j.parentDirs).map(normalizeCwd),
    zones,
    roles: pairs(j.roles),
    leadLabel: lead || DEFAULT_LEAD_LABEL,
    lifecycle: parseLifecycle(j.lifecycle, rooms),
    namePools,
    roleRules: pairs(j.roleRules, RULE_MAX),
    ...(j.agentMode === 'per-agent' ? { agentMode: 'per-agent' as const } : {}),
    nameStyle: j.nameStyle === 'anime' ? 'anime' : 'agent',
    workHours: parseWorkHours(j.workHours),
    activeAgents: Array.isArray(j.activeAgents) ? j.activeAgents.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80).slice(0, 100) : [],
  };
}

/** Lê o arquivo; ausente = null (comportamento antigo); ilegível = null com aviso. */
export function loadOfficeConfig(file: string): OfficeConfig | null {
  try {
    return parseOfficeConfig(JSON.parse(readFileSync(file, 'utf8')));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(tr('office.json ilegível ({0}); escritório sem configuração.', [errMsg(err)]));
    return null;
  }
}

/** "<repo>-wt-algo" é um worktree de "<repo>". */
function stripWorktreeSuffix(name: string): string {
  const m = /^(.+?)-wt-.+$/.exec(name);
  return m ? m[1] : name;
}

export class OfficeLayout {
  readonly officeName?: string;
  readonly leadLabel: string;
  readonly boss: BossConfig | null;
  /** Nomes das zonas na ordem da configuração (a cor da etiqueta vem da posição). */
  readonly zoneNames: string[];
  readonly lifecycle: LifecycleConfig | null;
  readonly core: CoreConfig | null;

  constructor(private readonly cfg: OfficeConfig) {
    this.officeName = cfg.officeName;
    this.leadLabel = cfg.leadLabel;
    this.boss = cfg.boss;
    this.zoneNames = cfg.zones.map((z) => z.name);
    this.lifecycle = cfg.lifecycle;
    // lounge como resort só faz sentido com a sala role:resort configurada (lifecycle ativo)
    this.core = cfg.core ? { ...cfg.core, loungeAsResort: cfg.core.loungeAsResort && !!cfg.lifecycle } : null;
  }

  // ---------------------------------------------------------------- salas por papel

  /** Kiểu nội thất của một phòng cố định (config ghi đè, nếu không thì theo id: boss, lead, pm...). */
  styleOf(roomId: string): RoomStyle | undefined {
    if (roomId === BOSS_ROOM) return 'boss';
    const id = roomId.startsWith('role:') ? roomId.slice(5) : roomId;
    const def = this.cfg.rooms.find((r) => r.id === id);
    if (def?.style) return def.style;
    return isRoomStyle(id) ? id : undefined;
  }

  /** Modo per-agent (office.json "agentMode"): só vale com salas por papel. */
  get perAgent(): boolean {
    return this.cfg.agentMode === 'per-agent' && this.cfg.rooms.length > 0;
  }

  get workHours(): OfficeConfig['workHours'] {
    return this.cfg.workHours;
  }

  /** Agentes declarados com nome exato em activeAgents (sem curinga). */
  get declaredAgents(): string[] {
    return this.cfg.activeAgents.filter((g) => !/[*?]/.test(g));
  }

  /** O agente `key` não existe mais (fora de "activeAgents")? */
  isRetiredAgent(key: string): boolean {
    const list = this.cfg.activeAgents;
    if (!list.length || key === 'lead' || key === 'codex-lead') return false;
    return !list.some((g) => globMatch(g, key));
  }

  get nameStyle(): 'agent' | 'anime' {
    return this.cfg.nameStyle;
  }

  /** Chave do personagem (per-agent) de uma sessão: "lead"/"codex-lead" para principais, o subagent_type para subagentes. */
  agentKeyOf(kind: 'main' | 'sub', role: string, provider?: string): string {
    if (kind === 'main') return provider === 'codex' ? 'codex-lead' : 'lead';
    return role.trim() || 'subagent';
  }

  /** Nome base de um personagem per-agent no estilo "agent" (rótulo do papel; sem resolver colisões). */
  agentLabel(key: string): string {
    if (key === 'lead') return this.leadLabel;
    if (key === 'codex-lead') return `Codex ${this.leadLabel}`;
    return this.roleOf(key);
  }

  /** Sala do personagem per-agent. */
  agentRoom(key: string): string {
    return key === 'lead' || key === 'codex-lead' ? this.mainRoom() : this.subRoom(key);
  }

  /** Há salas por papel (senão, salas por pasta como sempre). */
  get hasRoles(): boolean {
    return this.cfg.rooms.length > 0;
  }

  /** Salas fixas na ordem dos slots: a do dono primeiro, se houver. */
  fixedRooms(): Array<{ id: string; name: string; poolKey: string }> {
    const rooms = this.cfg.rooms.map((r) => ({ id: roleRoomId(r.id), name: r.name, poolKey: r.id }));
    return this.cfg.boss ? [{ id: BOSS_ROOM, name: tr('Sala do Đại ca'), poolKey: BOSS_ROOM_ID }, ...rooms] : rooms;
  }

  /** Sala (id no snapshot) dos agentes principais. */
  mainRoom(): string {
    return roleRoomId(this.cfg.roomForMain ?? this.cfg.rooms[0].id);
  }

  /** Sala de um subagente pelo seu subagent_type: a primeira regra que casa, senão a padrão. */
  subRoom(subagentType: string): string {
    const hit = this.cfg.rooms.find((r) => r.match.some((g) => globMatch(g, subagentType)));
    return roleRoomId(hit?.id ?? this.cfg.defaultRoom ?? this.cfg.rooms[0].id);
  }

  /** Lista de nomes preferida para uma sala de papel (config ou padrão). */
  namePool(roomId: string): readonly string[] | undefined {
    const key = roomId.startsWith('role:') ? roomId.slice(5) : roomId;
    return this.cfg.namePools[key] ?? ROLE_NAME_POOLS[key];
  }

  /**
   * Mô tả ngắn (quy tắc) của một agent: office.json roleRules trước (khớp glob theo subagent_type; "lead" cho phiên
   * chính), sau đó frontmatter `description` (+ `model`) của <cwd>/.claude/agents/<type>.md hoặc ~/.claude/agents/<type>.md.
   */
  ruleOf(subagentType: string | undefined, cwd?: string): string | undefined {
    const key = subagentType?.trim();
    if (!key) return undefined;
    const hit = this.cfg.roleRules.find(([g]) => globMatch(g, key));
    if (hit) return hit[1];
    return readAgentDefinition(key, cwd);
  }

  /** Papel exibido de um subagente: primeiro glob que casa, ou o próprio tipo. */
  roleOf(subagentType: string): string {
    return this.cfg.roles.find(([g]) => globMatch(g, subagentType))?.[1] ?? subagentType;
  }

  // ---------------------------------------------------------------- repositórios (etiquetas)

  private parentOf(path: string): string | undefined {
    return this.cfg.parentDirs.find((p) => path === p || path.startsWith(`${p}/`));
  }

  /** O cwd é uma pasta-mãe (ou uma pasta acima dela): não diz em que repositório a sessão está. */
  isParentOrAbove(cwd: string): boolean {
    const c = normalizeCwd(cwd);
    return this.cfg.parentDirs.some((p) => p === c || c === '/' || p.startsWith(`${c}/`));
  }

  /**
   * Repositório a que um caminho pertence (dentro de uma pasta-mãe; worktrees vão para o repositório de origem).
   * `bare`: aceita o próprio diretório do repositório, não só arquivos dentro dele.
   */
  repoOf(path: string, bare = false): string | undefined {
    const p = normalizeCwd(path);
    const parent = this.parentOf(p);
    if (!parent || p === parent) return undefined;
    const rest = p.slice(parent.length + 1);
    const slash = rest.indexOf('/');
    if (slash < 0 && !bare) return undefined;
    const seg = slash < 0 ? rest : rest.slice(0, slash);
    if (!seg || seg.startsWith('.')) return undefined;
    return stripWorktreeSuffix(seg);
  }

  /** Repositório inicial de uma sessão pelo cwd: o do cwd, ou a pasta dele quando fora das pastas-mãe. */
  repoOfCwd(cwd: string): string | undefined {
    if (this.isParentOrAbove(cwd)) return undefined;
    const c = normalizeCwd(cwd);
    return this.repoOf(c, true) ?? (c.split('/').filter(Boolean).pop() || undefined);
  }

  /** Zona de um repositório: a primeira cujo glob casa com o nome. */
  zoneOf(repo: string | undefined): string | undefined {
    if (!repo) return undefined;
    return this.cfg.zones.find((z) => z.match.some((g) => globMatch(g, repo)))?.name;
  }
}

/** Peso de cada tipo de toque na escolha do repositório: escrever/editar vale mais que ler. */
export const TOUCH_WRITE = 3;
export const TOUCH_READ = 1;

const defCache = new Map<string, { at: number; text: string | undefined }>();
const DEF_TTL_MS = 60_000;

/** `description`/`model` do frontmatter de um arquivo de definição de agente (.claude/agents/<tipo>.md). */
export function parseAgentFrontmatter(md: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!m) return undefined;
  const field = (name: string): string => {
    const line = new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(m[1]);
    return line ? line[1].trim().replace(/^["']|["']$/g, '') : '';
  };
  const description = clip(field('description'), RULE_MAX);
  if (!description) return undefined;
  const model = clip(field('model'), 24);
  return model ? `${description} (${model})` : description;
}

function readAgentDefinition(type: string, cwd?: string): string | undefined {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(type)) return undefined;
  const files = [...(cwd ? [join(cwd, '.claude', 'agents', `${type}.md`)] : []), join(homedir(), '.claude', 'agents', `${type}.md`)];
  for (const file of files) {
    const cached = defCache.get(file);
    if (cached && Date.now() - cached.at < DEF_TTL_MS) {
      if (cached.text) return cached.text;
      continue;
    }
    let text: string | undefined;
    try {
      text = parseAgentFrontmatter(readFileSync(file, 'utf8'));
    } catch {
      text = undefined;
    }
    defCache.set(file, { at: Date.now(), text });
    if (text) return text;
  }
  return undefined;
}

// Modelo do escritório: agentes (reais e de demonstração), salas, feed e avisos.
// Os observadores de fontes (sources/watcher.ts) chamam os métodos de mutação; o hub SSE
// chama commit() (com throttle) para obter o snapshot novo, o feed e os avisos pendentes.
import type {
  AccountInfo,
  Activity,
  AgentDetail,
  AgentInfo,
  AgentStats,
  AgentStatus,
  FeedItem,
  Notice,
  NoticeLevel,
  OfficeSnapshot,
  PermissionDecision,
  PermissionRequestInfo,
  Provider,
  PtyInfo,
  PtyStatus,
  RoomInfo,
  ShellJob,
  SourceInfo,
  TaskItem,
  UpdateStatus,
} from '../../shared/types';
import { SHELL_WAIT_TOOL, SPECIAL, truncate, type ShellOutcome } from '../../shared/activity';
import { nameKey, type AppearanceParts } from '../../shared/appearance';
import { DemoSimulator } from '../../shared/demo/simulator';
import { describeGitHubEvent, githubEventKey, RoomEffects, type GitHubEvent } from '../../shared/github';
import { hash32 } from '../../shared/hash';
import { applyPermission } from '../permissions/registry';
import { isDefaultPoolName, type NameStore, type StoredCharacter } from './names';
import { BOSS_ROOM, DAY_MS, HOUR_MS, LAYOFF_ROOM, LIFECYCLE_HISTORY_MAX, RESORT_ROOM, restZoneOf, TOUCH_READ, TOUCH_WRITE, type OfficeLayout, type RestZone } from './office-config';
import { normalizeCwd, roomDisplayNames, SlotAllocator } from './rooms';
import type { Touch } from '../sources/touch';
import { tr } from '../../shared/i18n';
import type { WorldMeta } from '../../shared/world/api';
import { agentNames, aggregateAgents, AGENT_ID_PREFIX, characterId, characterZone, dayStartOf, taskStatusOf, type SessionView } from './agents';

export const OFFLINE_GRACE_MS = 20_000;
export const DONE_GRACE_MS = 25_000;
export const SLOT_COOLDOWN_MS = 30_000;
/** Toques recentes que contam na escolha do repositório de um agente (etiqueta do agente). */
export const TOUCH_WINDOW = 24;
/** Pontos mínimos para fixar o repositório e margem para trocar de um para outro (escrever = 3, ler = 1). */
export const REPO_MIN_SCORE = 4;
export const REPO_SWITCH_MARGIN = 4;
/** Quanto tempo o Đại ca fica "passando a tarefa" (bolha no personagem dele). */
export const BOSS_BUSY_MS = 9_000;
export const NOTICE_DEDUPE_MS = 10_000;
/** Aviso "está esperando o shell": no máximo um a cada 10 min por agente. */
export const SHELL_NOTICE_DEDUPE_MS = 600_000;
/** Evento do GitHub mais velho que isto (linha antiga relida) não anima a sala nem gera aviso. */
export const GITHUB_LIVE_MS = 120_000;
const RECENT_LIMIT = 30;
/**
 * Atividades de cada agente que vão no snapshot (SSE). O snapshot inteiro sai a cada mudança, e o
 * `recent` completo era ~87% dele; a linha do tempo longa vem de GET /api/agents/:id e o feed já
 * transmite cada atividade à parte.
 */
export const SNAPSHOT_RECENT = 8;
const HISTORY_LIMIT = 200;
const FEED_LIMIT = 200;

export interface OfficeDeps {
  names: NameStore;
  /** Nome escolhido pelo usuário para a sala da pasta (model/room-aliases.ts), se houver. */
  roomAlias?: (path: string) => string | undefined;
  /** Configuração do escritório (office.json): salas por repositório, zonas, papéis; ausente = comportamento antigo. */
  layout?: OfficeLayout;
  version: string;
  /** Build do cliente servido (ver OfficeSnapshot.meta.build); ausente no modo dev e nos testes. */
  build?: () => string | undefined;
  startedAt: number;
  /** Contas reais, com o nº de sessões abertas de cada uma. */
  accounts: (sessions: ReadonlyMap<string, number>) => AccountInfo[];
  sources: () => SourceInfo[];
  /** Nome amigável da conta (ex.: "Conta D") para os avisos. */
  accountName: (id: string) => string | undefined;
  /** Terminal ligado (ver OfficeSnapshot.meta.terminal e ServerConfig.terminal). */
  terminal?: boolean;
  /** Pedidos de permissão pendentes por agente (PermissionRegistry.snapshot), postos no snapshot. */
  permissions?: () => ReadonlyMap<string, PermissionRequestInfo>;
  /**
   * Agentes cuja sessão o registro de mensagens vê conectada (MessageRegistry.reachable): viram AgentInfo.canMessage.
   * Ausente = mensagens pelo escritório desligadas (OfficeSnapshot.meta.messages).
   */
  messages?: () => ReadonlySet<string>;
  /** Verificação de versão nova no GitHub (ver OfficeSnapshot.meta.updates). */
  updates?: () => UpdateStatus;
  /** Terminais interativos (PtyManager): estado do recurso e os abertos. */
  ptys?: () => { status: PtyStatus; list: PtyInfo[] };
  /** Habblaud World (WorldService.meta; ver OfficeSnapshot.meta.world). */
  world?: () => WorldMeta;
  now?: () => number;
}

/** O que o transcript sabe sobre o agente (aplicado de uma vez). */
export interface TranscriptSummary {
  title?: string;
  tasks: TaskItem[];
  stats: AgentStats;
  model?: string;
  effort?: string;
  gitBranch?: string;
  origin?: 'desktop' | 'cli';
  permissionMode?: string;
  /** Primeiro evento conhecido (subagentes: o início real, depois de ler o começo do arquivo). */
  firstAt?: number;
  lastAt?: number;
}

export interface MainInput {
  id: string;
  /** Ferramenta do agente (AgentInfo.provider); ausente = 'claude'. Os subagentes herdam a do principal. */
  provider?: Provider;
  account: string;
  sessionId: string;
  cwd: string;
  role: string;
  startedAt: number;
  status: AgentStatus;
  waitingFor?: string;
}

export interface SubInput {
  id: string;
  parentId: string;
  sessionId: string;
  role: string;
  title?: string;
  background: boolean;
  startedAt: number;
}

interface AgentRecord {
  info: AgentInfo;
  /** cwd original da sessão principal (a sala pode mudar para o repositório em que ela trabalha). */
  cwd?: string;
  /** Toques recentes do agente em repositórios (para a etiqueta de repositório; ver noteTouch). */
  touches?: Array<{ repo: string; w: number }>;
  /** Repositório próprio (pelo cwd ou pelo que o agente mexe); sem ele, o subagente usa o do pai. */
  ownRepo?: string;
  history: Activity[];
  removeAt?: number;
  /** Subagente que entregou o resultado (vai para o resort em vez de sumir; ver OfficeConfig.lifecycle). */
  delivered?: boolean;
  /** Resort: quando o subagente some do escritório (epoch ms). */
  restUntil?: number;
  /** Subagente: id da sessão principal que o chamou (per-agent: sobrevive ao retire, que apaga o parentId). */
  callerId?: string;
  /** Título da sessão principal que chamou, guardado no retire (per-agent). */
  callerTitle?: string;
  /** Início do turno atual (para "Concluiu em X"). */
  turnStart?: number;
  /** Atividade "Concluiu" sintetizada pela mudança de status (substituída pela do transcript, se vier). */
  synthDone?: { id: string; at: number };
  /** Atividade "Precisa de você" sintetizada; ao sair da espera, a atividade anterior volta a ser a atual. */
  synthWait?: { id: string; prev?: Activity };
  /** Balão "Esperando o shell" sintetizado neste episódio do status 'shell' (e a atividade que ele cobriu). */
  shellWait?: { id: string; prev?: Activity };
}

/** O que terminou (para a atividade 'ShellDone' e o aviso). */
export interface ShellDoneInput {
  /** Id do job (tarefa em segundo plano ou tool_use): torna a atividade idempotente numa releitura. */
  id: string;
  label: string;
  startedAt: number;
  command?: string;
}

/** Personagem escolhido no editor (já validado: ver shared/appearance.ts). */
export interface CharacterInput {
  name: string;
  seed: number;
  parts: AppearanceParts;
}

export type CharacterResult = { result: 'ok' } | { result: 'not-found' } | { result: 'conflict'; message: string };

export interface CommitResult {
  snapshot: OfficeSnapshot;
  changed: boolean;
  feed: FeedItem[];
  notices: Notice[];
}

type NoticeKind = 'arrive' | 'room' | 'wait' | 'deliver' | 'done' | 'leave' | 'shell' | 'shellDone' | 'github' | 'character';

/** Pergunta ainda sem resposta (o balão dela já diz que o agente espera você). */
function isOpenQuestion(a: Activity | undefined): boolean {
  return a?.kind === 'ask' && a.text !== SPECIAL.answered().text;
}

function zeroStats(): AgentStats {
  return { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
}

function cloneAgent(a: AgentInfo): AgentInfo {
  const c: AgentInfo = { ...a, recent: a.recent.slice(), tasks: a.tasks.map((t) => ({ ...t })), stats: { ...a.stats } };
  if (a.shells) c.shells = a.shells.map((j) => ({ ...j }));
  if (a.parts) c.parts = { ...a.parts };
  return c;
}

/**
 * Nomes em uso, comparados sem diferenciar caixa nem forma Unicode: pickName e NameStore.assign só chamam `has`, então
 * "Ana" (guardado ou do pool) conta como ocupado quando "ana" foi escolhido para uma sala.
 */
class NameSet extends Set<string> {
  private folded = new Set<string>();
  override add(name: string): this {
    // O construtor de Set chama add antes dos campos existirem: só use `new NameSet()` sem argumentos.
    this.folded?.add(nameKey(name));
    return super.add(name);
  }
  override has(name: string): boolean {
    return this.folded.has(nameKey(name));
  }
}

const byStart = (a: ShellJob, b: ShellJob) => a.startedAt - b.startedAt || a.id.localeCompare(b.id);

export class Office {
  private agents = new Map<string, AgentRecord>();
  private rooms = new Map<string, { path: string; createdAt: number }>();
  private slots = new SlotAllocator(SLOT_COOLDOWN_MS);
  private roomNames = new Map<string, string>();
  private feed: FeedItem[] = [];
  private pendingFeed: FeedItem[] = [];
  private pendingNotices: Notice[] = [];
  private noticeAt = new Map<string, number>();
  private listeners = new Set<() => void>();
  private rev = 0;
  private dirty = true;
  private last: OfficeSnapshot | null = null;
  private demo: DemoSimulator | null = null;
  private demoSnap: OfficeSnapshot | null = null;
  private booting = false;
  /** Fontes bootando agora (beginBoot/endBoot contados): o boot só termina quando todas terminaram. */
  private bootDepth = 0;
  private bootFeed: FeedItem[] = [];
  /** Festa/alarme das salas (eventos do GitHub). */
  private effects = new RoomEffects();
  private seq = 0;
  private readonly now: () => number;

  /** Salas fixas por papel (office.json): existem sempre, mesmo vazias. */
  private fixedRoomIds = new Set<string>();
  /** O Đại ca (dono): personagem fixo, fora de `agents` (não é uma sessão: não vai para o Habblaud World nem para listas). */
  private bossBusyUntil = 0;
  private bossActivity?: Activity;
  /** Resort/layoff (office.json "lifecycle"): quem já saiu do escritório mas segue como personagem (fora de `agents`: não vai ao Habblaud World). */
  private retired = new Map<string, AgentRecord>();
  /** Última zona de descanso de cada agente (para avisar só na mudança). */
  private restZones = new Map<string, RestZone>();
  /** Modo per-agent: última vez em que cada tipo de agente foi usado (histórico do boot + sessões vistas), por chave do personagem. */
  private lastUse = new Map<string, number>();
  /** per-agent: personagens já vistos (a primeira zona de descanso do boot não gera aviso). */
  private charSeen = new Set<string>();

  constructor(private readonly deps: OfficeDeps) {
    this.now = deps.now ?? Date.now;
    for (const f of deps.layout?.fixedRooms() ?? []) {
      this.fixedRoomIds.add(f.id);
      this.rooms.set(f.id, { path: f.id, createdAt: this.now() });
    }
    if (this.fixedRoomIds.size) this.recomputeRoomNames();
  }

  /** Modo per-agent (office.json "agentMode"). */
  get perAgent(): boolean {
    return !!this.deps.layout?.perAgent;
  }

  /** Id do personagem (per-agent) a que uma sessão pertence. */
  private charIdOf(info: AgentInfo): string {
    return characterId(this.deps.layout!.agentKeyOf(info.kind, info.role, info.provider));
  }

  /** Como os avisos chamam o agente: o nome; no per-agent, o personagem + (título da tarefa). */
  private who(info: AgentInfo): string {
    if (!this.perAgent) return info.name;
    const t = info.title?.trim();
    return t ? `${info.name} (${truncate(t.replace(/\s+/g, ' '), 32)})` : info.name;
  }

  /** per-agent: nome da sessão = rótulo do agente (o nome do personagem sai do aggregate). */
  private sessionPerson(key: string): { name: string; look: 'f' | 'm' } {
    return { name: this.deps.layout!.agentLabel(key), look: 'm' };
  }

  /** Registra o uso de um tipo de agente (histórico do boot): mantém o personagem vivo mesmo sem tarefas na memória. */
  noteAgentUse(key: string, at: number): void {
    if (!this.perAgent || !(at > 0)) return;
    if (at <= (this.lastUse.get(key) ?? 0)) return;
    this.lastUse.set(key, at);
    this.markDirty();
  }

  private bossInfo(now: number): AgentInfo | undefined {
    const boss = this.deps.layout?.boss;
    if (!boss) return undefined;
    const busy = now < this.bossBusyUntil;
    const info: AgentInfo = {
      id: 'boss',
      kind: 'main',
      roomId: BOSS_ROOM,
      name: boss.name,
      look: 'm',
      role: boss.title,
      roleLabel: boss.title,
      sessionId: 'boss',
      account: this.deps.accounts(new Map())[0]?.id ?? '',
      status: busy ? 'working' : 'idle',
      recent: this.bossActivity ? [this.bossActivity] : [],
      tasks: [],
      startedAt: this.deps.startedAt,
      lastEventAt: this.bossActivity?.at ?? this.deps.startedAt,
      statusSince: this.bossActivity?.at ?? this.deps.startedAt,
      stats: zeroStats(),
      seed: hash32('boss'),
      npc: true,
      parts: { accessory: 'sunglasses', accessoryColor: '#111111', topStyle: 'shirt_tie', top: '#17171c', topAccent: '#c9a227', hairStyle: 'side_part', hair: '#0e0e10', bottom: '#17171c', shoes: '#0a0a0a', facialHair: 'goatee' },
    };
    if (busy && this.bossActivity) info.activity = this.bossActivity;
    return info;
  }

  /**
   * O dono passou uma tarefa (prompt novo do usuário) a um agente principal: o Đại ca aparece com a bolha "Giao việc"
   * na sala dele e o feed registra. Só ao vivo (a releitura do transcript no boot não conta).
   */
  delegate(id: string, text: string, live = true): void {
    const layout = this.deps.layout;
    const rec = this.agents.get(id);
    if (!layout?.boss || !rec || rec.info.kind !== 'main' || this.booting || !live) return;
    const summary = truncate(text.replace(/\s+/g, ' ').trim(), 40);
    if (!summary) return;
    const now = this.now();
    const lead = rec.info.name;
    const act: Activity = { id: `boss#${++this.seq}`, at: now, kind: 'delegate', icon: '📋', text: tr('Delegou para {0}', [lead]), detail: summary, toId: this.perAgent ? this.charIdOf(rec.info) : id };
    this.bossActivity = act;
    this.bossBusyUntil = now + BOSS_BUSY_MS;
    const repo = rec.info.repo ? ` · ${rec.info.repo}` : '';
    this.pushFeed([
      {
        id: act.id,
        agentId: 'boss',
        roomId: BOSS_ROOM,
        agentName: layout.boss.name,
        roomName: this.roomName(BOSS_ROOM),
        account: rec.info.account,
        activity: { ...act, text: tr('Delegou para {0}{1}: {2}', [lead, repo, summary]) },
      },
    ]);
    this.markDirty();
  }

  /** Avisado (síncrono) sempre que algo muda; o hub decide quando fazer commit(). */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  markDirty(): void {
    this.dirty = true;
    this.listeners.forEach((cb) => cb());
  }

  // ---------------------------------------------------------------- boot

  /**
   * Durante o boot: sem avisos; o feed é montado em ordem cronológica no final. Contado: cada fonte de agentes
   * (sources/source.ts) chama beginBoot ao começar a reconstruir as sessões abertas e endBoot ao terminar (num
   * `finally`, inclusive se o boot for assíncrono); o escritório só fica "pronto" (feed ordenado, balões de
   * espera, sem avisos atrasados) quando a última termina.
   */
  beginBoot(): void {
    if (this.bootDepth++ > 0) return;
    this.booting = true;
    this.bootFeed = [];
  }

  endBoot(): void {
    if (this.bootDepth === 0) return; // endBoot sem beginBoot: ignorado
    if (--this.bootDepth > 0) return;
    this.booting = false;
    const sorted = this.bootFeed.sort((a, b) => a.activity.at - b.activity.at).slice(-FEED_LIMIT);
    this.bootFeed = [];
    this.feed = [...this.feed, ...sorted].slice(-FEED_LIMIT);
    // Quem já estava esperando por você quando o servidor subiu ganha o balão "Precisa de você"
    // (durante o boot nada é sintetizado; sem aviso, porque não é novidade).
    for (const rec of this.agents.values()) {
      const info = rec.info;
      if (info.status !== 'waiting' || rec.synthWait || isOpenQuestion(info.activity)) continue;
      const prev = info.activity;
      const act: Activity = { id: `${info.id}#wait:${++this.seq}`, at: info.statusSince, ...SPECIAL.waiting(info.waitingFor) };
      this.addActivity(info.id, act, true, { feed: false });
      rec.synthWait = prev ? { id: act.id, prev } : { id: act.id };
    }
    this.markDirty();
  }

  /** Alguma fonte ainda está bootando. */
  isBooting(): boolean {
    return this.booting;
  }

  // ---------------------------------------------------------------- consultas

  has(id: string): boolean {
    return this.agents.has(id);
  }

  get(id: string): AgentInfo | undefined {
    return this.agents.get(id)?.info;
  }

  /** Agentes reais presentes (inclusive em período de graça). */
  list(): AgentInfo[] {
    return [...this.agents.values()].map((r) => r.info);
  }

  /** Pasta do projeto da sala (cwd original, sem normalizar). */
  roomPath(roomId: string): string | undefined {
    return this.rooms.get(roomId)?.path;
  }

  /** Pasta em que a sessão foi aberta (a sala pode ser outra, se ela mudou para o repositório em que trabalha). */
  agentCwd(id: string): string | undefined {
    const rec = this.agents.get(id);
    if (!rec) return undefined;
    if (rec.cwd) return rec.cwd;
    return rec.info.parentId ? this.agentCwd(rec.info.parentId) : this.roomPath(rec.info.roomId);
  }

  roomName(roomId: string): string {
    return this.roomNames.get(roomId) ?? roomId.split('/').filter(Boolean).pop() ?? roomId;
  }

  detail(id: string): AgentDetail | undefined {
    if (this.perAgent && id.startsWith(AGENT_ID_PREFIX)) {
      const c = this.last?.agents.find((a) => a.id === id);
      return c ? { agent: cloneAgent(c), history: c.recent.slice() } : undefined;
    }
    const rec = this.agents.get(id);
    if (rec) return { agent: cloneAgent(rec.info), history: rec.history.slice() };
    const gone = this.retired.get(id);
    if (gone) return { agent: this.perAgent ? { ...cloneAgent(gone.info), status: 'done' } : this.restView(gone, this.now()), history: gone.history.slice() };
    const demo = this.demoSnap?.agents.find((a) => a.id === id);
    return demo ? { agent: cloneAgent(demo), history: demo.recent.slice() } : undefined;
  }

  recentFeed(n: number): FeedItem[] {
    return this.feed.slice(-n);
  }

  isDemo(): boolean {
    return this.demo !== null;
  }

  // ---------------------------------------------------------------- agentes principais

  addMain(p: MainInput): void {
    const now = this.now();
    this.unretire(p.id, p.sessionId);
    const existing = this.agents.get(p.id);
    if (existing) {
      // Sessão que voltou durante o período de graça.
      delete existing.removeAt;
      this.setStatus(p.id, p.status, p.waitingFor);
      return;
    }
    const layout = this.deps.layout;
    const roomId = layout?.hasRoles ? layout.mainRoom() : normalizeCwd(p.cwd);
    this.ensureRoom(roomId, now);
    // per-agent: o personagem é o agente (aggregate em build()); a sessão leva só o rótulo do agente, sem sortear nome.
    const chosen = this.perAgent ? undefined : this.roomCharacter(roomId, p.id, p.sessionId);
    // A mesma sessão retomada noutro processo (ex.: "Assumir aqui") mantém o nome, mesmo com o processo antigo
    // ainda saindo do escritório.
    const person = chosen ?? (this.perAgent ? this.sessionPerson(p.provider === 'codex' ? 'codex-lead' : 'lead') : this.deps.names.assign(p.sessionId, this.takenNames(undefined, p.sessionId), layout?.hasRoles ? (layout.namePool(roomId) ?? []) : undefined));
    // A aparência também é da sessão (e não do processo): reaberta com --resume, a conversa volta com o mesmo visual.
    const saved = chosen || this.perAgent ? undefined : this.deps.names.appearance(p.sessionId);
    const info: AgentInfo = {
      id: p.id,
      kind: 'main',
      roomId,
      name: person.name,
      look: person.look,
      role: p.role,
      ...(layout ? { roleLabel: layout.leadLabel } : {}),
      ...(layout && layout.ruleOf('lead') ? { roleRule: layout.ruleOf('lead') } : {}),
      sessionId: p.sessionId,
      account: p.account,
      status: p.status,
      recent: [],
      tasks: [],
      startedAt: p.startedAt,
      lastEventAt: p.startedAt,
      statusSince: now,
      stats: zeroStats(),
      seed: chosen?.seed ?? saved?.seed ?? hash32(p.id),
    };
    if (p.provider && p.provider !== 'claude') info.provider = p.provider;
    if (chosen) {
      info.custom = true;
      if (chosen.parts) info.parts = { ...chosen.parts };
    } else if (saved) {
      if (saved.parts) info.parts = { ...saved.parts };
    } else if (!this.perAgent) {
      this.deps.names.setAppearance(p.sessionId, { seed: info.seed });
    }
    if (p.status === 'waiting') info.waitingFor = p.waitingFor ?? tr('responder no terminal');
    const rec: AgentRecord = { info, history: [], cwd: p.cwd };
    const repo = layout?.repoOfCwd(p.cwd);
    if (repo) rec.ownRepo = repo;
    this.applyRepo(rec);
    if (p.status === 'working') rec.turnStart = now;
    this.agents.set(p.id, rec);
    const acc = this.deps.accountName(p.account);
    this.notice('arrive', p.id, 'info', tr('👋 {0} chegou em {1}{2}', [this.who(info), this.roomName(roomId), acc ? ` (${acc})` : '']), roomId);
    this.markDirty();
  }

  /** Mesmo processo, sessão nova (/clear, /resume): o personagem continua, tarefas e números zeram. */
  switchSession(id: string, sessionId: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.sessionId === sessionId) return;
    const info = rec.info;
    // Personagem do projeto: o nome escolhido não vira o nome sorteado da sessão nova, e a sessão nova vira a dona dele
    // (se outro agente da sala salvou por último, o dono é ele e fica como está).
    if (info.custom) {
      const owner = this.deps.names.character(info.roomId)?.owner;
      if (owner === undefined || owner === info.sessionId) this.deps.names.claimCharacter(info.roomId, sessionId);
    } else {
      this.deps.names.remember(sessionId, { name: info.name, look: info.look }, { seed: info.seed, parts: info.parts });
    }
    info.sessionId = sessionId;
    info.tasks = [];
    info.stats = zeroStats();
    delete info.title;
    this.addActivity(id, { id: `${id}#clear:${++this.seq}`, at: this.now(), ...SPECIAL.cleared() }, true);
    this.markDirty();
  }

  setStatus(id: string, status: AgentStatus, waitingFor?: string): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const prev = info.status;
    const reason = status === 'waiting' ? (waitingFor ?? tr('responder no terminal')) : undefined;
    if (prev === status && info.waitingFor === reason) return;
    const now = this.now();
    if (prev !== status) {
      info.status = status;
      info.statusSince = now;
    }
    if (reason) info.waitingFor = reason;
    else delete info.waitingFor;
    const room = this.roomName(info.roomId);

    if (status === 'working' && (prev === 'idle' || prev === 'shell' || rec.turnStart === undefined)) rec.turnStart = now;
    if (status === 'shell' && prev !== 'shell') {
      // Terminou o turno com shell(s) rodando: o balão (fillShellActivity) e o aviso falam da espera, não de "concluiu".
      const { label } = this.shellSummary(rec);
      this.notice('shell', id, 'info', tr('⏳ {0} está esperando o shell em {1}{2}', [this.who(info), room, label ? `: ${label}` : '']), info.roomId, {
        dedupeMs: SHELL_NOTICE_DEDUPE_MS,
      });
    }
    if (prev === 'shell' && status !== 'shell' && rec.shellWait) {
      // Saiu da espera sem nada novo no transcript: volta a mostrar o que estava antes do balão sintetizado.
      if (info.activity?.id === rec.shellWait.id && rec.shellWait.prev) info.activity = rec.shellWait.prev;
      delete rec.shellWait;
    }
    if (status === 'waiting' && prev !== 'waiting') {
      if (!this.booting && !isOpenQuestion(info.activity)) {
        const prevActivity = info.activity;
        const act: Activity = { id: `${id}#wait:${++this.seq}`, at: now, ...SPECIAL.waiting(reason) };
        this.addActivity(id, act, true);
        rec.synthWait = prevActivity ? { id: act.id, prev: prevActivity } : { id: act.id };
      }
      this.notice('wait', id, 'alert', tr('✋ {0} precisa de você em {1}: {2}', [this.who(info), room, reason]), info.roomId);
    }
    if (prev === 'waiting' && status !== 'waiting' && rec.synthWait) {
      // Saiu da espera sem nada novo no transcript: volta a mostrar o que estava fazendo.
      if (info.activity?.id === rec.synthWait.id && rec.synthWait.prev) info.activity = rec.synthWait.prev;
      delete rec.synthWait;
    }
    if (prev === 'working' && status === 'idle') {
      const cur = info.activity;
      const interrupted = cur?.kind === 'wait' && cur.text === SPECIAL.interrupted().text;
      if (!this.booting && cur?.kind !== 'done' && !interrupted) {
        const act: Activity = { id: `${id}#done:${++this.seq}`, at: now, ...SPECIAL.turnDone(rec.turnStart ? now - rec.turnStart : undefined) };
        if (rec.turnStart) act.durationMs = now - rec.turnStart;
        this.addActivity(id, act, true);
        rec.synthDone = { id: act.id, at: now };
      }
      this.notice('done', id, 'success', tr('✅ {0} concluiu em {1}', [this.who(info), room]), info.roomId);
    }
    this.markDirty();
  }

  /**
   * Ocupado, mas o transcript não diz nada novo há um tempo (a última atividade é o fim do turno
   * anterior — ex.: esperando subagentes em segundo plano): mostra algo coerente com "trabalhando".
   */
  fillWorkingActivity(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status !== 'working') return;
    const cur = rec.info.activity;
    const now = this.now();
    if (cur && (cur.kind !== 'done' || now - cur.at < 15_000)) return;
    // Parado num comando em primeiro plano (sem resultado ainda): não está "pensando", está esperando o comando.
    if (rec.info.shells?.some((j) => !j.background)) return;
    const busySubs = [...this.agents.values()].some((r) => r.info.parentId === id && r.info.status === 'working');
    const desc = busySubs ? SPECIAL.supervising() : SPECIAL.think();
    this.addActivity(id, { id: `${id}#busy:${++this.seq}`, at: now, ...desc }, true, { filler: true });
  }

  // ---------------------------------------------------------------- shells

  /** Shells que o agente está esperando (lista vazia = nenhum; o campo some do snapshot). */
  setShells(id: string, jobs: readonly ShellJob[]): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    if (info.status === 'offline' || (info.kind === 'sub' && info.status === 'done')) jobs = [];
    const next = jobs.length ? jobs.map((j) => ({ ...j })).sort(byStart) : undefined;
    if (JSON.stringify(info.shells) === JSON.stringify(next)) return;
    if (next) info.shells = next;
    else delete info.shells;
    this.markDirty();
  }

  /**
   * Status 'shell': o balão mostra "Esperando o shell: <rótulo>" — nunca o "Concluiu em …" do fim do turno.
   * Só cobre o que ficou para trás (fim de turno, atividades anteriores à espera, o próprio balão com outro
   * rótulo); o que acontece durante a espera (ex.: o fim de um dos shells) continua aparecendo.
   * O primeiro balão de cada espera vai para o feed; as atualizações, não.
   */
  fillShellActivity(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status !== 'shell') return;
    const info = rec.info;
    const { label, count, detail } = this.shellSummary(rec);
    const desc = SPECIAL.waitingShell(label, count, detail);
    const cur = info.activity;
    const mine = cur?.tool === SHELL_WAIT_TOOL;
    if (mine && cur.text === desc.text) return;
    if (cur && !mine && cur.kind !== 'done' && cur.at > info.statusSince) return;
    const now = this.now();
    const act: Activity = { id: `${id}#shell-wait:${++this.seq}`, at: Math.max(now, info.statusSince), ...desc };
    const first = !rec.shellWait;
    const prev = mine ? rec.shellWait?.prev : cur;
    this.addActivity(id, act, true, { filler: !first || this.booting });
    rec.shellWait = prev ? { id: act.id, prev } : { id: act.id };
  }

  /**
   * Um shell em segundo plano terminou: atividade 'ShellDone' (o mundo comemora; `error` = falhou/morto)
   * e aviso de sucesso/falha. `live: false` = releitura do passado (só histórico, sem aviso).
   */
  shellDone(id: string, job: ShellDoneInput, outcome: ShellOutcome, at: number, opts: { live?: boolean; summary?: string } = {}): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const live = opts.live !== false;
    const ms = Math.max(0, at - job.startedAt);
    const act: Activity = { id: `${id}#shell-done:${job.id}`, at, ...SPECIAL.shellDone(job.label, outcome, ms, opts.summary ?? job.command) };
    if (outcome === 'ok') act.durationMs = ms;
    this.addActivity(id, act, true, { feed: live });
    if (!live || outcome === 'killed') return;
    const room = this.roomName(info.roomId);
    const text =
      outcome === 'ok' ? tr('✅ {0}: shell terminou em {1} — {2}', [this.who(info), room, job.label]) : tr('❌ {0}: shell falhou em {1} — {2}', [this.who(info), room, job.label]);
    this.notice('shellDone', id, outcome === 'ok' ? 'success' : 'warn', text, info.roomId, { dedupeKey: `${id}|shellDone|${job.id}` });
  }

  /**
   * Evento do GitHub visto no transcript (PR aberto/mergeado, push, CI, release; ver shared/github.ts):
   * atividade no histórico e, ao vivo, aviso e efeito na sala (festa ou alarme). `key` (o tool_use)
   * torna a atividade idempotente numa releitura; `live: false` ou linha antiga = só histórico.
   */
  githubEvent(id: string, ev: GitHubEvent, opts: { key: string; at: number; live?: boolean }): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const now = this.now();
    const live = opts.live !== false && !this.booting && now - opts.at < GITHUB_LIVE_MS;
    const d = describeGitHubEvent(ev, this.who(info), this.roomName(info.roomId));
    this.addActivity(id, { id: `${id}#gh:${opts.key}:${ev.kind}`, at: opts.at, ...d.activity }, true, { feed: live });
    if (!live) return;
    // o mesmo CI visto de novo (gh run view depois do watch) não repete o aviso por 2 min
    const ci = ev.kind === 'ci_failed' || ev.kind === 'ci_passed';
    this.notice('github', id, d.level, d.notice, info.roomId, { dedupeKey: `${info.roomId}|gh|${githubEventKey(ev)}`, dedupeMs: ci ? 120_000 : NOTICE_DEDUPE_MS });
    if (this.effects.apply(info.roomId, ev, now, id)) this.markDirty();
  }

  /** Rótulo do shell mais antigo (Bash antes de Monitor), quantos são e o detalhe (comando). */
  private shellSummary(rec: AgentRecord): { label?: string; count: number; detail?: string } {
    let jobs = rec.info.shells ?? [];
    if (!jobs.length) {
      // Sem shells próprios conhecidos: algum subagente pode ter disparado o comando.
      jobs = this.descendants(rec.info.id)
        .flatMap((r) => r.info.shells ?? [])
        .filter((j) => j.background)
        .sort(byStart);
    }
    const shells = jobs.filter((j) => j.kind === 'shell' && j.background);
    const main = shells[0] ?? jobs.find((j) => j.kind === 'shell') ?? jobs[0];
    if (!main) return { count: 0 };
    // "Esperando 2 shells": conta os Bash em segundo plano (monitores só se não houver nenhum).
    const out: { label?: string; count: number; detail?: string } = { label: main.label, count: shells.length || jobs.length };
    if (main.command) out.detail = main.command;
    return out;
  }

  closeMain(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status === 'offline') return;
    const now = this.now();
    const info = rec.info;
    info.status = 'offline';
    info.statusSince = now;
    delete info.waitingFor;
    // Os shells morrem com a sessão.
    delete info.shells;
    delete rec.shellWait;
    rec.removeAt = now + OFFLINE_GRACE_MS;
    // Subagentes ainda presentes saem junto.
    for (const sub of this.descendants(id)) {
      delete sub.info.shells;
      if (sub.info.status !== 'done') {
        sub.info.status = 'done';
        sub.info.statusSince = now;
      }
      sub.removeAt = Math.min(sub.removeAt ?? Infinity, rec.removeAt);
    }
    this.notice('leave', id, 'info', tr('🚪 {0} encerrou a sessão', [this.who(info)]), info.roomId);
    this.markDirty();
  }

  // ---------------------------------------------------------------- subagentes

  addSub(p: SubInput): boolean {
    const parent = this.agents.get(p.parentId);
    if (!parent) return false;
    this.retired.delete(p.id);
    this.restZones.delete(p.id);
    const now = this.now();
    const existing = this.agents.get(p.id);
    if (existing) {
      this.reactivateSub(p.id);
      return true;
    }
    const layout = this.deps.layout;
    const roomId = layout?.hasRoles ? layout.subRoom(p.role) : parent.info.roomId;
    const person = this.perAgent ? this.sessionPerson(layout!.agentKeyOf('sub', p.role)) : this.deps.names.assign(p.id, this.takenNames(), layout?.hasRoles ? (layout.namePool(roomId) ?? []) : undefined);
    const info: AgentInfo = {
      id: p.id,
      kind: 'sub',
      parentId: p.parentId,
      roomId,
      name: person.name,
      look: person.look,
      role: p.role,
      ...(this.deps.layout ? { roleLabel: this.deps.layout.roleOf(p.role) } : {}),
      ...(this.deps.layout?.ruleOf(p.role, this.agents.get(p.parentId)?.cwd) ? { roleRule: this.deps.layout.ruleOf(p.role, this.agents.get(p.parentId)?.cwd) } : {}),
      sessionId: p.sessionId,
      account: parent.info.account,
      status: 'working',
      recent: [],
      tasks: [],
      startedAt: p.startedAt,
      lastEventAt: p.startedAt,
      statusSince: now,
      stats: zeroStats(),
      seed: hash32(p.id),
    };
    if (parent.info.provider) info.provider = parent.info.provider;
    if (p.title) info.title = p.title;
    if (p.background) info.background = true;
    const subRec: AgentRecord = { info, history: [], turnStart: now, callerId: p.parentId };
    this.agents.set(p.id, subRec);
    this.applyRepo(subRec);
    this.markDirty();
    return true;
  }

  completeSub(id: string, opts: { notify?: boolean } = {}): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.kind !== 'sub' || rec.info.status === 'done' || rec.info.status === 'offline') return;
    const now = this.now();
    const info = rec.info;
    info.status = 'done';
    info.statusSince = now;
    delete info.shells;
    rec.removeAt = now + DONE_GRACE_MS;
    if (this.deps.layout?.lifecycle) rec.delivered = true;
    if (!this.booting && info.activity?.kind !== 'done') {
      const act: Activity = { id: `${id}#done:${++this.seq}`, at: now, ...SPECIAL.turnDone(now - info.startedAt), durationMs: now - info.startedAt };
      this.addActivity(id, act, true);
    }
    if (opts.notify !== false) {
      const parent = info.parentId ? this.agents.get(info.parentId)?.info : undefined;
      const what = info.title ? `“${info.title}”` : tr('o trabalho');
      this.notice('deliver', id, 'success', tr('📦 {0} entregou {1} para {2}', [info.name, what, parent?.name ?? tr('o agente principal')]), info.roomId);
    }
    this.markDirty();
  }

  /** Subagente concluído voltou a escrever (ex.: recebeu nova mensagem): volta ao trabalho. */
  reactivateSub(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.kind !== 'sub' || rec.info.status !== 'done') return;
    const parent = rec.info.parentId ? this.agents.get(rec.info.parentId) : undefined;
    if (!parent || parent.info.status === 'offline') return;
    rec.info.status = 'working';
    rec.info.statusSince = this.now();
    delete rec.removeAt;
    delete rec.delivered;
    this.markDirty();
  }

  isSubDone(id: string): boolean {
    const s = this.agents.get(id)?.info.status;
    return s === 'done' || s === 'offline';
  }

  // ---------------------------------------------------------------- repositório (etiqueta)

  /**
   * Os arquivos que um agente lê e edita dizem em que repositório ele trabalha (etiqueta no nome). Edit/Write pesam mais
   * que leitura; só fixa/troca com pontos suficientes na janela recente e, saindo de um repositório, com folga sobre
   * ele (evita a etiqueta ficar pulando).
   */
  noteTouch(id: string, touches: readonly Touch[]): void {
    const layout = this.deps.layout;
    const rec = this.agents.get(id);
    if (!layout || !rec) return;
    const log = (rec.touches ??= []);
    for (const t of touches) {
      const repo = layout.repoOf(t.path, t.dir);
      if (repo) log.push({ repo, w: t.write ? TOUCH_WRITE : TOUCH_READ });
    }
    if (log.length > TOUCH_WINDOW) log.splice(0, log.length - TOUCH_WINDOW);
    const scores = new Map<string, number>();
    for (const t of log) scores.set(t.repo, (scores.get(t.repo) ?? 0) + t.w);
    const current = rec.ownRepo;
    const cur = current ? (scores.get(current) ?? 0) : 0;
    let best = current;
    let bestScore = cur;
    for (const [repo, score] of scores) {
      if (score > bestScore) {
        best = repo;
        bestScore = score;
      }
    }
    if (!best || best === current || bestScore < REPO_MIN_SCORE) return;
    if (current && bestScore < cur + REPO_SWITCH_MARGIN) return;
    rec.ownRepo = best;
    this.applyRepo(rec);
    this.markDirty();
  }

  /** Atualiza a etiqueta (repo + zona) do agente e dos descendentes que herdam a dele. */
  private applyRepo(rec: AgentRecord): void {
    const layout = this.deps.layout;
    if (!layout) return;
    const parent = rec.info.parentId ? this.agents.get(rec.info.parentId) : undefined;
    const repo = rec.ownRepo ?? parent?.info.repo;
    const zone = layout.zoneOf(repo);
    if (repo) rec.info.repo = repo;
    else delete rec.info.repo;
    if (zone) rec.info.zone = zone;
    else delete rec.info.zone;
    for (const child of this.agents.values()) if (child.info.parentId === rec.info.id && !child.ownRepo) this.applyRepo(child);
  }

  /** Salas sem ninguém (depois de agentes saírem) deixam de existir, menos as fixas dos papéis. */
  private dropEmptyRooms(): void {
    const occupied = new Set([...this.agents.values()].map((r) => r.info.roomId));
    for (const id of [...this.rooms.keys()]) if (!occupied.has(id) && !this.fixedRoomIds.has(id)) this.rooms.delete(id);
    this.recomputeRoomNames();
  }

  // ---------------------------------------------------------------- dados do transcript

  applyTranscript(id: string, t: TranscriptSummary): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    let changed = false;
    const set = <K extends keyof AgentInfo>(k: K, v: AgentInfo[K] | undefined) => {
      if (JSON.stringify(info[k]) === JSON.stringify(v)) return;
      if (v === undefined) delete info[k];
      else info[k] = v;
      changed = true;
    };
    if (info.kind === 'main') set('title', t.title);
    set('tasks', t.tasks.map((x) => ({ ...x })));
    set('stats', { ...t.stats });
    set('model', t.model);
    set('effort', t.effort);
    set('gitBranch', t.gitBranch);
    set('origin', t.origin);
    set('permissionMode', t.permissionMode);
    if (info.kind === 'sub' && t.firstAt !== undefined && t.firstAt < info.startedAt) {
      info.startedAt = t.firstAt;
      changed = true;
    }
    if (t.lastAt !== undefined && t.lastAt > info.lastEventAt) {
      info.lastEventAt = t.lastAt;
      changed = true;
    }
    if (changed) this.markDirty();
  }

  /**
   * Registra uma atividade. `feed: false` = só histórico (ex.: releitura do fim de um transcript
   * antigo ao abrir uma sessão retomada — não é novidade para o feed ao vivo).
   */
  addActivity(id: string, activity: Activity, current: boolean, opts: { feed?: boolean; filler?: boolean } = {}): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    // "Concluiu" vindo do transcript substitui o que sintetizamos pela mudança de status.
    if (activity.kind === 'done' && rec.synthDone && activity.at - rec.synthDone.at < 60_000) {
      const synthId = rec.synthDone.id;
      const replaced: Activity = { ...activity, id: synthId };
      const swap = (list: Activity[]) => list.map((a) => (a.id === synthId ? replaced : a));
      info.recent = swap(info.recent);
      rec.history = swap(rec.history);
      if (info.activity?.id === synthId) info.activity = replaced;
      delete rec.synthDone;
      this.markDirty();
      return;
    }
    // Releitura de um transcript regravado: não duplica o que já está no histórico.
    if (info.recent.some((a) => a.id === activity.id)) return;
    if (activity.kind !== 'done') delete rec.synthDone;
    info.recent = [...info.recent, activity].slice(-RECENT_LIMIT);
    rec.history.push(activity);
    if (rec.history.length > HISTORY_LIMIT) rec.history.splice(0, rec.history.length - HISTORY_LIMIT);
    if (current || !info.activity) info.activity = activity;
    if (activity.at > info.lastEventAt) info.lastEventAt = activity.at;
    // Uma instrução nova começa um turno (base do "Concluiu em X").
    if (activity.kind === 'prompt') rec.turnStart = activity.at;
    // `filler` (só preenche o balão do personagem) nunca vai para o feed.
    if (!opts.filler) {
      // per-agent: o feed fala do personagem (nome gộp + título da tarefa); o clique abre o personagem
      const per = this.perAgent;
      const item: FeedItem = {
        id: activity.id,
        agentId: per ? this.charIdOf(info) : id,
        roomId: info.roomId,
        agentName: this.who(info),
        roomName: this.roomName(info.roomId),
        account: info.account,
        activity,
      };
      if (this.booting) this.bootFeed.push(item);
      else if (opts.feed !== false) this.pushFeed([item]);
    }
    this.markDirty();
  }

  /**
   * Atividades anteriores à janela lida no boot (do começo do transcript, lido em segundo plano):
   * entram só no histórico longo (GET /api/agents/:id), sem feed, sem mudar a atividade atual.
   */
  mergeHistory(id: string, older: readonly Activity[]): void {
    const rec = this.agents.get(id);
    if (!rec || !older.length) return;
    const seen = new Set(rec.history.map((a) => a.id));
    const add = older.filter((a) => !seen.has(a.id));
    if (!add.length) return;
    rec.history = [...add, ...rec.history].sort((a, b) => a.at - b.at).slice(-HISTORY_LIMIT);
  }

  // ---------------------------------------------------------------- pedidos de permissão (server/permissions)

  /**
   * Aviso de pedido de permissão (ou de pergunta do AskUserQuestion) vindo do hook; usa o dedupe do "precisa de
   * você" (o mesmo pedido, outro caminho).
   */
  noticePermission(id: string, what: string, kind: 'permission' | 'question' = 'permission'): void {
    const info = this.agents.get(id)?.info;
    if (!info) return;
    const room = this.roomName(info.roomId);
    const text = kind === 'question' ? tr('❓ {0} tem uma pergunta em {1}: {2}', [this.who(info), room, what]) : tr('🔐 {0} pede permissão em {1}: {2}', [this.who(info), room, what]);
    this.notice('wait', id, 'alert', text, info.roomId);
    this.markDirty();
  }

  /** Decisão para um pedido fictício do demo. true = o pedido era do demo (e foi respondido). */
  decideDemoPermission(requestId: string, d: PermissionDecision): boolean {
    if (!this.demo) return false;
    const now = this.now();
    if (!this.demo.decidePermission(requestId, d, now)) return false;
    this.demoSnap = this.demo.snapshot(now);
    this.markDirty();
    return true;
  }

  /** Pedido fictício do demo (já vem completo no snapshot). */
  demoPermission(requestId: string): PermissionRequestInfo | undefined {
    return this.demoSnap?.agents.find((a) => a.permission?.id === requestId)?.permission;
  }

  // ---------------------------------------------------------------- mensagens pelo escritório (server/messages)

  /** Agente fictício do demo (só existe no snapshot), para o registro de mensagens. */
  demoAgent(id: string): AgentInfo | undefined {
    return this.demoSnap?.agents.find((a) => a.id === id);
  }

  /** Entrega fictícia de uma mensagem a um agente do demo. false = ele já saiu (ou o demo foi desligado). */
  deliverDemoMessage(agentId: string, text: string): boolean {
    if (!this.demo) return false;
    const now = this.now();
    if (!this.demo.receiveMessage(agentId, text, now)) return false;
    this.demoSnap = this.demo.snapshot(now);
    this.markDirty();
    return true;
  }

  // ---------------------------------------------------------------- demonstração

  setDemo(enabled: boolean): void {
    if (enabled === this.isDemo()) return;
    const now = this.now();
    if (enabled) {
      this.demo = new DemoSimulator({ idPrefix: 'demo:' }, now);
      this.demoSnap = this.demo.snapshot(now);
    } else {
      this.demo = null;
      this.demoSnap = null;
    }
    this.recomputeRoomNames();
    this.markDirty();
  }

  // ---------------------------------------------------------------- personagem do projeto (editor)

  /** Escolhe nome e aparência do agente principal `id` e grava como o personagem da sala dele. */
  setCharacter(id: string, input: CharacterInput): CharacterResult {
    const rec = this.editable(id);
    if (!rec) return { result: 'not-found' };
    const info = rec.info;
    // Quem está saindo conta aqui: ao reabrir dentro do período de graça, ele volta com o nome dele.
    const conflict = this.nameConflict(input.name, id, info.roomId, true);
    if (conflict) return { result: 'conflict', message: conflict };
    const before = info.name;
    const parts = Object.keys(input.parts).length ? { ...input.parts } : undefined;
    // Outro principal da sala que estava com o personagem continua com o nome atual, agora guardado como o da sessão
    // dele: depois de um reinício, cada sessão volta quem era, e não com o personagem que esta salvou.
    for (const r of this.agents.values()) {
      const o = r.info;
      if (o.id === id || o.kind !== 'main' || o.roomId !== info.roomId || !o.custom) continue;
      this.deps.names.remember(o.sessionId, { name: o.name, look: o.look }, { seed: o.seed, parts: o.parts });
      delete o.custom;
    }
    this.deps.names.setCharacter(info.roomId, { name: input.name, look: info.look, seed: input.seed, ...(parts ? { parts } : {}), owner: info.sessionId });
    // O personagem também fica guardado na sessão: se outro agente da sala salvar depois, este não perde o visual.
    this.deps.names.remember(info.sessionId, { name: input.name, look: info.look }, { seed: input.seed, parts });
    info.name = input.name;
    info.seed = input.seed;
    if (parts) info.parts = parts;
    else delete info.parts;
    info.custom = true;
    const room = this.roomName(info.roomId);
    const text = before === input.name ? tr('✏️ {0} mudou de visual em {1}', [input.name, room]) : tr('✏️ {0} agora é {1} em {2}', [before, input.name, room]);
    this.notice('character', id, 'info', text, info.roomId, { dedupeMs: 0 });
    this.markDirty();
    return { result: 'ok' };
  }

  /**
   * "Voltar ao sorteio": o agente volta ao nome da sessão e à seed do id; a sala só perde o personagem se ele for desta
   * sessão (o que outra sessão da sala salvou depois continua dela).
   */
  resetCharacter(id: string): 'ok' | 'not-found' {
    const rec = this.editable(id);
    if (!rec) return 'not-found';
    const info = rec.info;
    const owner = this.deps.names.character(info.roomId)?.owner;
    if (owner === undefined || owner === info.sessionId) this.deps.names.clearCharacter(info.roomId);
    if (info.custom) {
      // O personagem salvo também ficou na sessão: esquece para o sorteio valer de novo.
      this.deps.names.forget(info.sessionId);
      const person = this.deps.names.assign(info.sessionId, this.takenNames(id), this.deps.layout?.hasRoles ? (this.deps.layout.namePool(info.roomId) ?? []) : undefined);
      info.name = person.name;
      info.look = person.look;
      info.seed = hash32(id);
      this.deps.names.setAppearance(info.sessionId, { seed: info.seed });
      delete info.parts;
      delete info.custom;
    }
    this.markDirty();
    return 'ok';
  }

  /** Agente principal real e presente (nem subagente, nem demo, nem saindo). */
  private editable(id: string): AgentRecord | undefined {
    const rec = this.agents.get(id);
    return rec && rec.info.kind === 'main' && rec.removeAt === undefined ? rec : undefined;
  }

  /**
   * Personagem escolhido para a sala, se o nome dele estiver livre; quem o recebe vira a dona. Quem está saindo não
   * conta: costuma ser a mesma sessão reaberta (pid novo) dentro do período de graça. Uma sessão que não é a dona e já
   * tem nome guardado mantém o dela: depois de um reinício, a ordem de chegada não troca identidades nem muda o
   * personagem de uma sessão no meio dela.
   */
  private roomCharacter(roomId: string, id: string, sessionId: string): StoredCharacter | undefined {
    const c = this.deps.names.character(roomId);
    if (!c) return undefined;
    if (this.deps.layout?.hasRoles && isDefaultPoolName(c.name)) return undefined;
    if (c.owner !== undefined && c.owner !== sessionId && this.deps.names.get(sessionId)) return undefined;
    if (this.nameConflict(c.name, id, roomId)) return undefined;
    this.deps.names.claimCharacter(roomId, sessionId);
    return c;
  }

  /**
   * Por que `name` não pode ser o personagem de `id` na sala `roomId` (undefined = pode). Quem está saindo só conta com
   * `leaving`: na chegada costuma ser a mesma sessão reaberta; no editor, é alguém que pode voltar com esse nome.
   */
  private nameConflict(name: string, id: string, roomId: string, leaving = false): string | undefined {
    const key = nameKey(name);
    for (const r of this.agents.values()) {
      if (r.info.id === id || (r.removeAt !== undefined && !leaving) || nameKey(r.info.name) !== key) continue;
      return tr('{0} já está no escritório em {1}', [r.info.name, this.roomName(r.info.roomId)]);
    }
    for (const a of this.demoSnap?.agents ?? []) {
      if (nameKey(a.name) === key) return tr('{0} já está no escritório em {1}', [a.name, this.roomName(a.roomId)]);
    }
    for (const [n, room] of this.deps.names.reservedNames(roomId)) {
      if (nameKey(n) === key) return tr('{0} já é o personagem de {1}', [n, this.roomName(room)]);
    }
    return undefined;
  }

  // ---------------------------------------------------------------- relógio

  /** Avança o demo e remove quem já cumpriu o período de graça. Chamar a cada ~250 ms. */
  tick(): void {
    const now = this.now();
    if (this.demo) {
      const r = this.demo.tick(now);
      if (r.changed) {
        this.demoSnap = this.demo.snapshot(now);
        this.recomputeRoomNames();
        this.dirty = true;
      }
      if (r.feed.length) this.pushFeed(r.feed);
      this.pendingNotices.push(...r.notices);
      if (r.changed || r.feed.length || r.notices.length) this.markDirty();
    }
    if (this.bossBusyUntil && now >= this.bossBusyUntil) {
      this.bossBusyUntil = 0;
      this.markDirty();
    }
    let removed = false;
    for (const [id, rec] of this.agents) {
      if (rec.removeAt !== undefined && now >= rec.removeAt) {
        this.agents.delete(id);
        this.retire(rec, now);
        removed = true;
      }
    }
    if (this.syncRest(now)) this.markDirty();
    // festa acabou / alarme expirou: o snapshot sai sem o efeito
    if (this.effects.prune(now)) this.markDirty();
    if (removed) {
      this.dropEmptyRooms();
      this.markDirty();
    }
  }

  /** Fecha uma revisão: devolve o snapshot (novo, se algo mudou), o feed e os avisos pendentes. */
  commit(): CommitResult {
    const feed = this.pendingFeed;
    const notices = this.pendingNotices;
    this.pendingFeed = [];
    this.pendingNotices = [];
    if (!this.dirty && this.last) return { snapshot: this.last, changed: false, feed, notices };
    this.rev++;
    this.dirty = false;
    this.last = this.build();
    return { snapshot: this.last, changed: true, feed, notices };
  }

  // ---------------------------------------------------------------- resort / layoff

  private zoneOfRec(rec: AgentRecord, retired: boolean, now: number): RestZone | null {
    const lc = this.deps.layout?.lifecycle;
    if (!lc) return null;
    const i = rec.info;
    return restZoneOf(lc, { kind: i.kind, retired, idle: i.status === 'idle', lastActiveAt: i.lastEventAt }, now);
  }

  /** Quem saiu do escritório (principal encerrado ou subagente que entregou) vira personagem do resort. */
  private retire(rec: AgentRecord, now: number): void {
    const lc = this.deps.layout?.lifecycle;
    if (!lc && !this.perAgent) return;
    const info = rec.info;
    // per-agent: toda tarefa terminada continua listada no personagem (até o teto de histórico)
    if (info.kind === 'sub' && !rec.delivered && !this.perAgent) return;
    if (this.perAgent && info.kind === 'sub') {
      rec.callerId ??= info.parentId;
      const caller = rec.callerId ? (this.agents.get(rec.callerId) ?? this.retired.get(rec.callerId)) : undefined;
      if (caller?.info.title) rec.callerTitle = caller.info.title;
    }
    info.status = 'idle';
    info.statusSince = now;
    delete info.waitingFor;
    delete info.shells;
    delete info.activity;
    delete info.parentId;
    info.recent = info.recent.slice(-3);
    delete rec.removeAt;
    if (info.kind === 'sub' && !this.perAgent && lc) rec.restUntil = now + lc.subagentResortHours * HOUR_MS;
    rec.history = [];
    this.retired.set(info.id, rec);
    this.capRetired();
  }

  private capRetired(): void {
    if (this.retired.size <= LIFECYCLE_HISTORY_MAX) return;
    const old = [...this.retired.values()].sort((a, b) => a.info.lastEventAt - b.info.lastEventAt);
    for (const r of old.slice(0, this.retired.size - LIFECYCLE_HISTORY_MAX)) {
      this.retired.delete(r.info.id);
      this.restZones.delete(r.info.id);
    }
  }

  /** A sessão voltou (mesmo id ou mesma sessão noutro processo): sai do resort/layoff. */
  private unretire(id: string, sessionId: string): void {
    for (const [k, r] of this.retired) {
      if (k === id || (r.info.kind === 'main' && r.info.sessionId === sessionId)) {
        this.retired.delete(k);
        this.restZones.delete(k);
      }
    }
  }

  /**
   * Sessão antiga (transcript de dias atrás) que entra direto no resort/layoff no boot. Só metadados; sem aviso.
   * Ignora a que já está aberta ou já listada.
   */
  addRetired(p: { id: string; account: string; sessionId: string; cwd?: string; title?: string; lastAt: number; startedAt?: number }): boolean {
    const layout = this.deps.layout;
    const lc = layout?.lifecycle;
    if (!layout || !lc || this.retired.size >= LIFECYCLE_HISTORY_MAX) return false;
    for (const r of this.agents.values()) if (r.info.kind === 'main' && r.info.sessionId === p.sessionId) return false;
    for (const r of this.retired.values()) if (r.info.sessionId === p.sessionId) return false;
    const person = this.perAgent ? this.sessionPerson('lead') : this.deps.names.assign(p.sessionId, this.takenNames(undefined, p.sessionId), layout.namePool(RESORT_ROOM) ?? []);
    const info: AgentInfo = {
      id: p.id,
      kind: 'main',
      roomId: RESORT_ROOM,
      name: person.name,
      look: person.look,
      role: 'Agente principal',
      roleLabel: layout.leadLabel,
      sessionId: p.sessionId,
      account: p.account,
      status: 'idle',
      recent: [],
      tasks: [],
      startedAt: p.startedAt ?? p.lastAt,
      lastEventAt: p.lastAt,
      statusSince: p.lastAt,
      stats: zeroStats(),
      seed: hash32(p.id),
    };
    if (p.title) info.title = p.title;
    const rec: AgentRecord = { info, history: [], ...(p.cwd ? { cwd: p.cwd } : {}) };
    const repo = p.cwd ? layout.repoOfCwd(p.cwd) : undefined;
    if (repo) rec.ownRepo = repo;
    this.applyRepo(rec);
    this.retired.set(p.id, rec);
    const z = this.zoneOfRec(rec, true, this.now());
    if (z) this.restZones.set(p.id, z);
    this.markDirty();
    return true;
  }

  /** Quantos estão no resort/layoff (para testes e painéis). */
  restCount(): number {
    return this.retired.size;
  }

  /**
   * Relógio do descanso: sobe de zona (resort -> layoff) com o tempo, volta à sala do papel quando o principal
   * trabalha de novo, expira subagentes e avisa (feed + aviso) a cada mudança. True = o snapshot mudou.
   */
  private syncRest(now: number): boolean {
    const lc = this.deps.layout?.lifecycle;
    if (!lc) return false;
    if (this.perAgent) return this.syncCharRest(now);
    let changed = false;
    const seen = new Set<string>();
    const visit = (rec: AgentRecord, retired: boolean) => {
      const id = rec.info.id;
      seen.add(id);
      const zone = this.zoneOfRec(rec, retired, now);
      const prev = this.restZones.get(id);
      if (zone === (prev ?? null)) return;
      if (zone) this.restZones.set(id, zone);
      else this.restZones.delete(id);
      changed = true;
      if (zone) this.announceRest(rec, zone, now);
    };
    for (const rec of this.agents.values()) if (rec.removeAt === undefined) visit(rec, false);
    for (const [id, rec] of [...this.retired]) {
      if (rec.restUntil !== undefined && now >= rec.restUntil) {
        this.retired.delete(id);
        this.restZones.delete(id);
        changed = true;
        continue;
      }
      visit(rec, true);
    }
    for (const id of [...this.restZones.keys()]) if (!seen.has(id) && !this.retired.has(id)) this.restZones.delete(id);
    return changed;
  }

  /**
   * per-agent: o ciclo de descanso é do PERSONAGEM (tipo de agente), não da sessão: sem tarefa rodando há `resortAfterIdleHours`
   * (um só limiar, também para subagentes) vai ao resort; sem uso há `layoffAfterDays`, ao layoff; tarefa nova o traz de volta.
   */
  private syncCharRest(now: number): boolean {
    const layout = this.deps.layout!;
    const state = new Map<string, { running: number; last: number }>();
    const visit = (info: AgentInfo, retired: boolean) => {
      const key = layout.agentKeyOf(info.kind, info.role, info.provider);
      const st = state.get(key) ?? { running: 0, last: 0 };
      const t = taskStatusOf(info, retired);
      if (t === 'working' || t === 'waiting') st.running++;
      st.last = Math.max(st.last, info.lastEventAt);
      state.set(key, st);
    };
    for (const rec of this.agents.values()) visit(rec.info, false);
    for (const rec of this.retired.values()) visit(rec.info, true);
    for (const [k, at] of this.lastUse) if (!state.has(k)) state.set(k, { running: 0, last: at });
    for (const [k, st] of state) if (st.last > (this.lastUse.get(k) ?? 0)) this.lastUse.set(k, st.last);
    const names = agentNames(layout, [...state.keys()].sort());
    let changed = false;
    for (const [key, st] of state) {
      const id = characterId(key);
      const zone = characterZone(layout, st.running, Math.max(st.last, this.lastUse.get(key) ?? 0), now);
      const prev = this.restZones.get(id);
      if (zone === (prev ?? null)) {
        this.charSeen.add(id);
        continue;
      }
      if (zone) this.restZones.set(id, zone);
      else this.restZones.delete(id);
      changed = true;
      const known = this.charSeen.has(id);
      this.charSeen.add(id);
      if (zone && known) this.announceRest({ id, name: names.get(key) ?? key, account: '', lastEventAt: Math.max(st.last, this.lastUse.get(key) ?? 0) }, zone, now);
    }
    return changed;
  }

  private announceRest(rec: AgentRecord | { id: string; name: string; account: string; lastEventAt: number }, zone: RestZone, now: number): void {
    if (this.booting) return;
    const info = 'info' in rec ? rec.info : rec;
    const roomId = zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM;
    const days = Math.max(1, Math.floor((now - info.lastEventAt) / DAY_MS));
    const text = zone === 'layoff' ? tr('{0} foi demitido 📦 após {1} dias de descanso', [info.name, String(days)]) : tr('{0} foi para o resort 🏖', [info.name]);
    this.notice('leave', info.id, 'info', text, roomId, { dedupeKey: `${info.id}|rest|${zone}`, dedupeMs: 60_000 });
    const act: Activity = { id: `${info.id}#rest:${zone}:${++this.seq}`, at: now, kind: 'respond', icon: zone === 'layoff' ? '📦' : '🏖', text };
    this.pushFeed([{ id: act.id, agentId: info.id, roomId, agentName: info.name, roomName: this.roomName(roomId), account: info.account, activity: act }]);
  }

  /** Cópia do agente já com a sala/etiqueta de descanso (sem a regra do limite). */
  private restView(rec: AgentRecord, now: number): AgentInfo {
    const a = cloneAgent(rec.info);
    const zone = this.zoneOfRec(rec, this.retired.has(rec.info.id), now);
    if (zone) {
      a.roomId = zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM;
      a.rest = { zone, since: rec.info.lastEventAt };
    }
    return a;
  }

  /**
   * Põe no resort/layoff quem está de descanso (principais ociosos há tempo, encerrados, subagentes entregues) e
   * aplica o limite de cada zona: os mais recentes aparecem no mundo, o resto fica `hidden` e vira "+N" na sala.
   * Muda `live` no lugar; devolve os agentes que só existem no descanso.
   */
  private applyRest(live: AgentInfo[], rooms: RoomInfo[], now: number): AgentInfo[] {
    const lc = this.deps.layout?.lifecycle;
    if (!lc) return [];
    const out: AgentInfo[] = [];
    for (const a of live) {
      const rec = this.agents.get(a.id);
      const zone = rec && rec.removeAt === undefined ? this.zoneOfRec(rec, false, now) : null;
      if (!zone) continue;
      a.roomId = zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM;
      a.rest = { zone, since: a.lastEventAt };
    }
    for (const rec of this.retired.values()) out.push(this.restView(rec, now));
    const byZone: Record<RestZone, AgentInfo[]> = { resort: [], layoff: [] };
    for (const a of [...live, ...out]) if (a.rest) byZone[a.rest.zone].push(a);
    for (const zone of ['resort', 'layoff'] as const) {
      const max = zone === 'layoff' ? lc.layoffMax : lc.resortMax;
      const list = byZone[zone].sort((x, y) => y.rest!.since - x.rest!.since);
      list.slice(max).forEach((a) => (a.rest!.hidden = true));
      const more = Math.max(0, list.length - max);
      const room = rooms.find((r) => r.id === (zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM));
      if (room && more) room.more = more;
    }
    return out;
  }

  // ---------------------------------------------------------------- internos

  private build(): OfficeSnapshot {
    const now = this.now();
    const entries = new Map(this.rooms);
    for (const r of this.demoSnap?.rooms ?? []) entries.set(r.id, { path: r.path, createdAt: r.createdAt });
    const layout = this.deps.layout;
    this.slots.sync(entries.keys(), now);
    const rooms: RoomInfo[] = [...entries]
      .map(([id, r]) => ({
        id,
        name: this.roomName(id),
        path: r.path,
        slot: this.slots.slotOf(id) ?? 0,
        seed: hash32(id),
        createdAt: r.createdAt,
        ...(this.fixedRoomIds.has(id) ? { fixed: true, ...(layout?.styleOf(id) ? { style: layout.styleOf(id) } : {}) } : {}),
      }))
      .sort((a, b) => a.slot - b.slot);
    // festa/alarme (eventos do GitHub): das salas reais ou do demo
    for (const room of rooms) {
      const effect = this.effects.get(room.id, now) ?? this.demoSnap?.rooms.find((r) => r.id === room.id)?.effect;
      if (effect) room.effect = { ...effect };
    }
    const perms = this.deps.permissions?.();
    const boss = this.bossInfo(now);
    const real = [...this.agents.values()].map((r) => applyPermission(cloneAgent(r.info), perms?.get(r.info.id)));
    const per = this.perAgent;
    const resting = per ? [] : this.applyRest(real, rooms, now);
    const reach = this.deps.messages?.();
    // Mensagens pelo escritório: principais presentes cuja sessão está com o plugin conectado. No demo quem decide é
    // o simulador; com o recurso desligado, ninguém recebe.
    for (const a of real) if (reach?.has(a.id) && a.kind === 'main' && a.status !== 'offline' && a.status !== 'done') a.canMessage = true;
    const demoAgents = (this.demoSnap?.agents ?? []).map((a) => {
      if (reach || !a.canMessage) return a;
      const { canMessage: _off, ...rest } = a;
      return rest;
    });
    const trim = (a: AgentInfo): AgentInfo => (a.recent.length > SNAPSHOT_RECENT ? { ...a, recent: a.recent.slice(-SNAPSHOT_RECENT) } : a);
    const sessions = new Map<string, number>();
    for (const a of real) if (a.kind === 'main' && a.status !== 'offline') sessions.set(a.account, (sessions.get(a.account) ?? 0) + 1);
    const ptys = this.deps.ptys?.();
    // per-agent: `agents` só leva os personagens (aggregate); as sessões vão em `sessions` (uma por tarefa exibida)
    let sessionList: AgentInfo[] | undefined;
    let characters: AgentInfo[] = [];
    if (per) {
      const layout = this.deps.layout!;
      const live = [...this.agents.values()];
      const views: SessionView[] = [
        ...live.map((r, i) => this.sessionView(real[i], false, r)),
        ...[...this.retired.values()].map((r) => this.sessionView(cloneAgent(r.info), true, r)),
      ];
      const agg = aggregateAgents({
        now,
        layout,
        sessions: views,
        lastUse: this.lastUse,
        assignName: (key, used, pool) => this.deps.names.assign(key, used, pool),
        dayStart: dayStartOf(now),
      });
      characters = agg.characters;
      // pasta real de cada sessão (a sala é a do papel): o Chat agrupa por projeto com ela
      sessionList = agg.sessions.map((x) => { const c = this.agentCwd(x.id); return trim(c ? { ...x, cwd: c } : x); });
      for (const zone of ['resort', 'layoff'] as const) {
        const room = rooms.find((r) => r.id === (zone === 'layoff' ? LAYOFF_ROOM : RESORT_ROOM));
        if (room && agg.more[zone]) room.more = agg.more[zone];
      }
    }
    return {
      rev: this.rev,
      serverTime: now,
      rooms,
      agents: [...(boss ? [boss] : []), ...(per ? characters : [...real, ...resting]), ...demoAgents].map(trim),
      ...(sessionList ? { sessions: sessionList } : {}),
      accounts: [...this.deps.accounts(sessions), ...(this.demoSnap?.accounts ?? [])],
      ...(ptys ? { ptys: ptys.list } : {}),
      meta: {
        demo: this.isDemo(),
        sources: this.deps.sources(),
        startedAt: this.deps.startedAt,
        version: this.deps.version,
        build: this.deps.build?.(),
        ...(layout ? { office: { ...(layout.officeName ? { name: layout.officeName } : {}), zones: layout.zoneNames, ...(layout.core ? { core: layout.core } : {}), ...(per ? { agentMode: 'per-agent' as const } : {}) } } : {}),
        terminal: this.deps.terminal === true,
        messages: this.deps.messages !== undefined,
        ...(ptys ? { pty: ptys.status } : {}),
        updates: this.deps.updates?.(),
        ...(this.deps.world ? { world: this.deps.world() } : {}),
      },
    };
  }

  /** Sessão (viva ou do histórico) como entrada do aggregate per-agent, com quem a chamou. */
  private sessionView(info: AgentInfo, retired: boolean, rec: AgentRecord): SessionView {
    if (retired) info.status = 'done';
    const callerId = info.parentId ?? rec.callerId;
    const caller = callerId ? (this.agents.get(callerId) ?? this.retired.get(callerId)) : undefined;
    const callerTitle = caller?.info.title ?? rec.callerTitle;
    return { info, retired, ...(info.kind === 'sub' && callerId ? { callerId } : {}), ...(info.kind === 'sub' && callerTitle ? { callerTitle } : {}) };
  }

  /**
   * Nomes que o sorteio não pode dar: os de quem está no escritório (menos `exceptId` e os agentes principais da sessão
   * `exceptSession`) e os escolhidos para as salas.
   */
  private takenNames(exceptId?: string, exceptSession?: string): Set<string> {
    const used = new NameSet();
    for (const r of this.agents.values()) {
      if (r.info.id === exceptId || (exceptSession && r.info.kind === 'main' && r.info.sessionId === exceptSession)) continue;
      used.add(r.info.name);
    }
    for (const r of this.retired.values()) if (r.info.sessionId !== exceptSession) used.add(r.info.name);
    for (const a of this.demoSnap?.agents ?? []) used.add(a.name);
    // O personagem de uma sala não é "ocupado" para a sessão dona dele (ex.: a sessão que o salvou num worktree e
    // voltou para a pasta principal): sem isso, ela perdia o próprio nome no reinício.
    for (const n of this.deps.names.reservedNames(undefined, exceptSession).keys()) used.add(n);
    return used;
  }

  private descendants(id: string): AgentRecord[] {
    const out: AgentRecord[] = [];
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const rec of this.agents.values()) {
        if (rec.info.parentId === cur) {
          out.push(rec);
          queue.push(rec.info.id);
        }
      }
    }
    return out;
  }

  private ensureRoom(roomId: string, now: number): void {
    if (this.rooms.has(roomId)) return;
    this.rooms.set(roomId, { path: roomId, createdAt: now });
    this.recomputeRoomNames();
    this.notice('room', roomId, 'info', tr('🏗️ Nova sala: {0}', [this.roomName(roomId)]), roomId);
  }

  private recomputeRoomNames(): void {
    const paths = new Map([...this.rooms].filter(([id]) => !this.fixedRoomIds.has(id)).map(([id, r]) => [id, r.path]));
    for (const r of this.demoSnap?.rooms ?? []) paths.set(r.id, r.path);
    this.roomNames = roomDisplayNames(paths);
    for (const f of this.deps.layout?.fixedRooms() ?? []) this.roomNames.set(f.id, this.deps.roomAlias?.(f.id) || f.name);
    for (const [id, path] of paths) {
      const alias = this.deps.roomAlias?.(path);
      if (alias) this.roomNames.set(id, alias);
    }
  }

  /** Um nome de sala mudou (renomear): recalcula e transmite. */
  refreshRoomNames(): void {
    this.recomputeRoomNames();
    this.markDirty();
  }

  private pushFeed(items: FeedItem[]): void {
    this.pendingFeed.push(...items);
    this.feed.push(...items);
    if (this.feed.length > FEED_LIMIT) this.feed.splice(0, this.feed.length - FEED_LIMIT);
  }

  private notice(
    kind: NoticeKind,
    key: string,
    level: NoticeLevel,
    text: string,
    roomId?: string,
    opts: { dedupeKey?: string; dedupeMs?: number } = {},
  ): void {
    if (this.booting) return;
    const now = this.now();
    const k = opts.dedupeKey ?? `${key}|${kind}`;
    const window = opts.dedupeMs ?? NOTICE_DEDUPE_MS;
    const last = this.noticeAt.get(k);
    if (last !== undefined && now - last < window) return;
    this.noticeAt.set(k, now);
    if (this.noticeAt.size > 2_000) {
      // Só esquece o que já passou da janela mais longa (a do aviso de shell).
      for (const [nk, t] of this.noticeAt) if (now - t > Math.max(NOTICE_DEDUPE_MS, SHELL_NOTICE_DEDUPE_MS)) this.noticeAt.delete(nk);
    }
    const n: Notice = { id: `n-${now.toString(36)}-${++this.seq}`, level, text, at: now };
    if (kind !== 'room') n.agentId = key;
    if (roomId) n.roomId = roomId;
    this.pendingNotices.push(n);
  }
}

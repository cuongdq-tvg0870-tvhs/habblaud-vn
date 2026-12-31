// Arquivos de subagentes de uma sessão:
//   <projeto>/<sessionId>/subagents/agent-<agentId>.jsonl (+ .meta.json)
//   <projeto>/<sessionId>/subagents/workflows/<runId>/agent-<agentId>.jsonl (+ .meta.json, journal.jsonl)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tr } from '../../shared/i18n';

export interface SubagentFile {
  agentId: string;
  path: string;
  metaPath: string;
  /** Execução de workflow dona do subagente (pasta subagents/workflows/<runId>/). */
  runId?: string;
}

export interface SubagentMeta {
  agentType?: string;
  description?: string;
  toolUseId?: string;
  spawnDepth?: number;
  requestShape?: string;
  workflowPhase?: string;
  /** Modelo pedido na chamada (alias como "haiku" ou id completo). */
  model?: string;
}

/** Sem escrita há 5 s depois de um end_turn: concluiu. */
export const END_TURN_QUIET_MS = 5_000;
/** Sem escrita há 120 s: concluiu (ou travou). */
export const IDLE_TIMEOUT_MS = 120_000;
/** Com uma ferramenta em andamento (ex.: comando longo), espera mais antes de desistir. */
export const PENDING_TOOL_TIMEOUT_MS = 600_000;
/** No boot, só entram subagentes escritos nos últimos 90 s. */
export const BOOT_RECENT_MS = 90_000;

const AGENT_FILE = /^agent-([\w-]+)\.jsonl$/;

/** Pasta de dados da sessão (irmã do transcript <sessionId>.jsonl). */
export function sessionDirOf(transcriptPath: string): string {
  return transcriptPath.replace(/\.jsonl$/, '');
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

export function listSubagentFiles(sessionDir: string): SubagentFile[] {
  const out: SubagentFile[] = [];
  const base = join(sessionDir, 'subagents');
  const collect = (dir: string, runId?: string) => {
    for (const name of listDir(dir)) {
      const m = AGENT_FILE.exec(name);
      if (!m) continue;
      const file: SubagentFile = { agentId: m[1], path: join(dir, name), metaPath: join(dir, `agent-${m[1]}.meta.json`) };
      if (runId) file.runId = runId;
      out.push(file);
    }
  };
  collect(base);
  for (const runId of listDir(join(base, 'workflows'))) collect(join(base, 'workflows', runId), runId);
  return out;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

export function parseSubagentMeta(raw: string): SubagentMeta | undefined {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    if (!j || typeof j !== 'object') return undefined;
    const meta: SubagentMeta = {};
    const agentType = str(j.agentType);
    const description = str(j.description);
    const toolUseId = str(j.toolUseId);
    const requestShape = str(j.requestShape);
    const workflowPhase = str(j.workflowPhase);
    if (agentType) meta.agentType = agentType;
    if (description) meta.description = description;
    if (toolUseId) meta.toolUseId = toolUseId;
    if (typeof j.spawnDepth === 'number') meta.spawnDepth = j.spawnDepth;
    if (requestShape) meta.requestShape = requestShape;
    if (workflowPhase) meta.workflowPhase = workflowPhase;
    const model = str(j.model);
    if (model) meta.model = model;
    return meta;
  } catch {
    return undefined;
  }
}

export function readSubagentMeta(metaPath: string): SubagentMeta | undefined {
  try {
    return parseSubagentMeta(readFileSync(metaPath, 'utf8'));
  } catch {
    return undefined;
  }
}

export interface JournalAgent {
  label?: string;
  done: boolean;
}

const JOURNAL_DONE = /^(completed?|finished|done|failed|errored|error|killed|cancell?ed|stopped|succeeded|result)$/i;

/** journal.jsonl de um workflow: rótulo de cada agente e quais já terminaram. */
export function parseJournal(text: string): Map<string, JournalAgent> {
  const out = new Map<string, JournalAgent>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const agentId = str(j.agentId);
    const type = str(j.type);
    if (!agentId || !type) continue;
    const cur = out.get(agentId) ?? { done: false };
    const label = str(j.label);
    if (label) cur.label = label;
    if (JOURNAL_DONE.test(type)) cur.done = true;
    out.set(agentId, cur);
  }
  return out;
}

/** Papel exibido para o subagente. */
export function subagentRole(meta: SubagentMeta | undefined, spawnType?: string): string {
  const t = meta?.agentType ?? spawnType;
  if (!t) return tr('Subagente');
  if (t === 'workflow-subagent') return 'Workflow';
  return t;
}

export interface IdleCheck {
  now: number;
  lastWriteAt: number;
  /** A última mensagem do subagente terminou com end_turn. */
  ended: boolean;
  /** Há ferramenta chamada sem resultado ainda. */
  pendingTool: boolean;
}

/** Conclusão por inatividade: end_turn + 5 s de silêncio, ou silêncio prolongado. */
export function concludedByIdle(c: IdleCheck): boolean {
  const quiet = c.now - c.lastWriteAt;
  if (c.ended && !c.pendingTool && quiet >= END_TURN_QUIET_MS) return true;
  return quiet >= (c.pendingTool ? PENDING_TOOL_TIMEOUT_MS : IDLE_TIMEOUT_MS);
}

export interface AgentDefinition {
  model?: string;
  effort?: string;
}

const EFFORT_RE = /^[a-z]{2,12}$/i;

/** Lê `model`/`effort` do frontmatter de uma definição de agente (.md). */
export function parseAgentFrontmatter(raw: string): AgentDefinition | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!m) return undefined;
  const out: AgentDefinition = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(model|effort)\s*:\s*["']?([^"'#\s][^"'#]*?)["']?\s*(?:#.*)?$/.exec(line);
    if (!kv) continue;
    if (kv[1] === 'model') out.model = kv[2].slice(0, 80);
    else if (EFFORT_RE.test(kv[2])) out.effort = kv[2].toLowerCase();
  }
  return out.model || out.effort ? out : undefined;
}

/** Definição do agente `agentType` em alguma das pastas `agents/` (projeto primeiro, depois a da conta). */
export function readAgentDefinition(agentType: string | undefined, agentDirs: string[]): AgentDefinition | undefined {
  if (!agentType || !/^[\w.-]{1,80}$/.test(agentType)) return undefined;
  for (const dir of agentDirs) {
    try {
      const def = parseAgentFrontmatter(readFileSync(join(dir, `${agentType}.md`), 'utf8'));
      if (def) return def;
    } catch {
      /* sem definição nessa pasta */
    }
  }
  return undefined;
}

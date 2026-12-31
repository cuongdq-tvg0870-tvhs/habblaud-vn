// "Meu dia" > "Por agente": tokens, chamadas e tempo de cada agente (lead ou subagent_type) a partir dos
// transcripts do Claude Code: <conta>/projects/<projeto>/<sessão>.jsonl (agente principal) e
// <sessão>/subagents/agent-*.jsonl (+ .meta.json com o agentType; também em subagents/workflows/<run>/).
// Só lê as contas montadas como somente leitura. Leitura incremental: cada arquivo guarda o offset já lido e
// baldes de 1 hora (UTC), então uma consulta só relê o que cresceu (mtime/tamanho); o resultado também fica em
// cache por alguns segundos. Limite de arquivos por consulta; só entram arquivos tocados dentro da janela.
// Sem custo em dinheiro (o transcript não traz). Falha de leitura de um arquivo não derruba a consulta.
import { closeSync, openSync, readSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays, dayStart, HOUR_MS } from '../../shared/daystats';
import { sortAgentRows, type AgentUsageRange, type AgentUsageResponse, type AgentUsageRow } from '../../shared/agent-usage';
import { parseSubagentMeta } from '../sources/subagents';

/** Intervalo entre mensagens acima disto não conta como tempo ativo. */
export const ACTIVE_GAP_MS = 5 * 60_000;
export const MAX_FILES = 4_000;
const CACHE_MS = 15_000;
const LISTING_MS = 20_000;
const CHUNK = 4 * 1024 * 1024;

interface Bucket {
  tin: number;
  cr: number;
  out: number;
  ms: number;
}

interface FileState {
  path: string;
  key: string;
  mtimeMs: number;
  size: number;
  offset: number;
  lastTs: number;
  hours: Map<number, Bucket>;
  models: Map<string, number>;
  /** Últimas mensagens vistas (linhas da mesma mensagem repetem o uso): conta só o acréscimo. */
  seen: Map<string, { tin: number; cr: number; out: number }>;
}

interface Listed {
  path: string;
  mtimeMs: number;
  size: number;
  /** "lead" ou o caminho do meta (lido uma vez). */
  sub: boolean;
  metaPath?: string;
}

export interface AgentUsageDeps {
  /** Pastas de config das contas do Claude Code (cada uma com projects/). */
  dirs: () => readonly string[];
  /** Nome de exibição de um agente (lead/subagent_type). */
  labelOf: (key: string) => string;
  /** Agentes declarados com nome exato em activeAgents. */
  declared: () => readonly string[];
  now?: () => number;
  maxFiles?: number;
}

const hourOf = (t: number) => Math.floor(t / HOUR_MS) * HOUR_MS;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export class AgentUsageService {
  private readonly now: () => number;
  private readonly files = new Map<string, FileState>();
  private readonly types = new Map<string, string>();
  private listing: { at: number; list: Listed[]; truncated: boolean } | null = null;
  private readonly cache = new Map<string, { at: number; value: AgentUsageResponse }>();
  private readonly pending = new Map<string, Promise<AgentUsageResponse>>();

  constructor(private readonly deps: AgentUsageDeps) {
    this.now = deps.now ?? Date.now;
  }

  query(day: string, tz: string, days: AgentUsageRange): Promise<AgentUsageResponse> {
    const k = `${day}|${tz}|${days}`;
    const hit = this.cache.get(k);
    if (hit && this.now() - hit.at < CACHE_MS) return Promise.resolve(hit.value);
    const running = this.pending.get(k);
    if (running) return running;
    const p = this.compute(day, tz, days)
      .then((value) => {
        this.cache.set(k, { at: this.now(), value });
        if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value as string);
        return value;
      })
      .finally(() => this.pending.delete(k));
    this.pending.set(k, p);
    return p;
  }

  private async compute(day: string, tz: string, days: AgentUsageRange): Promise<AgentUsageResponse> {
    const from = dayStart(addDays(day, -(days - 1)), tz);
    const to = dayStart(addDays(day, 1), tz);
    const { list, truncated } = await this.list(from);
    type Acc = { calls: number; tin: number; cr: number; out: number; ms: number; models: Map<string, number> };
    const acc = new Map<string, Acc>();
    for (const f of list) {
      if (f.mtimeMs < from) continue;
      const st = await this.refresh(f);
      if (!st) continue;
      let used = false;
      const a: Acc = acc.get(st.key) ?? { calls: 0, tin: 0, cr: 0, out: 0, ms: 0, models: new Map() };
      for (const [h, b] of st.hours) {
        // pelo meio da hora, como o resto das estatísticas do dia (fusos de meia hora)
        const mid = h + HOUR_MS / 2;
        if (mid < from || mid >= to) continue;
        if (!b.tin && !b.cr && !b.out && !b.ms) continue;
        used = true;
        a.tin += b.tin;
        a.cr += b.cr;
        a.out += b.out;
        a.ms += b.ms;
      }
      if (!used) continue;
      a.calls++;
      for (const [m, n] of st.models) a.models.set(m, (a.models.get(m) ?? 0) + n);
      acc.set(st.key, a);
    }
    const grand = [...acc.values()].reduce((n, a) => n + a.tin + a.cr + a.out, 0);
    const rows: AgentUsageRow[] = [...acc].map(([key, a]) => {
      const total = a.tin + a.cr + a.out;
      const model = [...a.models].sort((x, y) => y[1] - x[1])[0]?.[0];
      const row: AgentUsageRow = {
        key,
        label: this.deps.labelOf(key),
        calls: a.calls,
        tokensIn: a.tin,
        cacheRead: a.cr,
        tokensOut: a.out,
        total,
        ms: a.ms,
        share: grand > 0 ? Math.round((total / grand) * 1000) / 10 : 0,
        avgPerCall: a.calls ? Math.round(total / a.calls) : 0,
      };
      if (model) row.model = model;
      return row;
    });
    const unused = this.deps
      .declared()
      .filter((k) => !acc.has(k))
      .map((key) => ({ key, label: this.deps.labelOf(key) }));
    return {
      day,
      days,
      tz,
      rows: sortAgentRows(rows, 'total'),
      unused,
      total: grand,
      totalMs: [...acc.values()].reduce((n, a) => n + a.ms, 0),
      truncated,
      serverTime: this.now(),
    };
  }

  // ---------------------------------------------------------------- arquivos

  /** Transcripts das contas (principais e subagentes), os mais recentes primeiro; refeito a cada minuto. */
  private async list(from: number): Promise<{ list: Listed[]; truncated: boolean }> {
    if (this.listing && this.now() - this.listing.at < LISTING_MS) {
      const oldest = this.listing.list.at(-1)?.mtimeMs ?? Infinity;
      if (!this.listing.truncated || oldest <= from) return this.listing;
    }
    const out: Listed[] = [];
    const ls = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);
    const add = async (dir: string, name: string, sub: boolean) => {
      const path = join(dir, name);
      try {
        const st = await stat(path);
        const l: Listed = { path, mtimeMs: st.mtimeMs, size: st.size, sub };
        if (sub) l.metaPath = join(dir, name.replace(/\.jsonl$/, '.meta.json'));
        out.push(l);
      } catch {
        // sumiu no meio
      }
    };
    for (const dir of this.deps.dirs()) {
      const projects = join(dir, 'projects');
      for (const p of await ls(projects)) {
        if (!p.isDirectory()) continue;
        const pdir = join(projects, p.name);
        for (const e of await ls(pdir)) {
          if (e.isFile() && e.name.endsWith('.jsonl')) await add(pdir, e.name, false);
          else if (e.isDirectory()) {
            const sdir = join(pdir, e.name, 'subagents');
            for (const s of await ls(sdir)) {
              if (s.isFile() && /^agent-[\w-]+\.jsonl$/.test(s.name)) await add(sdir, s.name, true);
              else if (s.isDirectory() && s.name === 'workflows') {
                for (const run of await ls(join(sdir, 'workflows'))) {
                  if (!run.isDirectory()) continue;
                  const rdir = join(sdir, 'workflows', run.name);
                  for (const w of await ls(rdir)) if (w.isFile() && /^agent-[\w-]+\.jsonl$/.test(w.name)) await add(rdir, w.name, true);
                }
              }
            }
          }
        }
      }
    }
    out.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const max = this.deps.maxFiles ?? MAX_FILES;
    const truncated = out.length > max && (out[max]?.mtimeMs ?? 0) >= from;
    const list = out.slice(0, max);
    const live = new Set(list.map((l) => l.path));
    for (const p of this.files.keys()) if (!live.has(p)) this.files.delete(p);
    this.listing = { at: this.now(), list, truncated };
    return this.listing;
  }

  private async keyOf(f: Listed): Promise<string> {
    if (!f.sub) return 'lead';
    const cached = this.types.get(f.metaPath!);
    if (cached) return cached;
    let type = 'subagent';
    try {
      type = parseSubagentMeta(await readFile(f.metaPath!, 'utf8'))?.agentType ?? 'subagent';
    } catch {
      // sem meta
    }
    if (type !== 'subagent') this.types.set(f.metaPath!, type);
    return type;
  }

  /** Lê o que cresceu do arquivo desde a última vez (ou tudo, se foi regravado/encolheu). */
  private async refresh(f: Listed): Promise<FileState | null> {
    let st = this.files.get(f.path);
    if (st && st.mtimeMs === f.mtimeMs && st.size === f.size) return st;
    if (!st || f.size < st.offset) {
      st = { path: f.path, key: await this.keyOf(f), mtimeMs: 0, size: 0, offset: 0, lastTs: 0, hours: new Map(), models: new Map(), seen: new Map() };
      this.files.set(f.path, st);
    } else if (st.key === 'subagent') st.key = await this.keyOf(f);
    try {
      this.readFrom(st, f.size);
    } catch {
      return null;
    }
    st.mtimeMs = f.mtimeMs;
    st.size = f.size;
    return st;
  }

  private readFrom(st: FileState, size: number): void {
    const fd = openSync(st.path, 'r');
    try {
      let carry = '';
      let pos = st.offset;
      const buf = Buffer.alloc(CHUNK);
      while (pos < size) {
        const n = readSync(fd, buf, 0, Math.min(CHUNK, size - pos), pos);
        if (n <= 0) break;
        pos += n;
        const text = carry + buf.toString('utf8', 0, n);
        const cut = text.lastIndexOf('\n');
        if (cut < 0) {
          carry = text;
          continue;
        }
        for (const line of text.slice(0, cut).split('\n')) this.line(st, line);
        carry = text.slice(cut + 1);
      }
      // a última linha incompleta fica para a próxima leitura
      st.offset = pos - Buffer.byteLength(carry);
    } finally {
      closeSync(fd);
    }
  }

  private line(st: FileState, raw: string): void {
    if (!raw.includes('"usage"')) return;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const m = j.message as Record<string, unknown> | undefined;
    if (j.type !== 'assistant' || !m || typeof m !== 'object') return;
    const t = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
    if (!Number.isFinite(t)) return;
    const u = m.usage as Record<string, unknown> | undefined;
    if (!u || typeof u !== 'object') return;
    const tin = num(u.input_tokens) + num(u.cache_creation_input_tokens);
    const cr = num(u.cache_read_input_tokens);
    const out = num(u.output_tokens);
    const id = (typeof m.id === 'string' && m.id) || (typeof j.requestId === 'string' && j.requestId) || (typeof j.uuid === 'string' && j.uuid) || `t${t}`;
    const prev = st.seen.get(id) ?? { tin: 0, cr: 0, out: 0 };
    const d = { tin: Math.max(0, tin - prev.tin), cr: Math.max(0, cr - prev.cr), out: Math.max(0, out - prev.out) };
    st.seen.set(id, { tin: Math.max(tin, prev.tin), cr: Math.max(cr, prev.cr), out: Math.max(out, prev.out) });
    if (st.seen.size > 256) st.seen.delete(st.seen.keys().next().value as string);
    const h = hourOf(t);
    const b = st.hours.get(h) ?? { tin: 0, cr: 0, out: 0, ms: 0 };
    b.tin += d.tin;
    b.cr += d.cr;
    b.out += d.out;
    const gap = t - st.lastTs;
    if (st.lastTs && gap > 0 && gap <= ACTIVE_GAP_MS) b.ms += gap;
    if (t > st.lastTs) st.lastTs = t;
    st.hours.set(h, b);
    const model = typeof m.model === 'string' ? m.model.trim() : '';
    if (model && model !== '<synthetic>') st.models.set(model, (st.models.get(model) ?? 0) + d.tin + d.cr + d.out);
  }
}

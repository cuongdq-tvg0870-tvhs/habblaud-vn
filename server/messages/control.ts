// Trocar o modelo/esforço de uma sessão em segundo plano do Claude Code (/model, /effort na caixa de mensagem).
// O Claude Code não deixa um plugin trocar o modelo da sessão em andamento: o auxiliar do host (scripts/codex-bridge.ts)
// para a sessão (`claude stop <id>`) e a retoma em segundo plano (`claude --bg --resume <id> --model X --effort Y`) na
// mesma pasta. MEDIDO (claude 2.1.335): o `--resume` de uma sessão em segundo plano NÃO mantém o id: nasce um job novo
// (~/.claude/jobs/<id8>/state.json, transcript novo com a conversa inteira copiada, mesmo nome, modelo novo); a antiga
// fica "stopped". Por isso o resultado leva SEMPRE o id novo (lido do que o claude imprime ou, se não imprimir, do job
// mais novo em ~/.claude/jobs) e o servidor migra nome/tag para ele. Sem shell (execFile, mapa de argumentos), com
// prazo, e só valores já validados (shared/slash.ts) entram nos argumentos. Node puro: também roda via tsx no auxiliar.
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { isEffort, isModel } from '../../shared/slash';
import { tr } from '../../shared/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const CONTROL_STEP_TIMEOUT_MS = 30_000;
const ERROR_MAX = 300;

/** Pedido entregue ao auxiliar (POST /api/claude/control/poll). */
export interface ControlRequest {
  id: string;
  sessionId: string;
  cwd: string;
  model?: string;
  effort?: string;
}

/** Confere um pedido vindo do Habblaud antes de rodar qualquer coisa. */
export function checkControl(raw: unknown): ControlRequest | { id?: string; error: string } {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
  const id = typeof r?.id === 'string' && r.id.trim() ? r.id : undefined;
  if (!r || !id) return { error: tr('pedido sem id') };
  if (typeof r.sessionId !== 'string' || !UUID.test(r.sessionId)) return { id, error: tr('id de sessão inválido') };
  if (typeof r.cwd !== 'string' || !r.cwd || r.cwd.includes('\0') || !isAbsolute(r.cwd)) return { id, error: tr('pasta da sessão desconhecida') };
  if (r.model !== undefined && !isModel(r.model)) return { id, error: tr('modelo inválido') };
  if (r.effort !== undefined && !isEffort(r.effort)) return { id, error: tr('esforço inválido') };
  if (r.model === undefined && r.effort === undefined) return { id, error: tr('pedido sem modelo nem esforço') };
  return { id, sessionId: r.sessionId, cwd: r.cwd, ...(r.model !== undefined ? { model: r.model as string } : {}), ...(r.effort !== undefined ? { effort: r.effort as string } : {}) };
}

/** Id curto que o `claude stop`/`attach` aceita (os 8 primeiros caracteres do id da sessão). */
export function shortId(sessionId: string): string {
  return sessionId.slice(0, 8);
}

/** Argumentos de `claude stop`. */
export function stopArgs(req: Pick<ControlRequest, 'sessionId'>): string[] {
  return ['stop', shortId(req.sessionId)];
}

/** Argumentos de `claude --bg --resume`: mesma sessão; `fork` pede uma cópia com id novo. Sempre um mapa, nunca uma linha de shell. */
export function resumeArgs(req: ControlRequest, fork = false): string[] {
  return ['--bg', '--resume', req.sessionId, ...(fork ? ['--fork-session'] : []), ...(req.model ? ['--model', req.model] : []), ...(req.effort ? ['--effort', req.effort] : [])];
}

export type ControlOutcome = { ok: true; forked: boolean; sessionShort?: string; sessionId?: string; note?: string } | { ok: false; error: string };

export interface ExecResult {
  code: number;
  out: string;
  err: string;
}
/** Roda `bin args` em `cwd` (sem shell). Injetável nos testes: nunca roda o `claude` de verdade. */
export type Exec = (bin: string, args: string[], cwd: string, timeoutMs: number) => Promise<ExecResult>;

export const defaultExec: Exec = (bin, args, cwd, timeoutMs) =>
  new Promise((ok) => {
    const child = execFile(bin, args, { cwd, timeout: timeoutMs, windowsHide: true, encoding: 'utf8' }, (err, out, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : 1) : 0;
      ok({ code, out: out ?? '', err: stderr || (err?.message ?? '') });
    });
    child.stdin?.end();
  });

function firstLine(r: ExecResult): string {
  return ([r.err, r.out].map((t) => t.split('\n').map((l) => l.trim()).find(Boolean)).find(Boolean) ?? tr('o claude não respondeu')).slice(0, ERROR_MAX);
}

/** Job em segundo plano achado em ~/.claude/jobs. */
export interface JobInfo {
  short: string;
  sessionId: string;
}
/** Acha o job novo criado pelo resume. Injetável nos testes. */
export type FindJob = (req: ControlRequest, printed: string | undefined, since: number) => JobInfo | undefined;

const SHORT = /^[\w-]{1,40}$/;

function jobsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'), 'jobs');
}

/** Lê ~/.claude/jobs/<short>/state.json (só leitura). */
function readJob(dir: string, short: string): (JobInfo & { cwd?: string; flags: string[]; createdAt: number }) | undefined {
  try {
    const j = JSON.parse(readFileSync(join(dir, short, 'state.json'), 'utf8')) as Record<string, unknown>;
    if (typeof j.sessionId !== 'string' || !UUID.test(j.sessionId)) return undefined;
    const flags = Array.isArray(j.respawnFlags) ? j.respawnFlags.filter((f): f is string => typeof f === 'string') : [];
    const createdAt = typeof j.createdAt === 'string' ? Date.parse(j.createdAt) : 0;
    return { short, sessionId: j.sessionId, ...(typeof j.cwd === 'string' ? { cwd: j.cwd } : {}), flags, createdAt: Number.isFinite(createdAt) ? createdAt : 0 };
  } catch {
    return undefined;
  }
}

/**
 * Job criado pelo resume: o id que o claude imprimiu (se existir o job) ou, senão, o job mais novo na mesma pasta,
 * criado depois de `since`, com id diferente da sessão antiga e com o --model/--effort pedidos nas flags de respawn.
 */
export function findJobOnDisk(req: ControlRequest, printed: string | undefined, since: number, dir = jobsDir()): JobInfo | undefined {
  if (printed && SHORT.test(printed)) {
    const j = readJob(dir, printed);
    if (j && j.sessionId !== req.sessionId) return { short: j.short, sessionId: j.sessionId };
  }
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return undefined;
  }
  let best: (JobInfo & { createdAt: number }) | undefined;
  for (const name of names) {
    if (!SHORT.test(name) || name === shortId(req.sessionId)) continue;
    const j = readJob(dir, name);
    if (!j || j.sessionId === req.sessionId || j.cwd !== req.cwd || j.createdAt < since - 2_000) continue;
    const has = (flag: string, v: string | undefined) => v === undefined || j.flags.some((f, i) => f === flag && j.flags[i + 1] === v);
    if (!has('--model', req.model) || !has('--effort', req.effort)) continue;
    if (!best || j.createdAt > best.createdAt) best = j;
  }
  return best ? { short: best.short, sessionId: best.sessionId } : undefined;
}

/**
 * Roda os passos: stop (falha do stop não aborta: a sessão pode já ter parado) → resume em segundo plano (nasce uma
 * sessão nova com a conversa copiada) → se o resume falhar, resume com --fork-session. Devolve o id curto e completo da
 * sessão nova (impresso pelo `claude --bg` ou lido do job mais novo) e tira a antiga (parada) da lista.
 */
export function createControlRunner(
  bin: string,
  exec: Exec = defaultExec,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  findJob: FindJob = (req, printed, since) => findJobOnDisk(req, printed, since),
  now: () => number = Date.now,
): (req: ControlRequest) => Promise<ControlOutcome> {
  return async (req) => {
    const stop = await exec(bin, stopArgs(req), req.cwd, CONTROL_STEP_TIMEOUT_MS);
    await sleep(500);
    const since = now();
    let r = await exec(bin, resumeArgs(req), req.cwd, CONTROL_STEP_TIMEOUT_MS);
    if (r.code !== 0) {
      // só copia (--fork-session) se a parada deu certo: senão a sessão antiga ainda roda e ficariam duas em paralelo
      if (stop.code !== 0) return { ok: false, error: firstLine(stop) || firstLine(r) };
      r = await exec(bin, resumeArgs(req, true), req.cwd, CONTROL_STEP_TIMEOUT_MS);
      if (r.code !== 0) return { ok: false, error: firstLine(r) };
    }
    const printed = /backgrounded\s*·\s*([\w-]+)/.exec(r.out)?.[1];
    // O job novo aparece em ~/.claude/jobs logo depois (até ~6 s).
    let job: JobInfo | undefined;
    for (let i = 0; i < 12 && !job; i++) {
      job = findJob(req, printed, since);
      if (!job) await sleep(500);
    }
    const short = job?.short ?? printed;
    const forked = !!short && short !== shortId(req.sessionId);
    // A antiga já está parada e a conversa vive na nova: tira a antiga da lista (best-effort; a conversa fica no disco).
    if (forked) await exec(bin, ['rm', shortId(req.sessionId)], req.cwd, CONTROL_STEP_TIMEOUT_MS);
    return { ok: true, forked, ...(forked && short ? { sessionShort: short } : {}), ...(forked && job ? { sessionId: job.sessionId } : {}) };
  };
}

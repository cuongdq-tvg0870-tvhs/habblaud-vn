// Uso externo do Codex para os cartões da barra: o diário das conversas do Chat (<dados>/assistants/usage.json,
// 60 dias) e a leitura dos logs do auxiliar de agentes (só o codex-api.log dentro da pasta montada em
// HABBLAUD_AGENT_LOGS_DIR, somente leitura; nunca outro arquivo). Faltou pasta, arquivo ou linha = 0, sem erro.
import { closeSync, mkdirSync, openSync, readSync, renameSync, fstatSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { systemTimeZone } from '../../shared/daystats';
import {
  countAgentLog,
  emptyLedger,
  parseLedger,
  recordChat,
  sumChat,
  todayRange,
  type ChatLedger,
  type ExternalUsage,
} from '../../shared/external-usage';

/** Só se lê o fim do arquivo (os logs crescem sem parar; "hoje" cabe nestes bytes com folga). */
const TAIL_BYTES = 2 * 1024 * 1024;
const CACHE_MS = 15_000;

/** Diário das conversas do Chat, em disco. Gravação atômica; sem disco, fica só na memória. */
export class ChatUsageLedger {
  private data: ChatLedger | undefined;

  constructor(
    private file: string | null,
    private now: () => number = Date.now,
  ) {}

  private load(): ChatLedger {
    if (!this.data) {
      try {
        this.data = this.file ? parseLedger(JSON.parse(readFileSync(this.file, 'utf8'))) : emptyLedger();
      } catch {
        this.data = emptyLedger();
      }
    }
    return this.data;
  }

  record(tokens: number): void {
    const data = this.load();
    recordChat(data, tokens, this.now());
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch {
      // sem disco: segue na memória
    }
  }

  sum(from: number, to: number) {
    return sumChat(this.load(), from, to);
  }
}

/** Fim do arquivo como texto ('' se não existe). Descarta a primeira linha se cortou no meio dela. */
function readTail(file: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export class ExternalUsageService {
  private cache = new Map<string, { at: number; value: ExternalUsage }>();

  constructor(
    private opts: { logsDir?: string; ledger: ChatUsageLedger; now?: () => number; logTz?: string },
  ) {}

  /** "Hoje" no fuso `tz` (o da página). A hora dos logs é a do host: `logTz` (padrão: o fuso do processo, TZ do container). */
  today(tz: string): ExternalUsage {
    const now = (this.opts.now ?? Date.now)();
    const hit = this.cache.get(tz);
    if (hit && now - hit.at < CACHE_MS) return hit.value;
    const { from, to } = todayRange(now, tz);
    const logTz = this.opts.logTz ?? systemTimeZone();
    const dir = this.opts.logsDir;
    const codex = dir ? countAgentLog(readTail(join(dir, 'codex-api.log')), from, to, logTz) : { calls: 0, tokens: 0 };
    const chat = this.opts.ledger.sum(from, to);
    const value: ExternalUsage = {
      codex: { apiTokens: codex.tokens, apiCalls: codex.calls, chatTokens: chat.codexTokens, chatCalls: chat.codexCalls },
    };
    this.cache.set(tz, { at: now, value });
    if (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value as string);
    return value;
  }

  /** Esquece o cache (depois de uma conversa nova, o número do Chat sobe na hora). */
  invalidate(): void {
    this.cache.clear();
  }
}

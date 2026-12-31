// Thẻ trạng thái của thread, lưu bền ở <dataDir>/thread-tags.json: {sessionId: {tag, at, seen}}. Ghi trễ + atomic như
// names.ts. `seen` = lần cuối thấy phiên còn mở; phiên biến mất quá 60 ngày thì thẻ bị dọn.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cleanTitle, isThreadTag, MAX_TITLE, SAFE_ID, type ThreadTag, type ThreadTagEntry } from '../../shared/thread-tags';
import { errMsg, log } from '../log';
import { tr } from '../../shared/i18n';

export const TAG_MAX_AGE_MS = 60 * 24 * 3_600_000;
const MAX_ENTRIES = 20_000;

interface Stored extends ThreadTagEntry {
  seen: number;
}

interface StoredTitle {
  title: string;
  at: number;
  seen: number;
}

export class ThreadTagStore {
  private tags = new Map<string, Stored>();
  private titles = new Map<string, StoredTitle>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly now: () => number;

  constructor(
    private readonly file: string | null,
    opts: { now?: () => number } = {},
  ) {
    this.now = opts.now ?? Date.now;
  }

  load(): void {
    if (!this.file) return;
    try {
      const j = JSON.parse(readFileSync(this.file, 'utf8')) as { tags?: Record<string, Partial<Stored>>; titles?: Record<string, Partial<StoredTitle>> };
      for (const [id, v] of Object.entries(j.tags ?? {})) {
        if (!SAFE_ID.test(id) || !v || !isThreadTag(v.tag)) continue;
        const at = typeof v.at === 'number' ? v.at : 0;
        this.tags.set(id, { tag: v.tag, at, seen: typeof v.seen === 'number' ? v.seen : at });
      }
      for (const [id, v] of Object.entries(j.titles ?? {})) {
        if (!SAFE_ID.test(id) || !v || typeof v.title !== 'string') continue;
        const title = cleanTitle(v.title);
        if (!title || [...title].length > MAX_TITLE) continue;
        const at = typeof v.at === 'number' ? v.at : 0;
        this.titles.set(id, { title, at, seen: typeof v.seen === 'number' ? v.seen : at });
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(tr('thread-tags.json ilegível ({0}); começando do zero.', [errMsg(err)]));
    }
  }

  /** Cópia {sessionId: {tag, at}}. */
  all(): Record<string, ThreadTagEntry> {
    const out: Record<string, ThreadTagEntry> = {};
    for (const [id, v] of this.tags) out[id] = { tag: v.tag, at: v.at };
    return out;
  }

  /** Cópia {sessionId: título personalizado}. */
  allTitles(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, v] of this.titles) out[id] = v.title;
    return out;
  }

  /** Define o nome de exibição (vazio = remove). Devolve true se mudou. */
  setTitle(id: string, raw: string): boolean {
    const title = cleanTitle(raw);
    if (!SAFE_ID.test(id) || [...title].length > MAX_TITLE) return false;
    const now = this.now();
    const cur = this.titles.get(id);
    if (!title) {
      if (!this.titles.delete(id)) return false;
    } else if (cur?.title === title) {
      return false;
    } else this.titles.set(id, { title, at: now, seen: now });
    this.scheduleFlush();
    return true;
  }

  /** A conversa seguiu para outra sessão (/model, /effort): leva tag e nome personalizado do id antigo para o novo. */
  move(from: string, to: string): void {
    if (from === to || !SAFE_ID.test(from) || !SAFE_ID.test(to)) return;
    const now = this.now();
    const tag = this.tags.get(from);
    const title = this.titles.get(from);
    if (!tag && !title) return;
    if (tag) {
      this.tags.delete(from);
      this.tags.set(to, { ...tag, seen: now });
    }
    if (title) {
      this.titles.delete(from);
      this.titles.set(to, { ...title, seen: now });
    }
    this.scheduleFlush();
  }

  /** Define (ou, com null, remove) o tag de vários ids. Devolve quantos mudaram. */
  set(ids: readonly string[], tag: ThreadTag | null): number {
    const now = this.now();
    let n = 0;
    for (const id of ids) {
      const cur = this.tags.get(id);
      if (tag === null) {
        if (this.tags.delete(id)) n++;
      } else if (!cur || cur.tag !== tag) {
        this.tags.set(id, { tag, at: now, seen: now });
        n++;
      }
    }
    if (n) this.scheduleFlush();
    return n;
  }

  /** Marca as sessões ainda abertas e remove o tag das que sumiram há mais de 60 dias. Devolve quantos removeu. */
  sweep(live: Iterable<string>): number {
    const now = this.now();
    for (const id of live) {
      const v = this.tags.get(id);
      if (v) v.seen = now;
      const t = this.titles.get(id);
      if (t) t.seen = now;
    }
    let removed = 0;
    for (const [id, v] of this.tags) {
      if (now - v.seen > TAG_MAX_AGE_MS) {
        this.tags.delete(id);
        removed++;
      }
    }
    for (const [id, v] of this.titles) {
      if (now - v.seen > TAG_MAX_AGE_MS) {
        this.titles.delete(id);
        removed++;
      }
    }
    if (this.titles.size > MAX_ENTRIES) {
      const keep = [...this.titles].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
      removed += this.titles.size - keep.length;
      this.titles = new Map(keep);
    }
    if (this.tags.size > MAX_ENTRIES) {
      const keep = [...this.tags].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
      removed += this.tags.size - keep.length;
      this.tags = new Map(keep);
    }
    this.scheduleFlush();
    return removed;
  }

  private scheduleFlush(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 1_000);
    this.timer.unref?.();
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, tags: Object.fromEntries(this.tags), titles: Object.fromEntries(this.titles) }));
      renameSync(tmp, this.file);
      log.clearOnce('thread-tags-write');
    } catch (err) {
      log.warnOnce('thread-tags-write', tr('Não foi possível gravar {0} ({1}); os tags valem só nesta execução.', [this.file, errMsg(err)]));
    }
  }
}

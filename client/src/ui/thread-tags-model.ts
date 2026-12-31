// Thẻ trạng thái của thread (Chat): phần thuần, test ở thread-tags-model.test.ts — lọc kết hợp với chip dự án,
// chọn cả nhóm, đọc/ghi lựa chọn lọc (localStorage, theo người xem). Thứ tự theo mốc mới nhất nằm ở chat-model/groups.
import { isThreadTag, type ThreadTag, type ThreadTagEntry } from '../../../shared/thread-tags';

export type TagMap = Readonly<Record<string, ThreadTagEntry>>;
/** ALL = tất cả; NONE = chưa gắn thẻ. */
export type TagFilter = 'ALL' | 'NONE' | ThreadTag;

export const TAG_FILTERS: readonly TagFilter[] = ['ALL', 'DOING', 'PENDING', 'DONE', 'CANCEL', 'NONE'];
export const TAG_FILTER_KEY = 'habblaud.chat.tagfilter';

export function tagOf(tags: TagMap, sessionId: string | undefined): ThreadTag | undefined {
  return sessionId ? tags[sessionId]?.tag : undefined;
}

export function parseTags(raw: unknown): Record<string, ThreadTagEntry> {
  const out: Record<string, ThreadTagEntry> = {};
  const src = (raw as { tags?: unknown } | null)?.tags;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [id, v] of Object.entries(src as Record<string, unknown>)) {
    const e = v as Partial<ThreadTagEntry> | null;
    if (e && isThreadTag(e.tag)) out[id] = { tag: e.tag, at: typeof e.at === 'number' ? e.at : 0 };
  }
  return out;
}

export function isTagFilter(v: unknown): v is TagFilter {
  return typeof v === 'string' && (TAG_FILTERS as readonly string[]).includes(v);
}

/** Lọc theo thẻ (kết hợp được với filterByProject: áp cái này rồi cái kia). Giữ thứ tự. */
export function filterByTag<T extends { sessionId?: string }>(items: readonly T[], tags: TagMap, filter: TagFilter): T[] {
  if (filter === 'ALL') return [...items];
  return items.filter((i) => {
    const t = tagOf(tags, i.sessionId);
    return filter === 'NONE' ? !t : t === filter;
  });
}

/** Số thread theo từng bộ lọc (để hiện trên chip). */
export function tagCounts<T extends { sessionId?: string }>(items: readonly T[], tags: TagMap): Record<TagFilter, number> {
  const c: Record<TagFilter, number> = { ALL: items.length, NONE: 0, DONE: 0, DOING: 0, PENDING: 0, CANCEL: 0 };
  for (const i of items) {
    const t = tagOf(tags, i.sessionId);
    if (t) c[t]++;
    else c.NONE++;
  }
  return c;
}

export function isClosedTag(t: ThreadTag | undefined): boolean {
  return t === 'DONE' || t === 'CANCEL';
}

/** DONE/CANCEL xuống cuối (ổn định: giữ thứ tự gốc trong mỗi nửa). Không đổi mảng nhận vào. */
export function closedLast<T extends { sessionId?: string }>(items: readonly T[], tags: TagMap): T[] {
  const open: T[] = [];
  const closed: T[] = [];
  for (const i of items) (isClosedTag(tagOf(tags, i.sessionId)) ? closed : open).push(i);
  return [...open, ...closed];
}

/** Chọn cả nhóm: nếu cả nhóm đã chọn thì bỏ chọn cả nhóm, ngược lại chọn hết. Trả về tập mới. */
export function toggleGroupSelection(selected: ReadonlySet<string>, groupIds: readonly string[]): Set<string> {
  const next = new Set(selected);
  const all = groupIds.length > 0 && groupIds.every((id) => next.has(id));
  for (const id of groupIds) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** Giữ lại các id còn tồn tại trong danh sách (thread biến mất thì bỏ khỏi lựa chọn). */
export function pruneSelection(selected: ReadonlySet<string>, existing: readonly string[]): Set<string> {
  const have = new Set(existing);
  return new Set([...selected].filter((id) => have.has(id)));
}

export function loadTagFilter(storageKey = TAG_FILTER_KEY): TagFilter {
  try {
    const v = localStorage.getItem(storageKey);
    return isTagFilter(v) ? v : 'ALL';
  } catch {
    return 'ALL';
  }
}

export function saveTagFilter(filter: TagFilter, storageKey = TAG_FILTER_KEY): void {
  try {
    localStorage.setItem(storageKey, filter);
  } catch {
    // sem armazenamento: só vale até recarregar
  }
}

const TAG_PREFIX = /^(DONE|DOING|PENDING|CANCEL)\s*:\s*/i;

/** Tên phiên sau khi gắn thẻ: bỏ tiền tố thẻ cũ rồi thêm `TAG: ` (tag null = bỏ thẻ). Rỗng sau khi bỏ tiền tố → ''. */
export function taggedTitle(current: string, tag: ThreadTag | null): string {
  const base = current.trim().replace(TAG_PREFIX, '').trim();
  if (!base) return '';
  return tag ? `${tag}: ${base}` : base;
}

/** Prazo para o título do transcript passar a ser o nome novo depois do /rename enviado. */
export const SYNC_TIMEOUT_MS = 60_000;

export interface RenameTarget {
  canMessage?: boolean;
  status: string;
  permission?: unknown;
  provider?: string;
}

/** Manda `/rename <nome>` à sessão? Só Claude Code com plugin, fora de espera por pergunta/permissão, e nome não vazio. */
export function planRename(a: RenameTarget | undefined, name: string): { send: boolean; text: string } {
  // defesa em profundidade: nada de controle/quebra de linha no prompt
  const text = `/rename ${name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()}`;
  if (!a || !name || a.provider === 'codex' || !a.canMessage || a.status === 'waiting' || a.permission) return { send: false, text };
  return { send: true, text };
}

export type SyncState = 'pending' | 'synced' | 'timeout';

/** Situação do /rename: o título que o Claude Code expõe (truncado em 90) igual ao nome novo = sincronizado; passou do prazo = timeout. */
export function evalSync(sent: { name: string; since: number }, agentTitle: string | undefined, now: number): SyncState {
  const t = (agentTitle ?? '').trim();
  const n = sent.name.trim();
  if (t && (t === n || (n.length > 90 && t === `${n.slice(0, 89).trimEnd()}…`))) return 'synced';
  return now - sent.since > SYNC_TIMEOUT_MS ? 'timeout' : 'pending';
}

export type TitleMap = Readonly<Record<string, string>>;

export function parseTitles(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const src = (raw as { titles?: unknown } | null)?.titles;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [id, v] of Object.entries(src as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) out[id] = v;
  return out;
}

/** Nome de exibição: o personalizado (se houver) ganha do título original. */
export function displayTitle(titles: TitleMap, sessionId: string | undefined, original: string, origin?: 'desktop' | 'cli'): string {
  if (origin === 'desktop') return original; // phiên app desktop: không có override tên (tên theo app)
  return (sessionId && titles[sessionId]) || original;
}

/** Phiên mở từ app Claude desktop: không nhận tin từ plugin nên không gửi/đổi tên được. */
export function isDesktop(a: { origin?: 'desktop' | 'cli' } | undefined): boolean {
  return a?.origin === 'desktop';
}

/** Bản đồ tên đã bỏ override của các phiên desktop. */
export function titlesWithoutDesktop(titles: TitleMap, sessions: readonly { sessionId?: string; origin?: 'desktop' | 'cli' }[]): TitleMap {
  const out: Record<string, string> = { ...titles };
  for (const a of sessions) if (a.origin === 'desktop' && a.sessionId) delete out[a.sessionId];
  return out;
}

/** Nome original a mostrar como "Nome original: …" (só quando há nome personalizado e ele difere). */
export function originalTitleHint(titles: TitleMap, sessionId: string | undefined, original: string, origin?: 'desktop' | 'cli'): string | null {
  if (origin === 'desktop') return null;
  return sessionId && titles[sessionId] && original && titles[sessionId] !== original ? original : null;
}

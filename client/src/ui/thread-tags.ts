import { cleanTitle, MAX_TITLE } from '../../../shared/thread-tags';
// Thẻ trạng thái của thread: kho phía client dùng chung (Chat + Entregas). Tải GET /api/thread-tags, đổi bằng
// POST /api/thread-tags rồi nhận lại bản mới; thiết bị khác thấy qua tải lại định kỳ (poll) khi Chat mở.
import { tr } from '../../../shared/i18n';
import type { ThreadTag } from '../../../shared/thread-tags';
import { h } from './dom';
import type { AgentInfo } from '../../../shared/types';
import { displayTitle, evalSync, planRename, parseTags, parseTitles, type TagMap, type SyncState, type TitleMap } from './thread-tags-model';

export const TAGS_URL = '/api/thread-tags';
const POLL_MS = 8_000;

export const TAG_CLASS: Record<ThreadTag, string> = { DONE: 'is-done', DOING: 'is-doing', PENDING: 'is-pending', CANCEL: 'is-cancel' };

/** Rótulo do botão "Remover tag". */
export const clearTagLabel = (): string => tr('Remover tag');

export function tagBadge(tag: ThreadTag | undefined, extra = ''): HTMLElement | null {
  if (!tag) return null;
  return h('span', { class: `ui-tagbadge ${TAG_CLASS[tag]}${extra ? ` ${extra}` : ''}`, text: tag });
}

class ThreadTagClient {
  tags: TagMap = {};
  titles: TitleMap = {};
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private users = 0;
  /** Chưa tải xong lần đầu (hoặc không có quyền): giao diện ẩn phần gắn thẻ nếu `available` = false. */
  available = true;

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  private setTitles(titles: TitleMap): void {
    const same = Object.keys(titles).length === Object.keys(this.titles).length && Object.entries(titles).every(([k, v]) => this.titles[k] === v);
    this.titles = titles;
    if (!same) for (const cb of this.listeners) cb();
  }

  private set(tags: TagMap): void {
    const same = Object.keys(tags).length === Object.keys(this.tags).length && Object.entries(tags).every(([k, v]) => this.tags[k]?.tag === v.tag && this.tags[k]?.at === v.at);
    this.tags = tags;
    if (!same) for (const cb of this.listeners) cb();
  }

  async refresh(): Promise<void> {
    try {
      const res = await fetch(TAGS_URL, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) {
        this.available = false;
        return;
      }
      this.available = true;
      const j = await res.json().catch(() => ({}));
      this.set(parseTags(j));
      this.setTitles(parseTitles(j));
    } catch {
      // sem rede: mantém o que já tem
    }
  }

  /** Gắn (hoặc null = bỏ) thẻ cho các phiên. Cập nhật lạc quan, rồi lấy bản của server. Trả về lỗi (chuỗi) hoặc null. */
  async apply(ids: readonly string[], tag: ThreadTag | null): Promise<string | null> {
    if (!ids.length) return null;
    const before = this.tags;
    const next: Record<string, { tag: ThreadTag; at: number }> = { ...before };
    const at = Date.now();
    for (const id of ids) {
      if (tag) next[id] = { tag, at };
      else delete next[id];
    }
    this.set(next);
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const res = await fetch(TAGS_URL, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + 500), tag }) });
        if (!res.ok) throw new Error(String(res.status));
        this.set(parseTags(await res.json().catch(() => ({}))));
      }
      return null;
    } catch {
      this.set(before);
      void this.refresh();
      return tr('Não foi possível gravar o tag. Tente de novo.');
    }
  }

  private lastFetch = 0;

  /** Tải lại nếu đã quá hạn poll (cho nơi không bật poll: gaveta, Giao việc). Không tải khi tab ẩn. */
  ensureFresh(): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    if (now - this.lastFetch < POLL_MS) return;
    this.lastFetch = now;
    void this.refresh();
  }

  /** Nome de exibição (personalizado ou o original). */
  title(sessionId: string | undefined, original: string, origin?: 'desktop' | 'cli'): string {
    return displayTitle(this.titles, sessionId, original, origin);
  }

  /** Theo dõi /rename đã gửi vào Claude Code (theo sessionId): đang chờ / quá hạn. Đã đồng bộ thì xoá khỏi đây. */
  sync = new Map<string, { name: string; since: number; state: 'pending' | 'timeout' }>();

  /** Gọi mỗi lần vẽ thread: nếu Claude Code đã có tên mới → bỏ override (tên lấy từ Claude); quá hạn → báo timeout. */
  checkSync(sessionId: string | undefined, agentTitle: string | undefined, now = Date.now()): SyncState | null {
    const s = sessionId ? this.sync.get(sessionId) : undefined;
    if (!sessionId || !s) return null;
    if (this.titles[sessionId] !== s.name) {
      this.sync.delete(sessionId);
      return null;
    }
    const st = evalSync(s, agentTitle, now);
    if (st === 'synced') {
      this.sync.delete(sessionId);
      void this.rename(sessionId, '');
    } else if (st === 'timeout' && s.state !== 'timeout') {
      s.state = 'timeout';
      for (const cb of this.listeners) cb();
    }
    return st === 'synced' ? 'synced' : s.state;
  }

  /** Gửi `/rename` qua hàng đợi tin nhắn của phiên. true nếu server nhận. */
  private async sendRename(agentId: string, text: string): Promise<boolean> {
    try {
      const res = await fetch('/api/messages', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agentId, text }) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Đổi tên ở Habblaud (override, hiện ngay) rồi, nếu phiên nhận được tin, gửi thêm `/rename` cho Claude Code. */
  async renameThread(agent: Pick<AgentInfo, 'id' | 'sessionId' | 'canMessage' | 'status' | 'permission' | 'provider'>, title: string): Promise<string | null> {
    const clean = cleanTitle(title);
    const err = await this.rename(agent.sessionId, clean);
    if (err || !clean) {
      this.sync.delete(agent.sessionId); // khôi phục tên gốc: chỉ xoá override, không gửi /rename rỗng
      return err;
    }
    // o nome que vai no /rename é o que o servidor guardou (já limpo), nunca o texto cru do campo
    const saved = this.titles[agent.sessionId] ?? clean;
    const plan = planRename(agent, saved);
    const sent = plan.send && (await this.sendRename(agent.id, plan.text));
    this.sync.set(agent.sessionId, { name: saved, since: Date.now(), state: sent ? 'pending' : 'timeout' });
    for (const cb of this.listeners) cb();
    return null;
  }

  /** Đổi tên (rỗng = khôi phục tên gốc). Lạc quan rồi lấy bản server. Trả về lỗi hoặc null. */
  async rename(id: string, title: string): Promise<string | null> {
    const before = this.titles;
    const clean = cleanTitle(title);
    if ([...clean].length > MAX_TITLE) return tr('Não foi possível renomear a conversa. Tente de novo.');
    const next: Record<string, string> = { ...before };
    if (clean) next[id] = clean;
    else delete next[id];
    this.setTitles(next);
    try {
      const res = await fetch(`${TAGS_URL}/title`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title: clean }) });
      if (!res.ok) throw new Error(String(res.status));
      const j = await res.json().catch(() => ({}));
      this.setTitles(parseTitles(j));
      return null;
    } catch {
      this.setTitles(before);
      void this.refresh();
      return tr('Não foi possível renomear a conversa. Tente de novo.');
    }
  }

  /** Bật poll định kỳ (đếm số người dùng; tắt khi không còn ai). Trả về hàm dừng. */
  start(): () => void {
    this.users++;
    void this.refresh();
    if (!this.timer) {
      this.timer = setInterval(() => {
        if (!document.hidden) void this.refresh();
      }, POLL_MS);
    }
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      if (--this.users <= 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        this.users = 0;
      }
    };
  }
}

export const threadTags = new ThreadTagClient();

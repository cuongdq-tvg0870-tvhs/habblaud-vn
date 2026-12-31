// Chuyến đi giao tiếp (chế độ per-agent): Lead đi giao việc, subagent đi giao kết quả, Đại ca đi giao việc cho Lead,
// agent chờ người dùng xếp hàng trước bàn Đại ca. Hàm THUẦN (không DOM) để test; phần chạy nằm trong sim.ts.
import type { AgentTaskInfo, AgentTaskStatus } from '../../../../shared/types';

/** 'delegate' = Lead -> bàn subagent; 'deliver' = subagent -> bàn Lead; 'errand' = Đại ca -> bàn Lead. */
export type TripKind = 'delegate' | 'deliver' | 'errand';

export interface Trip {
  kind: TripKind;
  /** Nhân vật đích. */
  toId: string;
  /** Tóm tắt hiển thị trong bong bóng (đã cắt). */
  text: string;
  /** Khoá chống chuyến trùng (vd "delegate:<taskId>"). */
  key: string;
  /** Thời điểm tạo (ms) — chuyến tạo trước thắng khi hai bên nhắm nhau. */
  at?: number;
}

/** Chuyến đi quá hạn này (ms) thì bỏ và tự về chỗ. */
export const TRIP_TIMEOUT_MS = 40_000;
/** Lead giao song song: tối đa chừng này lượt đi lần lượt; hơn thế chỉ đi người đầu và hiện "📋 ×N". */
export const TRIP_MAX_SEQ = 3;
/** Số khoá đã dùng nhớ lại (chống chuyến trùng). */
export const TRIP_KEY_MEMORY = 300;

/** Cắt tóm tắt cho bong bóng (một dòng, tối đa n ký tự). */
export function clip(text: string, n = 40): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

export interface TaskTransition {
  task: AgentTaskInfo;
  /** 'new' = task mới xuất hiện (đang chạy); 'done' = task vừa xong (mới hoặc chuyển từ đang chạy). */
  type: 'new' | 'done';
}

/** So danh sách task hiện tại với lần trước (id -> trạng thái). Chỉ task subagent; không đổi `prev`. */
export function taskTransitions(prev: ReadonlyMap<string, AgentTaskStatus>, list: readonly AgentTaskInfo[]): TaskTransition[] {
  const out: TaskTransition[] = [];
  for (const t of list) {
    if (t.kind !== 'sub') continue;
    const old = prev.get(t.id);
    if (t.status === 'done') {
      if (old !== 'done') out.push({ task: t, type: 'done' });
    } else if (old === undefined && (t.status === 'working' || t.status === 'waiting')) out.push({ task: t, type: 'new' });
  }
  return out;
}

/** Thứ tự xếp hàng trước bàn Đại ca: ai chờ lâu hơn (statusSince nhỏ hơn) đứng trước; hoà thì theo id. */
export function waitingOrder(list: readonly { id: string; since: number }[]): string[] {
  return list
    .slice()
    .sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.id);
}

/**
 * Các ô đứng chờ quanh `anchor` (bàn Đại ca): ô đi được, không phải ghế, ở trong `inside`, gần bàn trước.
 * Ô thứ k dành cho người xếp hạng k (không chồng lên nhau).
 */
export function slotTiles(anchor: { x: number; y: number }, open: (x: number, y: number) => boolean, radius = 6): { x: number; y: number }[] {
  const out: { x: number; y: number; d: number }[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!dx && !dy) continue;
      const x = anchor.x + dx;
      const y = anchor.y + dy;
      if (open(x, y)) out.push({ x, y, d: Math.abs(dx) + Math.abs(dy) * 1.2 });
    }
  }
  out.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  return out.map(({ x, y }) => ({ x, y }));
}

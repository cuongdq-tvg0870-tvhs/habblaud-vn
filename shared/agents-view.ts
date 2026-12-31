// Chế độ per-agent (office.json "agentMode"): snapshot.agents là các NHÂN VẬT, snapshot.sessions là các phiên thật.
// Các hàm nhỏ để mọi nơi (server/client) lấy đúng danh sách theo ngữ cảnh.
import type { AgentInfo, OfficeSnapshot } from './types';

/** AgentInfo là nhân vật gộp (per-agent), không phải phiên. */
export const isCharacter = (a: Pick<AgentInfo, 'taskList'> | undefined | null): boolean => !!a && a.taskList !== undefined;

/** Id de nhân vật gộp (per-agent): "agent:<loại>". */
export const isCharacterId = (id: string): boolean => id.startsWith('agent:');

/**
 * Danh sách "phiên" của snapshot: ở chế độ thường là `agents`; ở per-agent là các phiên thật (sessions) cộng các agent
 * không phải nhân vật (Đại ca, demo). Dùng cho thao tác theo phiên: quyền, shell, terminal, thống kê ngày.
 */
export function sessionsOf(snap: Pick<OfficeSnapshot, 'agents' | 'sessions'> | null | undefined): AgentInfo[] {
  if (!snap) return [];
  if (!snap.sessions) return snap.agents;
  return [...snap.agents.filter((a) => !isCharacter(a)), ...snap.sessions];
}

// Resort (RELAX) e Layoff (OFF) como khu ngoài toà nhà: vị trí phòng + hành vi (không lang thang, không vào hội).
import { COL_W } from '../constants';
import { describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types';
import type { Appearance, ArtModule, RoomTheme } from '../../art/api';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { setCoreOptions, RESORT_ROOM, LAYOFF_ROOM } from '../layout/core';
import { inRect, OUTER_SLOT, resortRect, warehouseRect } from '../layout/geometry';
import { Sim } from './sim';

const theme: RoomTheme = {
  carpet: '#4f6d8f',
  carpet2: '#486685',
  wall: { base: '#e6e2da', trim: '#9a8f80', pattern: 'plain' },
  accent: '#3f7fd8',
  deskVariant: 'wood',
  chairVariant: 'black',
};
const appearance = { skin: '#f0c8a0', hair: '#3a2a20', hairStyle: 'short', eyes: '#222', top: '#3f7fd8', topAccent: '#fff', topStyle: 'tshirt', bottom: '#333', shoes: '#111', accessory: 'none', accessoryColor: '#000', lanyard: null, look: 'm' } as unknown as Appearance;
const art = { appearanceFromSeed: () => appearance, roomTheme: () => theme } as unknown as ArtModule;
const T0 = 1_700_000_000_000;

const room = (id: string, slot: number, style?: RoomInfo['style']): RoomInfo => ({ id, name: id, path: id, slot, seed: slot * 99 + 7, createdAt: T0, ...(style ? { style } : {}) });
const agent = (id: string, roomId: string, extra: Partial<AgentInfo> = {}): AgentInfo => ({
  id,
  kind: 'main',
  roomId,
  name: id,
  look: 'f',
  role: 'Agente principal',
  sessionId: `s-${id}`,
  account: '.claude',
  status: 'idle',
  recent: [],
  tasks: [],
  startedAt: T0,
  lastEventAt: T0,
  statusSince: T0 - 3_600_000,
  stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
  seed: id.length * 1234567 + id.charCodeAt(0),
  ...extra,
});

function snap(rooms: RoomInfo[], agents: AgentInfo[], outer = true): OfficeSnapshot {
  return {
    rev: 1,
    serverTime: T0,
    rooms,
    agents,
    accounts: [{ id: '.claude', short: 'C', name: 'C', color: '#f08a3c', configDir: '~/.claude', sessions: 1, usageStatus: 'ok' }],
    meta: { demo: true, sources: [], startedAt: T0, version: 't', office: { zones: [], core: { restroom: true, loungeAsResort: outer } } },
  };
}

const rooms = [room('/proj/a', 0), room(RESORT_ROOM, 1, undefined), room(LAYOFF_ROOM, 2, 'layoff')];

function mk(outer: boolean, agents: AgentInfo[]): { sim: Sim; clock: { now: number } } {
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }), null);
  const clock = { now: T0 };
  sim.applySnapshot(snap(rooms, agents, outer), clock.now);
  return { sim, clock };
}

function run(sim: Sim, clock: { now: number }, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    clock.now += 1000 / 30;
    sim.update(1 / 30, clock.now);
    each?.();
  }
}

describe('resort + layoff como khu ngoài', () => {
  it('layoff vai nhà kho riêng (không chiếm ô dãy nhà), resort là khu ngoài trời phía nam', () => {
    try {
      const { sim } = mk(true, []);
      const lo = sim.rooms.get(LAYOFF_ROOM)!;
      expect(lo.slot).toBe(OUTER_SLOT);
      expect(lo.layout.rect).toEqual(warehouseRect(sim.building.cols));
      // dãy nhà chỉ còn phòng làm việc: 1 cột dự án (3 cột)
      expect(sim.building.cols).toBe(3);
      expect(sim.roomOf(RESORT_ROOM)!.layout.rect).toEqual(resortRect(sim.building.cols));
      expect(sim.building.grid.h).toBeGreaterThan(40);
    } finally {
      setCoreOptions(null);
    }
  });

  it('tắt: layoff là phòng thường trong dãy, không có khu ngoài', () => {
    const { sim } = mk(false, []);
    expect(sim.rooms.get(LAYOFF_ROOM)!.slot).toBeGreaterThanOrEqual(0);
    expect(sim.building.hasOuter).toBe(false);
  });

  it('nhân vật layoff ngồi yên trong nhà kho, không đi lang thang, không vào hội', () => {
    try {
      const others = [agent('w1', '/proj/a'), agent('w2', '/proj/a')];
      const off = agent('off1', LAYOFF_ROOM, { rest: { zone: 'layoff', since: T0 - 86_400_000 }, statusSince: T0 });
      const off2 = agent('off2', LAYOFF_ROOM, { rest: { zone: 'layoff', since: T0 - 86_400_000 }, statusSince: T0 });
      const { sim, clock } = mk(true, [...others, off, off2]);
      const wh = sim.rooms.get(LAYOFF_ROOM)!.layout.rect;
      run(sim, clock, 90); // đi từ thang máy tới kho
      const seen = new Set<string>();
      run(sim, clock, 480, () => {
        for (const id of ['off1', 'off2']) {
          const ch = sim.chars.get(id)!;
          expect(inRect(wh, ch.tx, ch.ty), `${id} ra khỏi kho tại (${ch.tx},${ch.ty})`).toBe(true);
          expect(ch.gathering).toBeFalsy();
          seen.add(`${id}:${ch.atSpot}`);
        }
      });
      expect([...seen].some((k) => !k.endsWith(':null'))).toBe(true);
      // thỉnh thoảng đổi chỗ ngồi (ghế đẩu/thùng) nhưng chỉ trong kho
      expect(seen.size).toBeGreaterThan(2);
    } finally {
      setCoreOptions(null);
    }
  });

  it('nhân vật resort chỉ hoạt động trong khu resort', () => {
    try {
      const others = [agent('w1', '/proj/a'), agent('w2', '/proj/a'), agent('w3', '/proj/a')];
      const rel = [agent('r1', RESORT_ROOM, { rest: { zone: 'resort', since: T0 }, statusSince: T0 }), agent('r2', RESORT_ROOM, { rest: { zone: 'resort', since: T0 }, statusSince: T0 })];
      const { sim, clock } = mk(true, [...others, ...rel]);
      const rs = sim.roomOf(RESORT_ROOM)!.layout.rect;
      run(sim, clock, 90);
      for (const id of ['r1', 'r2']) expect(inRect(rs, sim.chars.get(id)!.tx, sim.chars.get(id)!.ty), `${id} chưa tới resort`).toBe(true);
      const moved = new Set<string>();
      run(sim, clock, 480, () => {
        for (const id of ['r1', 'r2']) {
          const ch = sim.chars.get(id)!;
          expect(inRect(rs, ch.tx, ch.ty), `${id} ra khỏi resort tại (${ch.tx},${ch.ty})`).toBe(true);
          expect(ch.gathering).toBeFalsy();
          moved.add(`${id}:${ch.atSpot}`);
        }
      });
      // thỉnh thoảng đổi chỗ (nằm ghế, ra quầy) trong chính khu resort
      expect(moved.size).toBeGreaterThan(2);
    } finally {
      setCoreOptions(null);
    }
  });

  it('khi toà nhà rộng thêm, nhà kho dời theo mép đông và người trong đó dời cùng', () => {
    try {
      const off = agent('off1', LAYOFF_ROOM, { rest: { zone: 'layoff', since: T0 - 86_400_000 }, statusSince: T0 });
      const { sim, clock } = mk(true, [off]);
      run(sim, clock, 90);
      const before = sim.rooms.get(LAYOFF_ROOM)!.layout.rect.x;
      sim.applySnapshot(snap([...rooms, room('/proj/b', 3), room('/proj/c', 4)], [off]), clock.now);
      expect(sim.building.cols).toBe(4);
      const wh = sim.rooms.get(LAYOFF_ROOM)!.layout.rect;
      expect(wh.x).toBe(before + COL_W);
      const ch = sim.chars.get('off1')!;
      expect(inRect(wh, ch.tx, ch.ty)).toBe(true);
    } finally {
      setCoreOptions(null);
    }
  });
});

describe('core.minimal: só a copa; praia larga', () => {
  it('trabalhadores ociosos não vão à praia nem ao lounge; quem descansa (RELAX) se espalha pela faixa', () => {
    try {
      const mkMin = (agents: AgentInfo[]) => {
        const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }), null);
        const clock = { now: T0 };
        const s = snap(rooms, agents, true);
        s.meta.office = { zones: [], core: { restroom: false, loungeAsResort: true, minimal: true } };
        sim.applySnapshot(s, clock.now);
        return { sim, clock };
      };
      const workers = Array.from({ length: 6 }, (_, i) => agent(`w${i}`, '/proj/a'));
      const relax = Array.from({ length: 10 }, (_, i) => agent(`r${i}`, RESORT_ROOM));
      const { sim, clock } = mkMin([...workers, ...relax]);
      expect(sim.building.core.map((a) => a.id)).toEqual(['core:copa']);
      const rs = resortRect(sim.building.cols);
      let workerInResort = false;
      run(sim, clock, 150, () => {
        for (const w of workers) {
          const c = sim.chars.get(w.id);
          if (c && !c.gone && c.ty >= rs.y + 2) workerInResort = true;
        }
      });
      expect(workerInResort).toBe(false);
      const xs = relax.map((r) => sim.chars.get(r.id)!).filter((c) => !c.gone).map((c) => c.tx);
      expect(xs.length).toBe(10);
      for (const c of relax.map((r) => sim.chars.get(r.id)!)) expect(c.ty).toBeGreaterThanOrEqual(rs.y);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(rs.w * 0.25);
    } finally {
      setCoreOptions(null);
    }
  });
});

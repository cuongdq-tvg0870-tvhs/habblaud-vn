// Chuyến giao tiếp per-agent: Lead đi giao việc, subagent đi giao kết quả, chờ người dùng xếp hàng trước bàn Đại ca, timeout.
import { describe, expect, it } from 'vitest';
import type { AgentInfo, AgentTaskInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types';
import type { Appearance, ArtModule, RoomTheme } from '../../art/api';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { setCoreOptions, RESORT_ROOM, LAYOFF_ROOM } from '../layout/core';
import { inRect } from '../layout/geometry';
import { Sim } from './sim';
import { clip, slotTiles, taskTransitions, waitingOrder } from './trips';

const theme: RoomTheme = { carpet: '#4f6d8f', carpet2: '#486685', wall: { base: '#e6e2da', trim: '#9a8f80', pattern: 'plain' }, accent: '#3f7fd8', deskVariant: 'wood', chairVariant: 'black' };
const appearance: Appearance = { skin: '#f0c8a0', hair: '#3a2a20', hairStyle: 'short', eyes: '#222', top: '#3f7fd8', topAccent: '#fff', topStyle: 'tshirt', bottom: '#333', shoes: '#111', accessory: 'none', accessoryColor: '#000', lanyard: null, look: 'm' };
const art = { appearanceFromSeed: () => appearance, roomTheme: () => theme } as unknown as ArtModule;
const T0 = 1_700_000_000_000;

const OPS = 'role:ops';
const DEV = 'role:dev';
const BOSS = 'role:boss';

function room(id: string, slot: number): RoomInfo {
  return { id, name: id, path: id, slot, seed: slot * 99 + 7, createdAt: T0 };
}

function task(id: string, status: AgentTaskInfo['status'], extra: Partial<AgentTaskInfo> = {}): AgentTaskInfo {
  return { id, kind: 'sub', title: `tarefa ${id}`, status, startedAt: T0, lastEventAt: T0, ...extra };
}

function agent(id: string, roomId: string, status: AgentInfo['status'], extra: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId,
    name: id,
    look: 'f',
    role: id,
    sessionId: `s-${id}`,
    account: '.claude',
    status,
    recent: [],
    tasks: [],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: id.length * 1234567 + id.charCodeAt(0),
    taskList: [],
    ...extra,
  };
}

const boss = (): AgentInfo => agent('boss', BOSS, 'idle', { npc: true, taskList: undefined });
const lead = (extra: Partial<AgentInfo> = {}): AgentInfo => agent('lead', OPS, 'working', { taskList: [task('s-lead', 'working', { kind: 'main' })], ...extra });
const coder = (status: AgentInfo['status'], tasks: AgentTaskInfo[] = [], extra: Partial<AgentInfo> = {}): AgentInfo =>
  agent('coder', DEV, status, { deliverTo: 'lead', taskList: tasks, ...extra });

function snap(agents: AgentInfo[], rev: number): OfficeSnapshot {
  return {
    rev,
    serverTime: T0,
    rooms: [room(OPS, 0), room(DEV, 1), room(BOSS, 2)],
    agents,
    accounts: [{ id: '.claude', short: 'C', name: 'C', color: '#f08a3c', configDir: '~/.claude', sessions: 1, usageStatus: 'ok' }],
    meta: { demo: true, sources: [], startedAt: T0, version: 't' },
  };
}

function run(sim: Sim, clock: { now: number }, seconds: number, until?: () => boolean): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    clock.now += 1000 / 30;
    sim.update(1 / 30, clock.now);
    if (until?.()) return;
  }
}

function setup(first: AgentInfo[]): { sim: Sim; clock: { now: number } } {
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }));
  const clock = { now: T0 };
  sim.applySnapshot(snap(first, 1), clock.now);
  run(sim, clock, 4);
  return { sim, clock };
}

const dist = (a: { tx: number; ty: number }, b: { tx: number; ty: number }): number => Math.abs(a.tx - b.tx) + Math.abs(a.ty - b.ty);

describe('trips (funções puras)', () => {
  it('clip corta em 40 e normaliza espaços', () => {
    expect(clip('  a   b ')).toBe('a b');
    expect(clip('x'.repeat(80)).length).toBe(40);
    expect(clip('x'.repeat(80)).endsWith('…')).toBe(true);
  });
  it('taskTransitions: só subagentes, novo em andamento e concluído uma vez', () => {
    const prev = new Map<string, AgentTaskInfo['status']>([['a', 'working']]);
    const list = [task('a', 'done'), task('b', 'working'), task('c', 'idle'), task('m', 'working', { kind: 'main' }), task('d', 'done')];
    expect(taskTransitions(prev, list).map((t) => `${t.task.id}:${t.type}`)).toEqual(['a:done', 'b:new', 'd:done']);
    expect(taskTransitions(new Map([['a', 'done']]), [task('a', 'done')])).toEqual([]);
  });
  it('waitingOrder: quem espera há mais tempo primeiro; hoje desempata por id', () => {
    expect(waitingOrder([{ id: 'b', since: 5 }, { id: 'a', since: 9 }, { id: 'c', since: 5 }])).toEqual(['b', 'c', 'a']);
  });
  it('slotTiles: sem o próprio ponto, mais perto primeiro, só ô abertos', () => {
    const t = slotTiles({ x: 5, y: 5 }, (x, y) => !(x === 6 && y === 5), 2);
    expect(t.find((p) => p.x === 5 && p.y === 5)).toBeUndefined();
    expect(t.find((p) => p.x === 6 && p.y === 5)).toBeUndefined();
    expect(Math.abs(t[0].x - 5) + Math.abs(t[0].y - 5)).toBe(1);
  });
});

describe('chuyến per-agent no mundo', () => {
  it('Lead vai até a mesa do subagente ao delegar e volta ao lugar', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle')]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    expect(L.atSpot).toBe(L.homeSpot);
    const homeL = L.homeSpot;
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })])], 2), clock.now);
    let nearest = Infinity;
    let bubble = '';
    run(sim, clock, 35, () => {
      if (L.bubbleText && now() < L.bubbleUntil) bubble = L.bubbleText;
      nearest = Math.min(nearest, dist(L, C));
      return false;
    });
    function now(): number {
      return clock.now;
    }
    expect(bubble).toBe('tarefa t1');
    expect(nearest).toBeLessThanOrEqual(3);
    expect(L.tripKey).toBeNull();
    expect(L.atSpot).toBe(homeL);
    // nenhuma chuyến duplicada ao reaplicar o mesmo snapshot
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })])], 3), clock.now);
    expect(L.trips.length).toBe(0);
    expect(L.tripKey).toBeNull();
  });

  it('subagente de resort/kho volta à mesa (sala do papel) e o Lead vai até lá', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle', [], { roomId: 'role:resort', rest: { zone: 'resort', since: T0 } })]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })])], 2), clock.now);
    run(sim, clock, 40);
    expect(C.roomId).toBe(DEV);
    expect(C.atSpot).toBe(C.homeSpot);
    expect(L.atSpot).toBe(L.homeSpot);
  });

  it('subagente cheio de tarefas: Lead vai a no máximo 3 vezes e mostra ×N acima disso', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle')]);
    const L = sim.chars.get('lead')!;
    const many = ['t1', 't2', 't3', 't4', 't5'].map((id) => task(id, 'working', { callerId: 's-lead' }));
    sim.applySnapshot(snap([boss(), lead(), coder('working', many)], 2), clock.now);
    const texts = new Set<string>();
    run(sim, clock, 40, () => {
      if (L.bubbleText) texts.add(L.bubbleText);
      return false;
    });
    expect(texts.has('×5')).toBe(true);
    expect(texts.size).toBe(1);
  });

  it('subagente leva o resultado ao Lead quando a tarefa acaba e volta à própria mesa', () => {
    const t = (s: AgentTaskInfo['status']) => [task('t1', s, { callerId: 's-lead' })];
    const { sim, clock } = setup([boss(), lead(), coder('working', t('working'))]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    run(sim, clock, 30); // a chuyến do Lead não existe: o primeiro snapshot é só referência
    sim.applySnapshot(snap([boss(), lead(), coder('idle', t('done'))], 3), clock.now);
    let nearest = Infinity;
    let bubble = '';
    run(sim, clock, 35, () => {
      if (C.bubbleText) bubble = C.bubbleText;
      nearest = Math.min(nearest, dist(L, C));
      return false;
    });
    expect(bubble).toBe('tarefa t1');
    expect(nearest).toBeLessThanOrEqual(3);
    expect(C.gone).toBe(false);
    expect(C.roomId).toBe(DEV);
    expect(C.atSpot).toBe(C.homeSpot);
    expect(C.tripKey).toBeNull();
  });

  it('timeout: chuyến travada é abandonada e o personagem volta à mesa', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle')]);
    const L = sim.chars.get('lead')!;
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' }), task('t2', 'working', { callerId: 's-lead' })])], 2), clock.now);
    run(sim, clock, 1);
    expect(L.tripKey).not.toBeNull();
    L.tripUntil = clock.now + 300;
    run(sim, clock, 1);
    expect(L.tripKey).toBeNull();
    expect(L.trips.length).toBe(0);
    run(sim, clock, 25);
    expect(L.atSpot).toBe(L.homeSpot);
  });

  it('Đại ca vai até a mesa do Lead e volta à sala dele', () => {
    const { sim, clock } = setup([{ ...boss(), activity: { id: 'd0', kind: 'respond', icon: '💬', text: 'oi', at: T0 } }, lead()]);
    const B = sim.chars.get('boss')!;
    const L = sim.chars.get('lead')!;
    const home = B.homeSpot;
    sim.applySnapshot(
      snap([{ ...boss(), status: 'working', activity: { id: 'd1', kind: 'delegate', icon: '📋', text: 'Delegou', detail: 'faça X', at: T0, toId: 'lead' } }, lead()], 2),
      clock.now,
    );
    let nearest = Infinity;
    run(sim, clock, 40, () => {
      nearest = Math.min(nearest, dist(B, L));
      return false;
    });
    expect(nearest).toBeLessThanOrEqual(3);
    expect(B.tripKey).toBeNull();
    expect(B.roomId).toBe(BOSS);
    expect(B.atSpot).toBe(home);
  });

  it('chờ người dùng: đi tới phòng Đại ca, xếp hàng không chồng nhau, hết chờ thì về bàn', () => {
    const w = (since: number) => ({ waitingFor: 'duyệt', statusSince: since });
    const { sim, clock } = setup([boss(), lead(), coder('working', [])]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    const B = sim.chars.get('boss')!;
    sim.applySnapshot(snap([boss(), lead({ status: 'waiting', ...w(T0 + 1) }), coder('waiting', [], w(T0 + 2))], 2), clock.now);
    run(sim, clock, 40);
    for (const c of [L, C]) {
      expect(c.mode).toBe('wait');
      expect(c.roomId === OPS || c.roomId === DEV).toBe(true);
      expect(c.pose).toBe('raise_hand');
      expect(dist(c, B)).toBeLessThanOrEqual(7);
      expect(c.atSpot).toBeNull();
    }
    expect(dist(L, C)).toBeGreaterThan(0);
    // quem esperou primeiro fica mais perto do Đại ca
    expect(dist(L, B)).toBeLessThanOrEqual(dist(C, B));
    // hết chờ: quay về bàn
    sim.applySnapshot(snap([boss(), lead({ status: 'working' }), coder('working', [])], 3), clock.now);
    run(sim, clock, 40);
    expect(L.atSpot).toBe(L.homeSpot);
    expect(C.atSpot).toBe(C.homeSpot);
  });

  it('hai chuyến ngược chiều cùng lúc: chỉ một người đi, người kia chờ ở bàn, xong cả hai về đúng chỗ', () => {
    const t = (s: AgentTaskInfo['status']) => [task('t1', s, { callerId: 's-lead' })];
    const { sim, clock } = setup([boss(), lead(), coder('working', t('working'))]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    run(sim, clock, 3);
    // Coder xong việc cũ (giao kết quả) đồng thời Lead giao việc mới cho Coder
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'done', { callerId: 's-lead' }), task('t2', 'working', { callerId: 's-lead' })])], 3), clock.now);
    const bubbles = new Set<string>();
    let lMoved = 0;
    let cMoved = 0;
    const l0 = { tx: L.tx, ty: L.ty };
    const c0 = { tx: C.tx, ty: C.ty };
    let lTiles = 0;
    let cTiles = 0;
    let lp = { ...l0 };
    let cp = { ...c0 };
    run(sim, clock, 40, () => {
      if (L.tx !== lp.tx || L.ty !== lp.ty) lTiles++;
      if (C.tx !== cp.tx || C.ty !== cp.ty) cTiles++;
      lp = { tx: L.tx, ty: L.ty };
      cp = { tx: C.tx, ty: C.ty };
      if (L.bubbleText && clock.now < L.bubbleUntil) bubbles.add(`L:${L.bubbleText}`);
      if (C.bubbleText && clock.now < C.bubbleUntil) bubbles.add(`C:${C.bubbleText}`);
      return false;
    });
    lMoved = lTiles;
    cMoved = cTiles;
    // đúng một người đi xa; người kia gần như đứng yên tại bàn
    expect(Math.min(lMoved, cMoved)).toBeLessThanOrEqual(2);
    expect(Math.max(lMoved, cMoved)).toBeGreaterThan(3);
    expect(bubbles.size).toBeGreaterThanOrEqual(2);
    expect(L.tripKey).toBeNull();
    expect(C.tripKey).toBeNull();
    expect(L.hostFor).toBeNull();
    expect(C.hostFor).toBeNull();
    expect(L.trips.length + C.trips.length).toBe(0);
    expect(L.atSpot).toBe(L.homeSpot);
    expect(C.atSpot).toBe(C.homeSpot);
  });

  it('người nhận đang lang thang: về bàn và chờ, người đi tới bàn, không đổi đích liên tục', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle')]);
    const L = sim.chars.get('lead')!;
    const C = sim.chars.get('coder')!;
    // ép Coder rời bàn đi lang thang
    sim.interrupt(C);
    C.queue.push({ t: 'go', tx: C.tx + 6, ty: C.ty + 2 });
    run(sim, clock, 2);
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })])], 2), clock.now);
    run(sim, clock, 0.1);
    expect(C.hostFor?.id).toBe('lead');
    const deskC = sim.spots.get(C.homeSpot)!;
    let hosted = false;
    let nearDesk = Infinity;
    let moves = 0;
    let prev = `${L.tx},${L.ty}`;
    run(sim, clock, 35, () => {
      if (C.atSpot === C.homeSpot && C.hostFor) hosted = true;
      nearDesk = Math.min(nearDesk, Math.abs(L.tx - deskC.tx) + Math.abs(L.ty - deskC.ty));
      const cur = `${L.tx},${L.ty}`;
      if (cur !== prev) moves++;
      prev = cur;
      return false;
    });
    expect(hosted).toBe(true);
    expect(nearDesk).toBeLessThanOrEqual(3);
    expect(C.hostFor).toBeNull();
    expect(L.tripKey).toBeNull();
    expect(C.atSpot).toBe(C.homeSpot);
    expect(L.atSpot).toBe(L.homeSpot);
  });

  it('người nhận chờ khách quá hạn: hostFor bị bỏ và về bàn bình thường', () => {
    const { sim, clock } = setup([boss(), lead(), coder('idle')]);
    const C = sim.chars.get('coder')!;
    sim.applySnapshot(snap([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })])], 2), clock.now);
    run(sim, clock, 0.2);
    expect(C.hostFor).not.toBeNull();
    C.hostFor!.until = clock.now + 100;
    run(sim, clock, 3);
    expect(C.hostFor).toBeNull();
    run(sim, clock, 20);
    expect(C.atSpot).toBe(C.homeSpot);
  });

  it('sem per-agent (sem taskList) o agente que espera continua na própria mesa', () => {
    const { sim, clock } = setup([agent('solo', OPS, 'working', { taskList: undefined }), boss()]);
    const S = sim.chars.get('solo')!;
    sim.applySnapshot(snap([agent('solo', OPS, 'waiting', { taskList: undefined, waitingFor: 'x', statusSince: T0 + 5 }), boss()], 2), clock.now);
    run(sim, clock, 20);
    expect(S.atSpot).toBe(S.homeSpot);
    expect(S.pose).toBe('raise_hand');
  });
});

describe('chuyến luôn hẹn ở bàn phòng làm việc (không vào resort/kho)', () => {
  const resting = (zone: 'resort' | 'layoff', work: string): Partial<AgentInfo> => ({ roomId: zone === 'resort' ? RESORT_ROOM : LAYOFF_ROOM, workRoom: work, rest: { zone, since: T0 } });
  const snapR = (agents: AgentInfo[], rev: number): OfficeSnapshot => ({
    ...snap(agents, rev),
    rooms: [room(OPS, 0), room(DEV, 1), room(BOSS, 2), room(RESORT_ROOM, 3), room(LAYOFF_ROOM, 4)],
    meta: { demo: true, sources: [], startedAt: T0, version: 't', office: { zones: [], core: { restroom: true, loungeAsResort: true } } },
  });
  function setupR(first: AgentInfo[]): { sim: Sim; clock: { now: number } } {
    const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }));
    const clock = { now: T0 };
    sim.applySnapshot(snapR(first, 1), clock.now);
    run(sim, clock, 60);
    return { sim, clock };
  }
  const inOuter = (sim: Sim, c: { tx: number; ty: number }): boolean => sim.building.outer.some((a) => inRect(a.rect, c.tx, c.ty));

  it('(a) subagente no resort, Lead delega: ele volta à mesa, Lead vai lá, ninguém do trajeto do Lead entra no resort', () => {
    try {
      const { sim, clock } = setupR([boss(), lead(), coder('idle', [], resting('resort', DEV))]);
      const L = sim.chars.get('lead')!;
      const C = sim.chars.get('coder')!;
      expect(inOuter(sim, C)).toBe(true);
      sim.applySnapshot(snapR([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })], { roomId: RESORT_ROOM, workRoom: DEV, rest: { zone: 'resort', since: T0 } })], 2), clock.now);
      let nearest = Infinity;
      let leadOuter = false;
      let cWorked = false;
      run(sim, clock, 45, () => {
        nearest = Math.min(nearest, dist(L, C));
        if (inOuter(sim, L)) leadOuter = true;
        if (C.roomId === DEV && C.atSpot === C.homeSpot) cWorked = true;
        return false;
      });
      expect(cWorked).toBe(true);
      expect(nearest).toBeLessThanOrEqual(3);
      expect(leadOuter).toBe(false);
      expect(L.atSpot).toBe(L.homeSpot);
    } finally {
      setCoreOptions(null);
    }
  });

  it('(b) Đại ca giao việc khi Lead ở resort: Lead về bàn, Đại ca không vào resort, gặp nhau ở Operations', () => {
    try {
      const { sim, clock } = setupR([{ ...boss(), activity: { id: 'd0', kind: 'respond', icon: '💬', text: 'oi', at: T0 } }, lead(resting('resort', OPS)), coder('idle')]);
      const B = sim.chars.get('boss')!;
      const L = sim.chars.get('lead')!;
      expect(inOuter(sim, L)).toBe(true);
      sim.applySnapshot(
        snapR([{ ...boss(), status: 'working', activity: { id: 'd1', kind: 'delegate', icon: '📋', text: 'Delegou', detail: 'faça X', at: T0, toId: 'lead' } }, lead(resting('resort', OPS)), coder('idle')], 2),
        clock.now,
      );
      let nearest = Infinity;
      let bossOuter = false;
      run(sim, clock, 50, () => {
        if (inOuter(sim, B)) bossOuter = true;
        if (L.roomId === OPS && !inOuter(sim, L)) nearest = Math.min(nearest, dist(L, B));
        return false;
      });
      expect(bossOuter).toBe(false);
      expect(L.roomId === OPS || L.roomId === RESORT_ROOM).toBe(true);
      expect(nearest).toBeLessThanOrEqual(3);
      expect(B.atSpot).toBe(B.homeSpot);
    } finally {
      setCoreOptions(null);
    }
  });

  it('(c) alvo no layoff: não cria chuyến', () => {
    try {
      const { sim, clock } = setupR([boss(), lead(), coder('idle', [], resting('layoff', DEV))]);
      const L = sim.chars.get('lead')!;
      sim.applySnapshot(snapR([boss(), lead(), coder('working', [task('t1', 'working', { callerId: 's-lead' })], resting('layoff', DEV))], 2), clock.now);
      run(sim, clock, 3);
      expect(L.trips.length).toBe(0);
      expect(L.tripKey).toBeNull();
      expect(L.tripSeen.size).toBe(0);
    } finally {
      setCoreOptions(null);
    }
  });

  it('(d) subagente entrega o resultado com o Lead no resort: Lead volta à mesa antes', () => {
    try {
      const t = (s: AgentTaskInfo['status']) => [task('t1', s, { callerId: 's-lead' })];
      const { sim, clock } = setupR([boss(), lead(resting('resort', OPS)), coder('working', t('working'))]);
      const L = sim.chars.get('lead')!;
      const C = sim.chars.get('coder')!;
      sim.applySnapshot(snapR([boss(), lead(resting('resort', OPS)), coder('idle', t('done'))], 3), clock.now);
      let nearest = Infinity;
      run(sim, clock, 45, () => {
        if (L.roomId === OPS && !inOuter(sim, L)) nearest = Math.min(nearest, dist(L, C));
        return false;
        expect(inOuter(sim, C)).toBe(false);
      });
      expect(nearest).toBeLessThanOrEqual(3);
    } finally {
      setCoreOptions(null);
    }
  });

  // subagente "clássico" (kind 'sub' com parentId) entregando o resultado ao pai que descansa (core.minimal)
  const snapM = (agents: AgentInfo[], rev: number): OfficeSnapshot => ({
    ...snapR(agents, rev),
    meta: { demo: true, sources: [], startedAt: T0, version: 't', office: { zones: [], core: { restroom: true, loungeAsResort: false, minimal: true } } },
  });
  const sub = (status: AgentInfo['status']): AgentInfo => agent('lead:s1', OPS, status, { kind: 'sub', parentId: 'lead', name: 'Beto', title: 'Mapear', taskList: undefined });

  for (const zone of ['resort', 'layoff'] as const) {
    it(`(e) subagente entrega ao pai no ${zone} (minimal): não sai do prédio atrás dele e termina`, () => {
      try {
        const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }));
        const clock = { now: T0 };
        const L0 = lead({ ...resting(zone, OPS), taskList: undefined });
        sim.applySnapshot(snapM([boss(), L0], 1), clock.now);
        run(sim, clock, 60);
        const L = sim.chars.get('lead')!;
        expect(L.roomId).toBe(zone === 'resort' ? RESORT_ROOM : LAYOFF_ROOM);
        sim.applySnapshot(snapM([boss(), L0, sub('working')], 2), clock.now);
        const S = sim.chars.get('lead:s1')!;
        run(sim, clock, 60, () => S.atSpot !== null && S.atSpot === S.homeSpot && !S.step && !S.queue.length);
        sim.applySnapshot(snapM([boss(), L0, sub('done')], 3), clock.now);
        let subOuter = false;
        let subInRest = false;
        const restRoom = sim.rooms.get(L.roomId);
        run(sim, clock, 90, () => {
          if (S.gone) return true;
          if (inOuter(sim, S)) subOuter = true;
          if (restRoom && inRect(restRoom.layout.rect, S.tx, S.ty)) subInRest = true;
          return false;
        });
        expect(subOuter).toBe(false);
        expect(subInRest).toBe(false);
        run(sim, clock, 60, () => !sim.chars.has('lead:s1'));
        expect(sim.chars.has('lead:s1')).toBe(false);
      } finally {
        setCoreOptions(null);
      }
    });
  }
});

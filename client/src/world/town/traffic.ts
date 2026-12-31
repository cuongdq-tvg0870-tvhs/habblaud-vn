// Trânsito e pedestres da cidade (core.city). PURO (sem DOM): carros seguem as faixas, param no semáforo
// vermelho/amarelo, na faixa de pedestres ocupada e atrás do carro da frente; o ônibus para no ponto.
// Os NPCs andam só nas calçadas da cidade e nunca entram na simulação dos agentes.
import { mulberry32 } from '../../../../shared/hash';
import { laneAt, signalAt, type Lane, type PxRect, type TownLayout, type Walk } from './layout';

export type CarKind = 'car' | 'taxi' | 'truck' | 'fire' | 'bike';

export interface TownCar {
  lane: Lane;
  /** Distância (px) da FRENTE do carro ao início da faixa. */
  s: number;
  speed: number;
  max: number;
  len: number;
  variant: number;
  bus: boolean;
  /** Tipo de veículo (ausente = carro comum). */
  kind?: CarKind;
  /** Fim da parada no ponto (ms). */
  dwellUntil: number;
  served: boolean;
}

export type WalkerKind = 'walker' | 'jogger' | 'dog';

export interface Walker {
  walk: Walk;
  kind?: WalkerKind;
  /** Leva sacola (cliente que passou numa loja). */
  bag?: boolean;
  /** 0..1 ao longo do trecho. */
  u: number;
  dir: 1 | -1;
  speed: number;
  pauseUntil: number;
  look: number;
  /** Fase do passo (px andados). */
  step: number;
}

/** Criança brincando no parquinho (só efeito do render). */
export interface Kid {
  rect: PxRect;
  x: number;
  y: number;
  tx: number;
  ty: number;
  look: number;
  pauseUntil: number;
  step: number;
}

/** Cliente que sai de uma porta, fica um instante na frente e volta (só efeito do render). */
export interface Visitor {
  door: { x: number; y: number; w: number };
  /** 0 dentro, 1 saindo, 2 parado na frente, 3 voltando. */
  state: 0 | 1 | 2 | 3;
  since: number;
  until: number;
  look: number;
  off: number;
  bag: boolean;
}

const ACCEL = 60;
const BRAKE = 140;
const GAP = 10;
export const MAX_CARS = 38;
export const WALKERS = 18;
export const JOGGERS = 4;
export const DOG_WALKERS = 3;
export const KIDS = 5;
export const VISITORS = 8;
/** Teto de NPC (pessoas) da cidade. */
export const MAX_NPC = 40;
const LEN: Record<CarKind, number> = { car: 34, taxi: 34, truck: 48, fire: 54, bike: 16 };

export class Traffic {
  cars: TownCar[] = [];
  walkers: Walker[] = [];
  kids: Kid[] = [];
  visitors: Visitor[] = [];
  private nextFire = 60000;
  /** Alguém (agente) está na faixa de pedestres do resort: os carros esperam. */
  crossBusy = false;
  private nextSpawn = new Map<string, number>();
  private rng: () => number;

  constructor(
    readonly town: TownLayout,
    seed = 1,
  ) {
    this.rng = mulberry32(0x5eed + seed);
    const n = Math.min(WALKERS, town.walks.length * 2);
    const mk = (walk: Walk, kind: WalkerKind, speed: number): Walker => ({ walk, kind, u: this.rng(), dir: this.rng() < 0.5 ? 1 : -1, speed, pauseUntil: 0, look: Math.floor(this.rng() * 1e6), step: 0, bag: kind === 'walker' && this.rng() < 0.3 });
    const any = (list: readonly Walk[]) => list[Math.floor(this.rng() * list.length)];
    for (let i = 0; i < n; i++) this.walkers.push(mk(any(town.walks), 'walker', 12 + this.rng() * 10));
    const runs = town.trails.length ? [...town.trails, ...town.walks] : town.walks;
    if (runs.length) {
      for (let i = 0; i < JOGGERS; i++) this.walkers.push(mk(any(runs), 'jogger', 26 + this.rng() * 8));
      for (let i = 0; i < DOG_WALKERS; i++) this.walkers.push(mk(any(runs), 'dog', 11 + this.rng() * 5));
    }
    const pg = town.playgrounds;
    if (pg.length)
      for (let i = 0; i < KIDS; i++) {
        const rect = pg[i % pg.length];
        const x = rect.x + this.rng() * rect.w;
        const y = rect.y + this.rng() * rect.h;
        this.kids.push({ rect, x, y, tx: x, ty: y, look: Math.floor(this.rng() * 1e6), pauseUntil: 0, step: 0 });
      }
    const doors = [...town.entrances];
    for (let i = 0; i < VISITORS && doors.length; i++) {
      const door = doors.splice(Math.floor(this.rng() * doors.length), 1)[0];
      this.visitors.push({ door, state: 0, since: 0, until: 1000 + this.rng() * 12000, look: Math.floor(this.rng() * 1e6), off: (this.rng() - 0.5) * 28, bag: false });
    }
  }

  /** Sinal visto por um carro na parada (o tempo já leva a defasagem do cruzamento). */
  signal(light: number, axis: 'h' | 'v', now: number): 'g' | 'y' | 'r' {
    if (light < 0) return this.crossBusy ? 'r' : 'g';
    const it = this.town.intersections[light];
    return it ? signalAt(axis, now + it.offset) : 'g';
  }

  update(now: number, dtRaw: number): void {
    const dt = Math.min(0.1, Math.max(0, dtRaw));
    this.spawn(now);
    // carros por faixa, do mais adiantado para trás (o da frente limita o de trás)
    const byLane = new Map<Lane, TownCar[]>();
    for (const c of this.cars) {
      let l = byLane.get(c.lane);
      if (!l) byLane.set(c.lane, (l = []));
      l.push(c);
    }
    for (const list of byLane.values()) {
      list.sort((a, b) => b.s - a.s);
      for (let i = 0; i < list.length; i++) this.step(list[i], i > 0 ? list[i - 1] : null, now, dt);
    }
    if (this.cars.length) this.cars = this.cars.filter((c) => c.s - c.len < c.lane.len);
    for (const w of this.walkers) this.walk(w, now, dt);
    for (const k of this.kids) this.play(k, now, dt);
    for (const v of this.visitors) this.visit(v, now);
  }

  private play(k: Kid, now: number, dt: number): void {
    if (now < k.pauseUntil) return;
    const dx = k.tx - k.x;
    const dy = k.ty - k.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) {
      k.tx = k.rect.x + this.rng() * k.rect.w;
      k.ty = k.rect.y + this.rng() * k.rect.h;
      k.pauseUntil = now + 300 + this.rng() * 2200;
      return;
    }
    const sp = 18 * dt;
    k.x += (dx / d) * Math.min(sp, d);
    k.y += (dy / d) * Math.min(sp, d);
    k.step += sp;
  }

  /** Posição (px, pés) e fase de um cliente; `null` quando está dentro da loja. */
  visitorPos(v: Visitor, now: number): { x: number; y: number; step: number } | null {
    if (v.state === 0) return null;
    const cx = v.door.x;
    const y0 = v.door.y;
    const x1 = cx + v.off;
    const y1 = y0 + 10;
    const span = Math.max(1, v.until - v.since);
    if (v.state === 2) return { x: x1 + Math.sin(now / 900 + v.look) * 5, y: y1, step: 0 };
    const u = Math.max(0, Math.min(1, (now - v.since) / span));
    const k = v.state === 1 ? u : 1 - u;
    return { x: cx + (x1 - cx) * k, y: y0 + (y1 - y0) * k, step: Math.floor(now / 160) };
  }

  private visit(v: Visitor, now: number): void {
    if (now < v.until) return;
    v.since = now;
    if (v.state === 0) {
      v.state = 1;
      v.until = now + 1400;
      v.off = (this.rng() - 0.5) * 28;
    } else if (v.state === 1) {
      v.state = 2;
      v.until = now + 2000 + this.rng() * 5000;
      v.bag = this.rng() < 0.6;
    } else if (v.state === 2) {
      v.state = 3;
      v.until = now + 1400;
    } else {
      v.state = 0;
      v.until = now + 5000 + this.rng() * 18000;
    }
  }

  /** Limite (px de frente) até onde o carro pode chegar agora. */
  limitFor(c: TownCar, ahead: TownCar | null, now: number): number {
    let limit = Infinity;
    if (ahead) limit = ahead.s - ahead.len - GAP;
    for (const st of c.lane.stops) {
      const d = st.s - c.s;
      if (d < -1) continue;
      const sig = this.signal(st.light, st.axis, now);
      if (sig === 'g') continue;
      // no amarelo, quem já está em cima da linha segue
      if (sig === 'y' && d < 8) continue;
      limit = Math.min(limit, st.s);
      break;
    }
    if (c.bus && c.lane.bus && !c.served) {
      const d = c.lane.bus.s - c.s;
      if (d >= -1) limit = Math.min(limit, c.lane.bus.s);
    }
    return limit;
  }

  private step(c: TownCar, ahead: TownCar | null, now: number, dt: number): void {
    if (now < c.dwellUntil) return;
    const limit = this.limitFor(c, ahead, now);
    const room = limit - c.s;
    // velocidade que ainda permite parar a tempo: v² = 2·a·d
    const safe = room <= 0 ? 0 : Math.sqrt(2 * BRAKE * room);
    const want = Math.min(c.max, safe);
    c.speed = want > c.speed ? Math.min(want, c.speed + ACCEL * dt) : want;
    c.s = Math.min(c.s + c.speed * dt, Math.max(c.s, limit));
    if (c.bus && c.lane.bus && !c.served && Math.abs(c.lane.bus.s - c.s) < 1.5 && c.speed < 2) {
      c.served = true;
      c.dwellUntil = now + 3500;
    }
  }

  private clock = 0;
  private now(): number {
    return this.clock;
  }

  private spawn(now: number): void {
    this.clock = now;
    if (this.cars.length >= MAX_CARS) return;
    for (const lane of this.town.lanes) {
      const at = this.nextSpawn.get(lane.id);
      if (at === undefined) {
        // começa com alguns carros já na rua
        this.nextSpawn.set(lane.id, now + this.rng() * 8000);
        if (this.rng() < 0.6) this.add(lane, this.rng() * lane.len * 0.7);
        continue;
      }
      if (now < at) continue;
      this.nextSpawn.set(lane.id, now + 4000 + this.rng() * 10000);
      if (this.cars.some((c) => c.lane === lane && c.s - c.len < 30)) continue;
      this.add(lane, 0);
    }
  }

  private add(lane: Lane, s: number): void {
    if (this.cars.length >= MAX_CARS) return;
    const bus = !!lane.bus && this.rng() < 0.35;
    if (s > 0 && this.cars.some((c) => c.lane === lane && Math.abs(c.s - s) < 60)) return;
    let kind: CarKind = 'car';
    if (!bus) {
      const r = this.rng();
      const fireNow = this.cars.some((c) => c.kind === 'fire');
      if (r < 0.014 && !fireNow && this.now() >= this.nextFire) kind = 'fire';
      else if (r < 0.16) kind = 'taxi';
      else if (r < 0.26) kind = 'truck';
      else if (r < 0.36) kind = 'bike';
      if (kind === 'fire') this.nextFire = this.now() + 120000;
    }
    const len = bus ? 58 : LEN[kind];
    const max = bus ? 34 : kind === 'bike' ? 20 + this.rng() * 5 : kind === 'fire' ? 66 : kind === 'truck' ? 34 + this.rng() * 14 : 40 + this.rng() * 26;
    this.cars.push({ lane, s, speed: 30, max, len, variant: Math.floor(this.rng() * 6), bus, kind: bus ? 'car' : kind, dwellUntil: 0, served: false });
  }

  private walk(w: Walker, now: number, dt: number): void {
    if (now < w.pauseUntil) return;
    const len = Math.max(1, Math.abs(w.walk.x1 - w.walk.x0) + Math.abs(w.walk.y1 - w.walk.y0));
    w.u += (w.dir * w.speed * dt) / len;
    w.step += w.speed * dt;
    if (w.u >= 1 || w.u <= 0) {
      w.u = Math.max(0, Math.min(1, w.u));
      w.dir = w.dir > 0 ? -1 : 1;
      w.pauseUntil = now + (w.kind === 'jogger' ? 200 : 800 + this.rng() * 3000);
    } else if (w.kind !== 'jogger' && this.rng() < dt * 0.04) w.pauseUntil = now + 1500 + this.rng() * 2500; // para olhar a vitrine
  }
}

/** Posição (px) e sentido de um carro. */
export function carPose(c: TownCar): { x: number; y: number; dx: number; dy: number } {
  return laneAt(c.lane, c.s);
}

/** Posição (px, pés) de um pedestre. */
export function walkerPos(w: Walker): { x: number; y: number } {
  return { x: w.walk.x0 + (w.walk.x1 - w.walk.x0) * w.u, y: w.walk.y0 + (w.walk.y1 - w.walk.y0) * w.u };
}

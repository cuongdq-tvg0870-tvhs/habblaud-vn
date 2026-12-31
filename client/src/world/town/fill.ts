// Preenchimento denso da cidade (core.city): lotes, prédios de cada zona, equipamentos (estádio, piscina, feira...),
// vegetação e detalhes de rua. PURO e determinístico (semente em `rng`); nada daqui entra na grade dos agentes.
// Estratégia: cada quarteirão tem fileiras de lotes (`Target`); os prédios obrigatórios entram primeiro, depois as
// fileiras são preenchidas pela vocação da zona. Toda colocação passa por `blocked` (ruas, calçadas e o que já está
// ocupado), então nada se sobrepõe nem invade pista.
import { TILE } from '../constants';
import type { ExteriorProp, TileRect } from '../layout/types';
import { GROUP, makeBuilding, offFor, WIDTH } from './buildings';
import type { DetailKind, Facility, FacilityKind, Intersection, ParkedVehicle, PxRect, Road, TownBuilding, TownDetail, TownFx, TownKind, TownLayout, Walk, ZoneKind } from './layout';

const T = (n: number) => n * TILE;

export interface FillEnv {
  C: TileRect;
  B: TileRect;
  x1: number;
  y1: number;
  Wx: number;
  Ex: number;
  Ny: number;
  My: number;
  Sy: number;
  Ax: number;
  RW: number;
  SW: number;
  roads: Road[];
  sidewalks: TileRect[];
  intersections: Intersection[];
  lights: TownLayout['lights'];
  park: TownLayout['park'];
  busStop: { x: number; y: number };
  rng: () => number;
}

export interface FillResult {
  buildings: TownBuilding[];
  tables: TownLayout['tables'];
  parking: TownLayout['parking'];
  billboard: PxRect;
  facilities: Facility[];
  details: TownDetail[];
  parked: ParkedVehicle[];
  wires: TownLayout['wires'];
  fx: TownFx;
  entrances: TownLayout['entrances'];
  playgrounds: PxRect[];
  trails: Walk[];
  zones: TownLayout['zones'];
  props: ExteriorProp[];
}

interface Target {
  xa: number;
  xb: number;
  /** Linha (tile) da frente dos lotes; a base do prédio fica `off` px acima dela. */
  front: number;
  /** Tile mais ao norte que o telhado pode alcançar. */
  top: number;
}

/** Tamanho (tiles) de cada equipamento. */
export const FACILITY_SIZE: Record<FacilityKind, [number, number]> = {
  stadium: [18, 10],
  pitch: [16, 6],
  tennis: [10, 5],
  pool: [10, 6],
  playground: [7, 5],
  market: [15, 6],
  gas: [11, 6],
  schoolyard: [8, 5],
  rails: [28, 4],
  watertower: [4, 4],
  garden: [5, 4],
  orchard: [8, 5],
};

const RES_A: TownKind[] = ['house', 'townhouse', 'tilehouse', 'villa', 'townhouse', 'house', 'tilehouse', 'townhouse'];
const RES_B: TownKind[] = ['apartment', 'townhouse', 'apartment', 'villa', 'house', 'apartment', 'tilehouse'];
const COMM: TownKind[] = ['cafe', 'store', 'bakery', 'restaurant', 'mart', 'florist', 'barber', 'bank', 'cafe', 'store'];

export function populate(env: FillEnv): FillResult {
  const { C, B, x1, y1, Wx, Ex, Ny, My, Sy, Ax, RW, SW, roads, sidewalks, intersections, park, busStop, rng } = env;
  const seed = () => Math.floor(rng() * 1e9);
  const pick = <A>(a: readonly A[]): A => a[Math.floor(rng() * a.length)];
  const px = (r: TileRect): PxRect => ({ x: T(r.x), y: T(r.y), w: T(r.w), h: T(r.h) });
  const hit = (a: PxRect, b: PxRect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const grow = (r: PxRect, m: number): PxRect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
  const solid: PxRect[] = [...roads.map((r) => px(r.rect)), ...sidewalks.map(px)];
  const occ: PxRect[] = [{ x: T(B.x), y: T(B.y), w: T(5), h: T(5) }, px(C), grow(px(park.rect), 12), { x: env.busStop.x - 6, y: busStop.y - 40, w: 70, h: 46 }];
  const inB = (r: PxRect) => r.x >= T(B.x) + 4 && r.x + r.w <= T(x1) - 4 && r.y >= T(B.y) + 4 && r.y + r.h <= T(y1);
  const clash = (r: PxRect) => solid.some((s) => hit(r, s)) || occ.some((o) => hit(r, o));
  const blocked = (r: PxRect) => !inB(r) || clash(r);
  const onRoad = (x: number, y: number, m = 0) => roads.some((r) => { const p = px(r.rect); return x >= p.x - m && x < p.x + p.w + m && y >= p.y - m && y < p.y + p.h + m; });

  const buildings: TownBuilding[] = [];
  const tables: TownLayout['tables'] = [];
  const props: ExteriorProp[] = [];
  const entrances: TownLayout['entrances'] = [];
  const facilities: Facility[] = [];
  const details: TownDetail[] = [];
  const parked: ParkedVehicle[] = [];
  const playgrounds: PxRect[] = [];
  const trails: Walk[] = [];
  const wires: TownLayout['wires'] = [];
  const fx: TownFx = { flags: [], smoke: [], barber: [], sirens: [], glows: [], trains: [], pools: [] };
  const detail = (kind: DetailKind, x: number, y: number, s = seed()) => details.push({ kind, x: Math.round(x), y: Math.round(y), seed: s });
  let bid = 0;

  // ------------------------------------------------------------------ regiões (tiles)
  const xW1 = Wx - SW;
  const xE0 = Ex + RW + SW;
  const xN0 = Wx + RW + SW;
  const xN1 = Ax - SW;
  const nF = Ny - SW;
  const wTop = Ny + RW + SW;
  const mTop = My + RW + SW;
  const sTop = Sy + RW + SW;
  const tg = (xa: number, xb: number, front: number, top: number): Target => ({ xa, xb, front, top });
  const W1A = tg(B.x, xW1, nF, B.y + 1);
  const W1B = tg(B.x, xW1, nF - 10, B.y + 1);
  const N1A = tg(xN0, xN1, nF, B.y + 1);
  const N1B = tg(xN0, xN1, nF - 12, B.y + 1);
  const E1A = tg(xE0, x1, nF, B.y + 1);
  const E1B = tg(xE0, x1, nF - 12, B.y + 1);
  const W2A = tg(B.x, xW1, My - SW, wTop);
  const W2B = tg(B.x, xW1, My - SW - 9, wTop);
  const E2A = tg(xE0, x1, My - SW, wTop);
  const E2B = tg(xE0, x1, My - SW - 9, wTop);
  const W3A = tg(B.x, xW1, Sy - SW, mTop);
  const W3B = tg(B.x, xW1, Sy - SW - 10, mTop);
  const tallS = y1 - sTop >= 20;
  const W4A = tg(B.x, xW1, sTop + 8, sTop);
  const w4front = Math.min(sTop + 16, y1 - 5);
  const W4C = tg(B.x, xW1, w4front, tallS ? sTop + 9 : Math.max(sTop, w4front - 5));
  const E3S = tg(xE0, x1, mTop + 7, mTop);
  const rect = (x: number, y: number, w: number, h: number): TileRect => ({ x, y, w, h });
  const REG = {
    W1: rect(B.x, B.y, xW1 - B.x, nF - B.y),
    N1: rect(xN0, B.y, xN1 - xN0, nF - B.y),
    E1: rect(xE0, B.y, x1 - xE0, nF - B.y),
    W2: rect(B.x, wTop, xW1 - B.x, My - SW - wTop),
    E2: rect(xE0, wTop, x1 - xE0, My - SW - wTop),
    W3: rect(B.x, mTop, xW1 - B.x, Sy - SW - mTop),
    E3: rect(xE0, mTop, x1 - xE0, Sy - SW - mTop),
    W4: rect(B.x, sTop, xW1 - B.x, y1 - sTop),
    E4: rect(xE0, sTop, x1 - xE0, y1 - sTop),
  };
  const resH = tallS ? 9 : 0;
  const zones: TownLayout['zones'] = [
    { kind: 'residential', rect: REG.W1 },
    { kind: 'civic', rect: REG.N1 },
    { kind: 'civic', rect: REG.E1 },
    { kind: 'commercial', rect: REG.W2 },
    { kind: 'commercial', rect: REG.E2 },
    { kind: 'residential', rect: REG.W3 },
    { kind: 'commercial', rect: REG.E3 },
    { kind: 'residential', rect: rect(B.x, sTop, xW1 - B.x, resH) },
    { kind: 'civic', rect: rect(B.x, sTop + resH, xW1 - B.x, y1 - sTop - resH) },
    { kind: 'park', rect: REG.E4 },
    { kind: 'park', rect: rect(park.rect.x - 1, B.y, park.rect.w + 2, nF - B.y) },
  ];
  const zoneAt = (x: number, y: number): ZoneKind | null => {
    for (const z of zones) if (x >= T(z.rect.x) && x < T(z.rect.x + z.rect.w) && y >= T(z.rect.y) && y < T(z.rect.y + z.rect.h)) return z.kind;
    return null;
  };

  // ------------------------------------------------------------------ prédios
  const foot = (b: TownBuilding): PxRect => ({ x: b.x - 4, y: b.y - 8, w: b.w + 8, h: (b.yard ? b.yard.y + b.yard.h : b.base + 6) - (b.y - 8) });
  const make = (kind: TownKind, tx: number, w: number, t: Target): TownBuilding => makeBuilding(`b${bid}`, kind, tx, w, t.front, rng, T(t.front) - offFor(kind) - T(t.top));
  const fits = (b: TownBuilding, t: Target) => b.x >= T(t.xa) && b.x + b.w <= T(t.xb) && b.y >= T(t.top) && !blocked(foot(b));

  const commit = (b: TownBuilding): TownBuilding => {
    bid++;
    buildings.push(b);
    occ.push(foot(b));
    const k = b.kind;
    const grp = GROUP[k];
    const cx = b.x + b.w / 2;
    if (grp !== 'residential' && k !== 'tower' && k !== 'clock') entrances.push({ x: Math.round(b.door.x + b.door.w / 2), y: b.base, w: b.door.w });
    if (k === 'cafe' || k === 'bakery' || k === 'restaurant') for (const dx of [24, b.w - 24]) tables.push({ x: b.x + dx, y: b.base + 14, seed: seed() });
    if (b.chimney !== undefined) fx.smoke.push({ x: b.x + b.chimney + 3, y: b.y - 6 });
    if (k === 'barber') fx.barber.push({ x: b.door.x - 9, y: b.base });
    if (k === 'fire') fx.sirens.push({ x: cx, y: b.y, kind: 'fire' });
    if (k === 'police') fx.sirens.push({ x: cx, y: b.y, kind: 'police' });
    if (k === 'school' || k === 'police' || k === 'post' || k === 'hospital') fx.flags.push({ x: b.x + 9, y: b.y - 26, color: k === 'school' ? '#e04a3a' : k === 'police' ? '#3f7fd8' : k === 'post' ? '#e8c030' : '#f2f2ee' });
    if (b.neon) fx.glows.push({ x: cx, y: b.y + b.roofH + 10, color: b.neon, size: 70 });
    if (k === 'cinema') fx.glows.push({ x: cx, y: b.base - 40, color: '#ffe08a', size: 90 });
    if (grp === 'residential') {
      if (k !== 'apartment') props.push({ kind: 'flowers', x: b.x + 8, y: b.base + 8, seed: seed() });
      if (k !== 'apartment' && rng() < 0.5) props.push({ kind: 'bush', x: b.x + b.w - 8, y: b.base + 9, seed: seed() });
      if (k !== 'apartment' && k !== 'townhouse') detail('mailbox', k === 'villa' && b.yard ? b.yard.x + b.yard.w - 8 : b.x + b.w - 10, b.base + offFor(k) - 4);
    } else if (k !== 'tower' && k !== 'clock') {
      if (rng() < 0.6) detail('bin', b.x + b.w + 3, b.base + 12);
      if (k === 'florist' || k === 'cafe') detail('planter', b.x + 4, b.base + 14);
    }
    // veículos de serviço estacionados na frente
    if (k === 'fire') parked.push({ kind: 'firetruck', x: b.x + 36, y: b.base + 10, variant: 0, flip: false });
    if (k === 'police') parked.push({ kind: 'police', x: b.x + b.w - 26, y: b.base + 10, variant: 0, flip: true });
    if (k === 'hospital') parked.push({ kind: 'ambulance', x: b.x + 28, y: b.base + 10, variant: 0, flip: false });
    if (k === 'station') for (const dx of [28, 70]) parked.push({ kind: 'taxi', x: b.x + b.w + dx - 20, y: b.base + 14, variant: 0, flip: dx > 40 });
    return b;
  };

  /** Coloca `kind` na primeira posição livre dentre as fileiras dadas. */
  const placeKind = (kind: TownKind, ts: Target[]): TownBuilding | null => {
    const [mn, mx] = WIDTH[kind];
    for (const t of ts)
      for (let attempt = 0; attempt < 2; attempt++) {
        const w = attempt === 0 ? mn + Math.floor(rng() * (mx - mn + 1)) : mn;
        for (let x = t.xa + 1; x + w <= t.xb - 1; x++) {
          const b = make(kind, x, w, t);
          if (fits(b, t)) return commit(b);
        }
      }
    return null;
  };

  const gapFor = (k: TownKind) => (k === 'townhouse' || k === 'apartment' || GROUP[k] === 'commercial' ? (rng() < 0.45 ? 0 : 1) : 1 + (rng() < 0.5 ? 1 : 0));
  const fillRow = (t: Target, pickKind: (i: number) => TownKind) => {
    let x = t.xa + 1;
    let miss = 0;
    for (let i = 0; x < t.xb - 3 && miss < 8; i++) {
      const kind = pickKind(i);
      const [mn, mx] = WIDTH[kind];
      const w = mn + Math.floor(rng() * (mx - mn + 1));
      let placed = false;
      for (let cx = x; cx + w <= t.xb - 1; cx++) {
        const b = make(kind, cx, w, t);
        if (fits(b, t)) {
          commit(b);
          x = cx + w + gapFor(kind);
          placed = true;
          break;
        }
      }
      if (!placed) miss++;
    }
  };

  // ------------------------------------------------------------------ equipamentos
  const addFac = (kind: FacilityKind, r: PxRect): Facility => {
    const f: Facility = { id: `f${facilities.length}`, kind, ...r, seed: seed() };
    facilities.push(f);
    occ.push(grow(r, 6));
    if (kind === 'playground') playgrounds.push({ x: r.x + 8, y: r.y + 8, w: r.w - 16, h: r.h - 14 });
    if (kind === 'pool') fx.pools.push({ x: r.x + 14, y: r.y + 14, w: r.w - 28, h: r.h - 28 });
    if (kind === 'stadium') for (const [dx, dy] of [[10, 6], [r.w - 10, 6], [10, r.h - 2], [r.w - 10, r.h - 2]] as const) fx.glows.push({ x: r.x + dx, y: r.y + dy, color: '#fff1c4', size: 80 });
    if (kind === 'gas') fx.glows.push({ x: r.x + r.w / 2 + 14, y: r.y + 30, color: '#ffe9b0', size: 90 });
    if (kind === 'rails') fx.trains.push({ x0: r.x + 26, x1: r.x + r.w - 110, y: r.y + 34 });
    if (kind === 'pitch') for (const dy of [4, r.h - 4]) fx.glows.push({ x: r.x + r.w / 2, y: r.y + dy, color: '#fff1c4', size: 70 });
    return f;
  };
  const placeFac = (kind: FacilityKind, region: TileRect, fromBottom = false): Facility | null => {
    const [fw, fh] = FACILITY_SIZE[kind];
    const ys: number[] = [];
    for (let ty = region.y; ty + fh <= region.y + region.h; ty++) ys.push(ty);
    if (fromBottom) ys.reverse();
    for (const ty of ys)
      for (let tx = region.x; tx + fw <= region.x + region.w; tx++) {
        const r = { x: T(tx), y: T(ty), w: T(fw), h: T(fh) };
        if (inB(r) && !clash(grow(r, 6))) return addFac(kind, r);
      }
    return null;
  };

  // ------------------------------------------------------------------ marcos: relógio, torre, outdoor
  commit(makeBuilding(`b${bid}`, 'clock', Ax - SW - 5, 4, nF, rng));
  commit(makeBuilding(`b${bid}`, 'tower', xE0 + 1, 7, nF, rng));
  const billboard: PxRect = { x: T(xE0 + 10), y: T(nF) - 78, w: T(9), h: 40 };
  occ.push({ x: billboard.x - 4, y: billboard.y - 4, w: billboard.w + 8, h: 84 });

  // ------------------------------------------------------------------ equipamentos grandes (primeiro: precisam de espaço)
  placeFac('stadium', REG.E4);
  placeFac('pool', REG.E4);
  placeFac('tennis', REG.E4);
  placeFac('pitch', REG.E4);
  placeFac('watertower', REG.E4);
  placeFac('market', rect(REG.W2.x, REG.W2.y, REG.W2.w, 8));
  placeFac('playground', rect(REG.W3.x, REG.W3.y, REG.W3.w, 9));
  placeFac('rails', rect(B.x, y1 - 5, xW1 - B.x, 5), true);

  // ------------------------------------------------------------------ prédios obrigatórios (zona por zona)
  placeKind('hospital', [E1B, N1B, E1A]);
  placeKind('police', [E1B, N1B, N1A, E1A]);
  const school = placeKind('school', [N1B, E1B, W3B]);
  if (school) {
    // pátio na frente da escola (entre as fileiras) ou, sem espaço, ao lado
    const ty0 = Math.ceil((school.base + 8) / TILE);
    const [yw, yh] = FACILITY_SIZE.schoolyard;
    const tx0 = Math.floor(school.x / TILE);
    let done = false;
    for (let dy = 0; dy <= 3 && !done; dy++)
      for (let dx = 0; dx <= 4 && !done; dx++) {
        const r = { x: T(tx0 + dx), y: T(ty0 + dy), w: T(yw), h: T(yh) };
        if (!blocked(grow(r, 4)) && !onRoad(r.x + r.w / 2, r.y + r.h / 2)) {
          addFac('schoolyard', r);
          done = true;
        }
      }
    if (!done) placeFac('schoolyard', REG.N1);
  }
  placeKind('fire', [E1A, E1B, N1B, N1A]);
  placeKind('library', [N1A, N1B, E1A]);
  placeKind('post', [N1A, E1A, N1B]);
  placeKind('bank', [E2A, W2A, E2B]);
  placeKind('cinema', [E2A, W2A, E2B, W2B]);
  placeKind('restaurant', [W2A, E2A, W2B]);
  placeKind('mart', [E2A, W2A, E2B]);
  placeKind('cafe', [W2A, E2A, W2B, E2B]);
  placeKind('bakery', [W2A, E2A, W2B, E2B]);
  placeKind('store', [W2A, E2A, W2B, E2B]);
  placeKind('florist', [W2A, E2A, W2B]);
  placeKind('barber', [E2A, W2A, E2B]);

  // um de cada tipo de moradia
  placeKind('apartment', [W1B, W3B]);
  placeKind('villa', [W1A, W3A, W3B]);
  placeKind('tilehouse', [W3A, W1A, W3B]);
  placeKind('house', [W1A, W3A, W3B]);
  placeKind('townhouse', [W1A, W3A, W3B]);

  // supermercado + estacionamento + posto
  const parkingCars: TownLayout['parking']['cars'] = [];
  const sm = placeKind('supermarket', [E3S]);
  let lot: TileRect = { x: xE0 + 1, y: mTop + 8, w: 18, h: Sy - SW - mTop - 9 };
  if (sm) {
    const lx = Math.max(xE0, Math.floor(sm.x / TILE) - 1);
    lot = { x: lx, y: Math.ceil((sm.base + 6) / TILE) + 1, w: Math.min(x1 - lx - 1, Math.ceil(sm.w / TILE) + 2), h: Sy - SW - 1 - (Math.ceil((sm.base + 6) / TILE) + 1) };
  }
  occ.push(grow(px(lot), 2));
  for (let sx = lot.x + 1; sx + 3 <= lot.x + lot.w; sx += 3)
    for (const ry of [lot.y + 2, lot.y + lot.h - 1]) if (rng() < 0.6) parkingCars.push({ x: T(sx) + 24, y: T(ry) - 2, variant: Math.floor(rng() * 6), flip: rng() < 0.5 });
  placeFac('gas', rect(REG.E3.x, REG.E3.y + 6, REG.E3.w, REG.E3.h - 6), true);
  placeFac('watertower', rect(REG.E3.x, REG.E3.y, REG.E3.w, 8));
  placeKind('station', [W4C]);

  // ------------------------------------------------------------------ fileiras por vocação
  const resA = (i: number) => RES_A[(i + Math.floor(rng() * 3)) % RES_A.length];
  const resB = (i: number) => RES_B[(i + Math.floor(rng() * 3)) % RES_B.length];
  const comm = (i: number) => COMM[(i + Math.floor(rng() * 3)) % COMM.length];
  fillRow(W1B, resB);
  fillRow(W1A, resA);
  fillRow(W3B, resB);
  fillRow(W3A, resA);
  if (tallS) fillRow(W4A, resA);
  fillRow(W2A, comm);
  fillRow(E2A, comm);
  fillRow(W2B, comm);
  fillRow(E2B, comm);

  // ------------------------------------------------------------------ preenchimento extra: lotes pequenos nos vãos
  const infill = (reg: TileRect, kinds: TownKind[], extra = 5) => {
    for (let front = reg.y + reg.h - 1; front >= reg.y + 4; front--) {
      let x = reg.x + 1;
      for (let guard = 0; x < reg.x + reg.w - 3 && guard < 30; guard++) {
        const kind = pick(kinds);
        const [mn, mx] = WIDTH[kind];
        const w = mn + Math.floor(rng() * (mx - mn + 1));
        const t = tg(reg.x, reg.x + reg.w, front, reg.y);
        let placed = false;
        for (let cx = x; cx + w <= reg.x + reg.w - 1; cx++) {
          const b = make(kind, cx, w, t);
          if (fits(b, t) && !clash(grow(foot(b), extra))) {
            commit(b);
            x = cx + w + (rng() < 0.5 ? 0 : 1);
            placed = true;
            break;
          }
        }
        if (!placed) break;
      }
    }
  };
  const RES_SMALL: TownKind[] = ['townhouse', 'house', 'tilehouse', 'townhouse', 'house'];
  const COMM_SMALL: TownKind[] = ['cafe', 'store', 'florist', 'bakery', 'barber', 'mart'];
  infill(REG.W1, RES_SMALL);
  infill(REG.W3, RES_SMALL);
  infill(tallS ? rect(B.x, sTop, xW1 - B.x, 9) : rect(B.x, sTop, 0, 0), RES_SMALL);
  infill(REG.W2, COMM_SMALL);
  infill(REG.E2, COMM_SMALL);

  // ------------------------------------------------------------------ jardins, pomares e outdoor
  const gardenRegions = [REG.W1, REG.W3, REG.W4, REG.N1, REG.W1, REG.W3];
  gardenRegions.forEach((r, i) => placeFac(i % 3 === 2 ? 'orchard' : 'garden', r));
  const adRegion = rect(REG.W1.x, REG.W1.y + 1, REG.W1.w, 6);
  for (const reg of [adRegion, rect(REG.E3.x, REG.E3.y, REG.E3.w, 10)]) {
    for (let ty = reg.y; ty + 3 <= reg.y + reg.h; ty++) {
      let ok = false;
      for (let tx = reg.x; tx + 6 <= reg.x + reg.w && !ok; tx++) {
        const r = { x: T(tx), y: T(ty), w: T(6), h: T(3) };
        if (!blocked(grow(r, 4))) {
          detail('adboard', r.x + r.w / 2, r.y + r.h, seed());
          occ.push(r);
          ok = true;
        }
      }
      if (ok) break;
    }
  }

  // ------------------------------------------------------------------ vegetação
  const trunks: { x: number; y: number }[] = [];
  const tree = (x: number, y: number, kind: DetailKind): boolean => {
    const canopy: PxRect = { x: x - 9, y: y - 30, w: 18, h: 32 };
    if (blocked(canopy)) return false;
    if (trunks.some((t) => Math.abs(t.x - x) < 13 && Math.abs(t.y - y) < 9)) return false;
    trunks.push({ x, y });
    detail(kind, x, y);
    return true;
  };
  const treeKinds: Record<ZoneKind, DetailKind[]> = {
    residential: ['oak', 'birch', 'cherry', 'fruit', 'shrub', 'pine', 'oak', 'cherry', 'birch'],
    commercial: ['palm', 'birch', 'shrub', 'oak', 'palm'],
    civic: ['oak', 'pine', 'oak', 'birch', 'shrub'],
    park: ['pine', 'oak', 'pine', 'birch', 'cherry'],
  };
  const lotRegions: TileRect[] = Object.values(REG);
  for (const reg of lotRegions) {
    for (let ty = reg.y + 1; ty < reg.y + reg.h; ty += 2)
      for (let tx = reg.x + 1; tx < reg.x + reg.w; tx += 2) {
        if (rng() > 0.5) continue;
        const x = T(tx) + Math.floor(rng() * TILE);
        const y = T(ty) + Math.floor(rng() * TILE);
        const z = zoneAt(x, y) ?? 'park';
        tree(x, y, pick(treeKinds[z]));
      }
  }
  // árvores de rua: no lado do lote das calçadas compridas
  for (const s of sidewalks) {
    const horiz = s.w > s.h;
    const len = horiz ? s.w : s.h;
    if (horiz) {
      // só quando o lote fica ao norte (a rua fica ao sul da calçada)
      if (!roads.some((r) => r.axis === 'h' && r.rect.y === s.y + s.h && r.rect.x < s.x + s.w && r.rect.x + r.rect.w > s.x)) continue;
      for (let k = 3; k < len - 2; k += 5 + Math.floor(rng() * 3)) tree(T(s.x + k), T(s.y) - 1, pick(['oak', 'birch', 'cherry', 'palm', 'fruit']));
    } else {
      const lotLeft = roads.some((r) => r.axis === 'v' && r.rect.x === s.x + s.w);
      for (let k = 3; k < len - 2; k += 5 + Math.floor(rng() * 3)) tree(lotLeft ? T(s.x) - 10 : T(s.x + s.w) + 10, T(s.y + k), pick(['oak', 'birch', 'cherry', 'palm', 'fruit']));
    }
  }

  // ------------------------------------------------------------------ postes de luz com fios
  const nearDoor = (x: number, y: number) => buildings.some((b) => Math.abs(b.base - y) < 44 && x > b.door.x - 12 && x < b.door.x + b.door.w + 12);
  for (const s of sidewalks) {
    const horiz = s.w > s.h;
    const len = horiz ? s.w : s.h;
    const roadBelow = roads.some((r) => r.axis === 'h' && r.rect.y === s.y + s.h);
    const roadRight = roads.some((r) => r.axis === 'v' && r.rect.x === s.x + s.w);
    const row: { x: number; y: number }[] = [];
    for (let k = 2; k < len - 1; k += 9) {
      const x = horiz ? T(s.x + k) : roadRight ? T(s.x) + 4 : T(s.x + s.w) - 4;
      const y = horiz ? (roadBelow ? T(s.y) + 6 : T(s.y + s.h) - 3) : T(s.y + k);
      if (onRoad(x, y, 10) || nearDoor(x, y)) {
        row.push({ x: NaN, y: NaN });
        continue;
      }
      detail('pole', x, y, 0);
      row.push({ x, y });
    }
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1];
      const b = row[i];
      if (Number.isNaN(a.x) || Number.isNaN(b.x)) continue;
      wires.push({ x0: a.x, y0: a.y - 40, x1: b.x, y1: b.y - 40 });
    }
  }

  // ------------------------------------------------------------------ cruzamentos: placas de rua; abrigos de ônibus extras
  for (const it of intersections) {
    const r = it.rect;
    for (const [x, y] of [
      [T(r.x) - 9, T(r.y) - 7],
      [T(r.x + r.w) + 9, T(r.y + r.h) + 18],
    ] as const)
      if (!onRoad(x, y, 4)) detail('signpost', x, y);
  }
  let shelters = 0;
  for (const t of [W2A, E2A, W3A, N1A]) {
    if (shelters >= 3) break;
    const sy = T(t.front) + 18;
    for (let x = T(t.xa) + 40; x < T(t.xb) - 60 && shelters < 3; x += 24) {
      const r = { x: x - 4, y: sy - 36, w: 58, h: 42 };
      if (buildings.some((b) => hit(r, { x: b.x - 6, y: b.y, w: b.w + 12, h: b.base - b.y + 14 })) || onRoad(x + 20, sy, 4) || onRoad(x + 20, sy - 30, 0)) continue;
      detail('shelter', x, sy, 0);
      shelters++;
      break;
    }
  }

  // ------------------------------------------------------------------ parque: estátua, ponte, caramanchão, trilhas
  const pr = park.rect;
  const fcx = park.fountain.x;
  const fcy = park.fountain.y;
  detail('statue', T(pr.x + 2) + 8, T(Math.round((fcy - 2) / TILE)), 0);
  detail('pergola', T(pr.x + pr.w - 4), T(Math.round((fcy - 2) / TILE)) + 2, 0);
  detail('bridge', park.pond.x + park.pond.w / 2, park.pond.y + park.pond.h / 2 + 2, park.pond.w);
  trails.push({ x0: T(pr.x) + 10, y0: T(Math.round((fcy - 2) / TILE)), x1: T(pr.x + pr.w) - 10, y1: T(Math.round((fcy - 2) / TILE)) });
  trails.push({ x0: fcx, y0: T(pr.y) + 10, x1: fcx, y1: T(pr.y + pr.h) - 4 });

  return {
    buildings,
    tables,
    parking: { rect: lot, cars: parkingCars },
    billboard,
    facilities,
    details,
    parked,
    wires,
    fx,
    entrances,
    playgrounds,
    trails,
    zones,
    props,
  };
}

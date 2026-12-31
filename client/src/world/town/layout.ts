// Thành phố nhỏ quanh khu văn phòng (office.json core.city). PURO: só descreve ruas, quarteirões, prédios,
// faixas de carro e calçadas dos pedestres NPC; o desenho fica em town/render.ts e art/city/*.
// Nada aqui entra na grade de caminhada dos agentes: a cidade é só cenário (lưới đi bộ không đổi).
import { mulberry32 } from '../../../../shared/hash';
import { BUILDING_H, COL_W, TILE } from '../constants';
import type { ExteriorProp, TileRect } from '../layout/types';
import { populate } from './fill';

/** Faixas (tiles) que a cidade acrescenta além da área externa original. */
export const CITY_WEST = 40;
export const CITY_EAST = 40;
export const CITY_NORTH = 30;
/** Largura de rua e de calçada (tiles). */
const RW = 5;
const SW = 2;

export type TownKind =
  | 'house'
  | 'townhouse'
  | 'apartment'
  | 'villa'
  | 'tilehouse'
  | 'cafe'
  | 'bakery'
  | 'store'
  | 'mart'
  | 'supermarket'
  | 'restaurant'
  | 'cinema'
  | 'florist'
  | 'barber'
  | 'bank'
  | 'tower'
  | 'hospital'
  | 'school'
  | 'fire'
  | 'police'
  | 'post'
  | 'library'
  | 'station'
  | 'clock';

/** Zonas (bairros) da cidade: cada quarteirão tem uma vocação. */
export type ZoneKind = 'residential' | 'commercial' | 'civic' | 'park';
/** Equipamentos grandes (não são prédios): campos, piscina, feira, posto, trilhos... */
export type FacilityKind = 'stadium' | 'pitch' | 'tennis' | 'pool' | 'playground' | 'market' | 'gas' | 'schoolyard' | 'rails' | 'watertower' | 'garden' | 'orchard';
/** Detalhes de rua (desenhados uma vez na camada base). */
export type DetailKind = 'pine' | 'mailbox' | 'bin' | 'signpost' | 'planter' | 'shelter' | 'pole' | 'statue' | 'pergola' | 'oak' | 'birch' | 'cherry' | 'palm' | 'fruit' | 'shrub' | 'bridge' | 'adboard';

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TownWindow extends PxRect {
  /** Acende à noite (sorteado pela semente). */
  lit: boolean;
  /** Hora (0..30, >24 = madrugada) em que a luz apaga. */
  offAt: number;
}

export interface TownBuilding {
  id: string;
  kind: TownKind;
  /** Sprite inteiro (px): telhado + fachada. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Linha da base da fachada (px). */
  base: number;
  floors: number;
  /** Altura do telhado (px), acima da fachada. */
  roofH: number;
  roofStyle: 'pitched' | 'hip' | 'flat' | 'spire' | 'pediment';
  wall: string;
  roof: string;
  trim: string;
  door: PxRect;
  windows: TownWindow[];
  balcony: boolean;
  /** Toldo das lojas (cor). */
  awning?: string;
  /** Letreiro (texto minúsculo da fonte 3x5) e retângulo. */
  sign?: PxRect & { text: string; color: string; bg: string };
  seed: number;
  /** Altura do térreo (px). */
  groundH: number;
  /** Chaminé (deslocamento x em px dentro do prédio), se houver. */
  chimney?: number;
  /** Garagem aberta (villa) e quintal cercado. */
  garage?: PxRect;
  yard?: PxRect;
  /** Cor do neon do letreiro (restaurante/cinema). */
  neon?: string;
  /** Variante estética 0..3. */
  style: number;
}

export interface Facility {
  id: string;
  kind: FacilityKind;
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
}

export interface TownDetail {
  kind: DetailKind;
  x: number;
  y: number;
  seed: number;
}

export interface ParkedVehicle {
  kind: 'car' | 'firetruck' | 'police' | 'ambulance' | 'taxi' | 'truck';
  x: number;
  y: number;
  variant: number;
  flip: boolean;
}

/** Efeitos animados (desenhados pelo render por cima do cenário fixo). */
export interface TownFx {
  flags: { x: number; y: number; color: string }[];
  smoke: { x: number; y: number }[];
  /** Postes de barbeiro (px, base). */
  barber: { x: number; y: number }[];
  /** Giroflex no teto: vermelho (bombeiros) ou azul/vermelho (polícia). */
  sirens: { x: number; y: number; kind: 'fire' | 'police' }[];
  /** Brilhos noturnos extras (refletores do estádio, neon, vitrines). */
  glows: { x: number; y: number; color: string; size: number }[];
  /** Trem: vai e vem entre x0 e x1 na linha y (px). */
  trains: { x0: number; x1: number; y: number }[];
  /** Cintilar da piscina. */
  pools: PxRect[];
}

export interface Road {
  rect: TileRect;
  axis: 'h' | 'v';
}

export interface Intersection {
  id: number;
  rect: TileRect;
  /** Defasagem do ciclo do semáforo (ms). */
  offset: number;
  /** Cruzamento em T: só para enfeitar (todos têm semáforo). */
  tee: boolean;
}

export interface LaneStop {
  /** Distância ao longo da faixa (px) onde a FRENTE do carro para. */
  s: number;
  /** Id do cruzamento, ou -1 para a faixa de pedestres do resort. */
  light: number;
  axis: 'h' | 'v';
}

export interface Lane {
  id: string;
  /** Polilinha (px) seguida pela frente do carro; segmentos alinhados aos eixos. */
  pts: [number, number][];
  len: number;
  stops: LaneStop[];
  /** Faixa por onde passa o ônibus (com o ponto). */
  bus?: { s: number };
}

/** Trecho de calçada (px, linha central) por onde um NPC anda (vai e volta). */
export interface Walk {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TownLayout {
  /** Limite (tiles) de tudo o que é desenhado: campus + cidade. */
  bounds: TileRect;
  /** Área externa original (sem cidade). */
  campus: TileRect;
  roads: Road[];
  sidewalks: TileRect[];
  intersections: Intersection[];
  lanes: Lane[];
  walks: Walk[];
  buildings: TownBuilding[];
  park: { rect: TileRect; pond: PxRect; fountain: { x: number; y: number }; paths: TileRect[] };
  parking: { rect: TileRect; cars: { x: number; y: number; variant: number; flip: boolean }[] };
  busStop: { x: number; y: number };
  billboard: PxRect;
  /** Postes de semáforo (px, base) e o eixo que cada um mostra. */
  lights: { x: number; y: number; iid: number; axis: 'h' | 'v' }[];
  /** Mesas na calçadinha diante dos cafés (px, base). */
  tables: { x: number; y: number; seed: number }[];
  /** Equipamentos do khuôn viên văn phòng (layoutExterior), fora da quy hoạch thành phố. */
  campusFacilities?: Facility[];
  props: ExteriorProp[];
  zones: { kind: ZoneKind; rect: TileRect }[];
  facilities: Facility[];
  details: TownDetail[];
  parked: ParkedVehicle[];
  /** Fios entre postes de luz (px). */
  wires: { x0: number; y0: number; x1: number; y1: number }[];
  fx: TownFx;
  /** Portas de lojas/serviços (px, pés): onde os clientes (efeito do render) entram e saem. */
  entrances: { x: number; y: number; w: number }[];
  /** Áreas onde as crianças brincam (px). */
  playgrounds: PxRect[];
  /** Trilhas nos parques/jardins (px, linha central) para corredores e quem leva o cachorro. */
  trails: Walk[];
}

// ----------------------------------------------------------------------------- semáforo

/** Ciclo completo do semáforo (ms): H verde → amarelo → todos vermelhos → V verde → amarelo → todos vermelhos. */
export const LIGHT_CYCLE = 18000;
const H_GREEN = 6500;
const H_YELLOW = 8500;
const H_ALLRED = 9200;
const V_GREEN = 15700;
const V_YELLOW = 17300;

export type Signal = 'g' | 'y' | 'r';

/** Estado do semáforo para quem vem no eixo `axis` (t em ms, já com a defasagem). Puro. */
export function signalAt(axis: 'h' | 'v', t: number): Signal {
  const p = ((t % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE;
  if (axis === 'h') return p < H_GREEN ? 'g' : p < H_YELLOW ? 'y' : 'r';
  if (p < H_ALLRED) return 'r';
  return p < V_GREEN ? 'g' : p < V_YELLOW ? 'y' : 'r';
}

// ----------------------------------------------------------------------------- geometria

/** Os mesmos limites da área externa original (layoutExterior), em tiles. */
export function campusRect(campus: TileRect): TileRect {
  return { ...campus };
}

/** Limites (tiles) do mundo desenhado com a cidade. */
export function townBounds(campus: TileRect): TileRect {
  return { x: campus.x - CITY_WEST, y: campus.y - CITY_NORTH, w: campus.w + CITY_WEST + CITY_EAST, h: campus.h + CITY_NORTH };
}

const T = (n: number) => n * TILE;

function polyLen(pts: readonly [number, number][]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
  return len;
}

/** Ponto e direção (unitária, eixo) a uma distância `s` da polilinha. Puro. */
export function laneAt(lane: Lane, s: number): { x: number; y: number; dx: number; dy: number } {
  const pts = lane.pts;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const seg = Math.abs(bx - ax) + Math.abs(by - ay);
    const dx = Math.sign(bx - ax);
    const dy = Math.sign(by - ay);
    if (s <= acc + seg || i === pts.length - 1) {
      const k = Math.max(0, s - acc);
      return { x: ax + dx * k, y: ay + dy * k, dx, dy };
    }
    acc += seg;
  }
  const [x, y] = pts[pts.length - 1];
  return { x, y, dx: 1, dy: 0 };
}

/** Paradas de uma faixa: onde cada segmento entra num cruzamento (ou na faixa de pedestres) vindo de fora. */
function stopsFor(pts: readonly [number, number][], inters: readonly Intersection[], cross: TileRect | null): LaneStop[] {
  const stops: LaneStop[] = [];
  const GAP = 26; // zebra (24 px) + 2
  let acc = 0;
  const zones: { r: PxRect; light: number; gap: number }[] = inters.map((it) => ({ r: { x: T(it.rect.x), y: T(it.rect.y), w: T(it.rect.w), h: T(it.rect.h) }, light: it.id, gap: GAP }));
  if (cross) zones.push({ r: { x: T(cross.x), y: T(cross.y), w: T(cross.w), h: T(cross.h) }, light: -1, gap: 6 });
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const seg = Math.abs(bx - ax) + Math.abs(by - ay);
    const horiz = ay === by;
    const dir = horiz ? Math.sign(bx - ax) : Math.sign(by - ay);
    for (const z of zones) {
      const r = z.r;
      if (horiz) {
        if (ay < r.y || ay > r.y + r.h) continue;
        const edge = dir > 0 ? r.x - z.gap : r.x + r.w + z.gap;
        const d = (edge - ax) * dir;
        if (d > 0 && d < seg) stops.push({ s: acc + d, light: z.light, axis: 'h' });
      } else {
        if (ax < r.x || ax > r.x + r.w) continue;
        const edge = dir > 0 ? r.y - z.gap : r.y + r.h + z.gap;
        const d = (edge - ay) * dir;
        if (d > 0 && d < seg) stops.push({ s: acc + d, light: z.light, axis: 'v' });
      }
    }
    acc += seg;
  }
  return stops.sort((a, b) => a.s - b.s);
}

// ----------------------------------------------------------------------------- montagem

/**
 * Cidade em volta da área externa `campus` (tiles, os limites antigos do layoutExterior). `cols` = colunas do prédio;
 * `cross` = faixa de pedestres do resort (os carros param quando há alguém nela). Puro e determinístico.
 */
export function layoutTown(campus: TileRect, cols: number, cross: TileRect | null = null): TownLayout {
  const C = campus;
  const B = townBounds(C);
  const rng = mulberry32(0x7a11 + cols * 131 + C.w);
  const seed = () => Math.floor(rng() * 1e9);
  const x1 = B.x + B.w;
  const y1 = B.y + B.h;
  const Wx = C.x - SW - RW;
  const Ex = C.x + C.w + SW;
  const Ny = C.y - SW - RW;
  const My = 5;
  const Sy = BUILDING_H + 4;
  const Ax = Math.max(C.x + 12, Math.floor((cols * COL_W) / 2) - 2);

  const roads: Road[] = [
    { rect: { x: B.x, y: Ny, w: B.w, h: RW }, axis: 'h' },
    { rect: { x: Wx, y: B.y, w: RW, h: B.h }, axis: 'v' },
    { rect: { x: Ex, y: B.y, w: RW, h: B.h }, axis: 'v' },
    { rect: { x: B.x, y: My, w: Wx - B.x, h: RW }, axis: 'h' },
    { rect: { x: Ex + RW, y: My, w: x1 - Ex - RW, h: RW }, axis: 'h' },
    { rect: { x: B.x, y: Sy, w: C.x - B.x, h: RW }, axis: 'h' },
    { rect: { x: C.x + C.w, y: Sy, w: x1 - C.x - C.w, h: RW }, axis: 'h' },
    { rect: { x: Ax, y: B.y, w: RW, h: Ny - B.y }, axis: 'v' },
  ];
  const sidewalks: TileRect[] = [
    { x: B.x, y: Ny - SW, w: B.w, h: SW },
    { x: B.x, y: Ny + RW, w: C.x - B.x, h: SW },
    { x: C.x + C.w, y: Ny + RW, w: x1 - C.x - C.w, h: SW },
    { x: Wx - SW, y: B.y, w: SW, h: B.h },
    { x: Wx + RW, y: B.y, w: SW, h: B.h },
    { x: Ex - SW, y: B.y, w: SW, h: B.h },
    { x: Ex + RW, y: B.y, w: SW, h: B.h },
    { x: B.x, y: My - SW, w: Wx - B.x, h: SW },
    { x: B.x, y: My + RW, w: Wx - B.x, h: SW },
    { x: Ex + RW, y: My - SW, w: x1 - Ex - RW, h: SW },
    { x: Ex + RW, y: My + RW, w: x1 - Ex - RW, h: SW },
    { x: B.x, y: Sy - SW, w: C.x - B.x, h: SW },
    { x: B.x, y: Sy + RW, w: C.x - B.x, h: SW },
    { x: C.x + C.w, y: Sy - SW, w: x1 - C.x - C.w, h: SW },
    { x: C.x + C.w, y: Sy + RW, w: x1 - C.x - C.w, h: SW },
    { x: Ax - SW, y: B.y, w: SW, h: Ny - SW - B.y },
    { x: Ax + RW, y: B.y, w: SW, h: Ny - SW - B.y },
  ];

  let iid = 0;
  const inter = (x: number, y: number, tee: boolean): Intersection => ({ id: iid++, rect: { x, y, w: RW, h: RW }, offset: Math.floor(rng() * LIGHT_CYCLE), tee });
  const intersections: Intersection[] = [inter(Wx, Ny, false), inter(Ex, Ny, false), inter(Ax, Ny, true), inter(Wx, Sy, false), inter(Ex, Sy, false), inter(Wx, My, true), inter(Ex, My, true)];

  // ---- faixas (mão direita): leste na metade de baixo, oeste na de cima; sul na metade oeste, norte na leste
  const hE = (ry: number) => T(ry) + 72;
  const hW = (ry: number) => T(ry) + 34;
  const vS = (rx: number) => T(rx) + 22;
  const vN = (rx: number) => T(rx) + 58;
  const L = T(B.x) - 48;
  const R = T(x1) + 48;
  const TOP = T(B.y) - 48;
  const BOT = T(y1) + 48;
  const lanes: Lane[] = [];
  const lane = (id: string, pts: [number, number][]) => {
    const l: Lane = { id, pts, len: polyLen(pts), stops: stopsFor(pts, intersections, cross) };
    lanes.push(l);
    return l;
  };
  lane('N-e', [[L, hE(Ny)], [R, hE(Ny)]]);
  lane('N-w', [[R, hW(Ny)], [L, hW(Ny)]]);
  const sEast = lane('S-e', [[L, hE(Sy)], [R, hE(Sy)]]);
  lane('S-w', [[R, hW(Sy)], [L, hW(Sy)]]);
  lane('W-s', [[vS(Wx), TOP], [vS(Wx), BOT]]);
  lane('W-n', [[vN(Wx), BOT], [vN(Wx), TOP]]);
  lane('E-s', [[vS(Ex), TOP], [vS(Ex), BOT]]);
  lane('E-n', [[vN(Ex), BOT], [vN(Ex), TOP]]);
  // ruas que terminam em T: só conversões à direita
  lane('M-west-in', [[L, hE(My)], [vS(Wx), hE(My)], [vS(Wx), BOT]]);
  lane('M-west-out', [[vS(Wx), TOP], [vS(Wx), hW(My)], [L, hW(My)]]);
  lane('M-east-out', [[vN(Ex), BOT], [vN(Ex), hE(My)], [R, hE(My)]]);
  lane('M-east-in', [[R, hW(My)], [vN(Ex), hW(My)], [vN(Ex), TOP]]);
  lane('A-in', [[vS(Ax), TOP], [vS(Ax), hW(Ny)], [L, hW(Ny)]]);
  lane('A-out', [[R, hW(Ny)], [vN(Ax), hW(Ny)], [vN(Ax), TOP]]);

  // ---- postes de semáforo: canto sudoeste mostra o eixo H, canto nordeste o eixo V
  const lights: TownLayout['lights'] = [];
  for (const it of intersections) {
    const r = it.rect;
    lights.push({ x: T(r.x) - 6, y: T(r.y + r.h) + 14, iid: it.id, axis: 'h' });
    lights.push({ x: T(r.x + r.w) + 6, y: T(r.y) - 4, iid: it.id, axis: 'v' });
  }

  const props: ExteriorProp[] = [];
  const busX = T(Ex + RW + SW + 6);
  const busStop = { x: busX, y: T(Sy + RW) + 12 };
  const sl = laneAt(sEast, 0);
  sEast.bus = { s: busX + 30 - sl.x };
  props.push({ kind: 'bench', x: busX + 20, y: busStop.y + 2, seed: seed() });

  // ---- parque (norte-centro-leste): gramado, lago com patos, chafariz, caminhos, bancos e postes
  const pr: TileRect = { x: Ax + RW + SW + 1, y: B.y + 2, w: Math.max(10, C.x + C.w - (Ax + RW + SW) - 2), h: Ny - SW - B.y - 3 };
  const fcx = pr.x + Math.floor(pr.w * 0.62);
  const fcy = pr.y + Math.floor(pr.h / 2);
  const paths: TileRect[] = [
    { x: pr.x, y: fcy - 1, w: pr.w, h: 2 },
    { x: fcx - 1, y: pr.y, w: 2, h: pr.h + 1 },
  ];
  const pondW = Math.min(9, Math.max(5, fcx - pr.x - 4));
  const pond: PxRect = { x: T(pr.x + 2), y: T(pr.y + 1), w: T(pondW), h: T(Math.max(3, fcy - pr.y - 3)) };
  const fountain = { x: T(fcx), y: T(fcy) + 2 };
  for (const [dx, dy] of [
    [-4, -2],
    [3, -2],
    [-4, 3],
    [3, 3],
  ] as const)
    props.push({ kind: 'bench', x: T(fcx + dx) + 8, y: T(fcy + dy) + 2, seed: seed() });
  for (const [dx, dy] of [
    [-3, -3],
    [3, 3],
  ] as const)
    props.push({ kind: 'lamp', x: T(fcx + dx), y: T(fcy + dy) + 6, seed: seed() });
  for (let tx = pr.x + 1; tx < pr.x + pr.w; tx += 3 + Math.floor(rng() * 2)) {
    if (Math.abs(tx - fcx) > 2) props.push({ kind: rng() < 0.35 ? 'pine' : 'tree', x: T(tx), y: T(pr.y + pr.h) - 2, seed: seed() });
  }
  for (let ty = pr.y + 3; ty < pr.y + pr.h - 2; ty += 3) {
    if (Math.abs(ty - fcy) > 1) props.push({ kind: 'tree', x: T(pr.x + pr.w) - 8, y: T(ty), seed: seed() });
  }
  for (let tx = fcx + 3; tx < pr.x + pr.w - 2; tx += 2) props.push({ kind: 'flowers', x: T(tx), y: T(pr.y + 2), seed: seed() });

  // ---- postes nas calçadas (no meio-fio), longe dos cruzamentos
  const inRoad = (px: number, py: number) => roads.some((r) => px >= T(r.rect.x) - 8 && px < T(r.rect.x + r.rect.w) + 8 && py >= T(r.rect.y) - 8 && py < T(r.rect.y + r.rect.h) + 18);
  for (const s of sidewalks) {
    const horiz = s.w > s.h;
    const len = horiz ? s.w : s.h;
    for (let k = 4; k < len - 2; k += 11) {
      const lx = horiz ? T(s.x + k) : T(s.x) + 16;
      const ly = horiz ? T(s.y) + 26 : T(s.y + k);
      if (!inRoad(lx, ly)) props.push({ kind: 'lamp', x: lx, y: ly, seed: lx * 31 + ly });
    }
  }
  // árvores nas bordas externas (a grama "de fora" continua igual)
  for (let tx = B.x + 1; tx < x1 - 1; tx += 4 + Math.floor(rng() * 3)) if (!inRoad(T(tx), T(B.y + 1))) props.push({ kind: rng() < 0.4 ? 'pine' : 'tree', x: T(tx), y: T(B.y + 1), seed: seed() });

  // ---- calçadas dos NPCs: linha central de cada calçada da cidade, cortada nas ruas
  const walks: Walk[] = [];
  for (const s of sidewalks) {
    const horiz = s.w > s.h;
    const cuts = roads
      .filter((r) => r.axis !== (horiz ? 'h' : 'v'))
      .map((r) => r.rect)
      .filter((r) => (horiz ? r.y < s.y + s.h && r.y + r.h > s.y : r.x < s.x + s.w && r.x + r.w > s.x))
      .map((r) => (horiz ? [r.x, r.x + r.w] : [r.y, r.y + r.h]) as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let a = horiz ? s.x : s.y;
    const end = horiz ? s.x + s.w : s.y + s.h;
    const pieces: [number, number][] = [];
    for (const [c0, c1] of cuts) {
      if (c1 <= a) continue;
      if (c0 > a) pieces.push([a, Math.min(c0, end)]);
      a = Math.max(a, c1);
    }
    if (a < end) pieces.push([a, end]);
    for (const [p0, p1] of pieces) {
      if (p1 - p0 < 4) continue;
      const lo = T(p0) + 6;
      const hi = T(p1) - 6;
      if (horiz) walks.push({ x0: lo, y0: T(s.y) + 20, x1: hi, y1: T(s.y) + 20 });
      else walks.push({ x0: T(s.x) + 16, y0: lo, x1: T(s.x) + 16, y1: hi });
    }
  }

  const parkInfo = { rect: pr, pond, fountain, paths };
  const dense = populate({ C, B, x1, y1, Wx, Ex, Ny, My, Sy, Ax, RW, SW, roads, sidewalks, intersections, lights, park: parkInfo, busStop, rng });
  props.push(...dense.props);

  return {
    bounds: B,
    campus: { ...C },
    roads,
    sidewalks,
    intersections,
    lanes,
    walks,
    buildings: dense.buildings,
    park: parkInfo,
    parking: dense.parking,
    busStop,
    billboard: dense.billboard,
    lights,
    tables: dense.tables,
    props,
    zones: dense.zones,
    facilities: dense.facilities,
    details: dense.details,
    parked: dense.parked,
    wires: dense.wires,
    fx: dense.fx,
    entrances: dense.entrances,
    playgrounds: dense.playgrounds,
    trails: dense.trails,
  };
}

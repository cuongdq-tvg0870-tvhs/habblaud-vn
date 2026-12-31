// Catálogo e fábrica dos prédios da cidade (core.city): tamanhos, andares, cores, janelas, letreiros. PURO.
// O desenho fica em art/city/town.ts (+ civic.ts); a colocação nos quarteirões em fill.ts.
import { TILE } from '../constants';
import type { PxRect, TownBuilding, TownKind, TownWindow } from './layout';

const T = (n: number) => n * TILE;
export const FLOOR_H = 22;

export type KindGroup = 'residential' | 'commercial' | 'civic';
export const GROUP: Record<TownKind, KindGroup> = {
  house: 'residential',
  townhouse: 'residential',
  apartment: 'residential',
  villa: 'residential',
  tilehouse: 'residential',
  cafe: 'commercial',
  bakery: 'commercial',
  store: 'commercial',
  mart: 'commercial',
  supermarket: 'commercial',
  restaurant: 'commercial',
  cinema: 'commercial',
  florist: 'commercial',
  barber: 'commercial',
  bank: 'commercial',
  tower: 'commercial',
  hospital: 'civic',
  school: 'civic',
  fire: 'civic',
  police: 'civic',
  post: 'civic',
  library: 'civic',
  station: 'civic',
  clock: 'civic',
};

interface Spec {
  /** Largura (tiles). */
  w: [number, number];
  floors: [number, number];
  roof: TownBuilding['roofStyle'];
  roofH: number;
  ground: number;
  /** Recuo da base até a linha da calçada (px). */
  off: number;
  walls: string[];
  roofs: string[];
  /** Janelas do térreo: vitrines (lojas/serviços), janelas de casa, ou só saguão. */
  gw: 'shop' | 'house' | 'lobby' | 'none';
  pitch?: number;
  doorW?: number;
  text?: string;
  sign?: string;
  bg?: string;
  awning?: string;
  neon?: string;
  lit?: number;
  /** Janelas altas: chance de acesas. */
  upLit?: number;
}

const HOUSE_WALLS = ['#f2d7b6', '#c9e3f0', '#f6c9c4', '#d7ecc4', '#f3e7a8', '#e2d2f0', '#f0f0e8', '#ffd9a8'];
const ROOFS = ['#c8503f', '#b4473a', '#3f7f9e', '#4a8a6a', '#d0663e', '#36689c'];
const TILE_ROOFS = ['#b8553a', '#c0603a', '#a8472f', '#cc6e44'];

const SPEC: Record<TownKind, Spec> = {
  house: { w: [5, 7], floors: [2, 3], roof: 'pitched', roofH: 20, ground: 24, off: 10, walls: HOUSE_WALLS, roofs: ROOFS, gw: 'house' },
  townhouse: { w: [4, 5], floors: [2, 4], roof: 'flat', roofH: 8, ground: 24, off: 10, walls: ['#f6c9c4', '#ffe0a8', '#c9e3f0', '#d7ecc4', '#f3b8a0', '#e8d2f0', '#bfe0d6'], roofs: ['#8a6a58', '#6f7f8f', '#9a5a4a'], gw: 'house' },
  apartment: { w: [7, 9], floors: [5, 6], roof: 'flat', roofH: 8, ground: 28, off: 8, walls: ['#c9ced6', '#e4dccb', '#d3dde8', '#e8c9b8', '#b8c4cf', '#d9d2c4'], roofs: ['#6a7488', '#7a6f66'], gw: 'lobby', pitch: 13, upLit: 0.5 },
  villa: { w: [10, 11], floors: [2, 2], roof: 'hip', roofH: 18, ground: 24, off: 40, walls: ['#f4efe6', '#efe4d0', '#e8f0e8', '#f0e8f4'], roofs: ['#4a5f7a', '#6a4a42', '#3f6f5a'], gw: 'house' },
  tilehouse: { w: [6, 7], floors: [1, 2], roof: 'hip', roofH: 20, ground: 24, off: 10, walls: ['#f6ead0', '#fbe6c8', '#f0e2c4', '#efe0d0'], roofs: TILE_ROOFS, gw: 'house' },
  cafe: { w: [7, 8], floors: [1, 2], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#e8d2b4'], roofs: ROOFS, gw: 'shop', text: 'cà phê', sign: '#ffe9b0', bg: '#4a2f22', awning: '#2f8f6f' },
  bakery: { w: [6, 7], floors: [1, 2], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#f6dfe6'], roofs: ROOFS, gw: 'shop', text: 'bakery', sign: '#ffffff', bg: '#b0405f', awning: '#d9577a' },
  store: { w: [6, 7], floors: [1, 1], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#e3eef5'], roofs: ROOFS, gw: 'shop', text: '24h', sign: '#ffe45c', bg: '#1f4fa8', awning: '#2f6fd0' },
  mart: { w: [8, 10], floors: [1, 1], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#eef3e2'], roofs: ROOFS, gw: 'shop', text: 'mini mart', sign: '#ffffff', bg: '#2f8f3a', awning: '#e0582f' },
  supermarket: { w: [12, 14], floors: [1, 1], roof: 'flat', roofH: 10, ground: 34, off: 6, walls: ['#f2f2ec'], roofs: ['#c03a32'], gw: 'shop', doorW: 26, text: 'supermarket', sign: '#ffffff', bg: '#c03a32', awning: '#2f8f3a' },
  restaurant: { w: [7, 8], floors: [1, 2], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#5a2f3a', '#3a3350', '#2f4a4a'], roofs: ['#2e3648'], gw: 'shop', text: 'diner', sign: '#ffd0f0', bg: '#2a1a2a', awning: '#b02a6a', neon: '#ff4fb0' },
  cinema: { w: [9, 10], floors: [2, 2], roof: 'pediment', roofH: 12, ground: 30, off: 14, walls: ['#3a3350', '#2f2f4a'], roofs: ['#8a3a6a'], gw: 'shop', doorW: 16, text: 'cinema', sign: '#fff2a0', bg: '#2a1f4a', neon: '#6ae0ff' },
  florist: { w: [5, 6], floors: [1, 2], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#f6e2ec'], roofs: ROOFS, gw: 'shop', text: 'flower', sign: '#ffffff', bg: '#b04f8a', awning: '#e86aa6' },
  barber: { w: [5, 6], floors: [1, 1], roof: 'flat', roofH: 6, ground: 28, off: 20, walls: ['#e0eaf4'], roofs: ROOFS, gw: 'shop', text: 'hair', sign: '#ffffff', bg: '#2f4f8f', awning: '#c03a3a' },
  bank: { w: [7, 8], floors: [2, 2], roof: 'pediment', roofH: 12, ground: 30, off: 14, walls: ['#e6e2d2', '#dfe4d8'], roofs: ['#8a8a7a'], gw: 'shop', doorW: 14, text: 'bank', sign: '#ffe9a0', bg: '#1f5f4a' },
  hospital: { w: [10, 12], floors: [3, 4], roof: 'flat', roofH: 8, ground: 30, off: 12, walls: ['#f2f5f8', '#eef2f6'], roofs: ['#9aa8b8'], gw: 'shop', doorW: 18, text: 'hospital', sign: '#ffffff', bg: '#c8362e', upLit: 0.6 },
  school: { w: [10, 11], floors: [2, 2], roof: 'flat', roofH: 8, ground: 30, off: 12, walls: ['#f0d8a8', '#e8cf9a'], roofs: ['#a8472f'], gw: 'shop', doorW: 14, text: 'school', sign: '#ffffff', bg: '#2f6fd0', upLit: 0.35 },
  fire: { w: [8, 9], floors: [2, 2], roof: 'flat', roofH: 8, ground: 30, off: 12, walls: ['#ece3d8', '#e8d8d0'], roofs: ['#8a2a22'], gw: 'none', doorW: 12, text: 'fire', sign: '#ffffff', bg: '#b02a22', upLit: 0.4 },
  police: { w: [8, 8], floors: [2, 2], roof: 'flat', roofH: 8, ground: 30, off: 12, walls: ['#d0dae8', '#c8d4e4'], roofs: ['#1f3f8f'], gw: 'shop', doorW: 12, text: 'police', sign: '#ffffff', bg: '#1f3f8f', upLit: 0.5 },
  post: { w: [6, 7], floors: [1, 2], roof: 'flat', roofH: 8, ground: 30, off: 12, walls: ['#efe6cc'], roofs: ['#a82a22'], gw: 'shop', doorW: 12, text: 'post', sign: '#2a2a2a', bg: '#e8c030' },
  library: { w: [8, 9], floors: [2, 2], roof: 'pediment', roofH: 12, ground: 30, off: 12, walls: ['#d8c8a8', '#d0c0a0'], roofs: ['#6a4a32'], gw: 'shop', doorW: 14, text: 'library', sign: '#ffe9b0', bg: '#5a3a22' },
  station: { w: [8, 9], floors: [1, 1], roof: 'flat', roofH: 12, ground: 34, off: 6, walls: ['#dccfb4'], roofs: ['#3a5f86'], gw: 'shop', doorW: 14, text: 'station', sign: '#ffffff', bg: '#2f6f8f' },
  tower: { w: [6, 7], floors: [6, 8], roof: 'flat', roofH: 10, ground: 24, off: 6, walls: ['#9fb3c8', '#b8c4cf'], roofs: ['#6a7488'], gw: 'none', upLit: 0.45 },
  clock: { w: [4, 4], floors: [6, 6], roof: 'spire', roofH: 30, ground: 24, off: 6, walls: ['#d8c7a6'], roofs: ['#5a6f8a'], gw: 'none' },
};

export const WIDTH = Object.fromEntries((Object.keys(SPEC) as TownKind[]).map((k) => [k, SPEC[k].w])) as Record<TownKind, [number, number]>;
export const HAS_AWNING = (k: TownKind) => !!SPEC[k].awning;

/** Altura (px) do sprite inteiro para `floors` andares do tipo. */
export function heightFor(kind: TownKind, floors: number): number {
  const s = SPEC[kind];
  return s.ground + (floors - 1) * FLOOR_H + s.roofH;
}

/**
 * Prédio de `wt` tiles de largura em `tx`, base a `off` px acima da linha `front` (tile). `maxH` (px) limita os andares.
 * Determinístico dado `rng`.
 */
export function makeBuilding(id: string, kind: TownKind, tx: number, wt: number, front: number, rng: () => number, maxH = Infinity): TownBuilding {
  const S = SPEC[kind];
  const W = T(wt);
  const X = T(tx);
  const base = T(front) - S.off;
  let floors = S.floors[0] + Math.floor(rng() * (S.floors[1] - S.floors[0] + 1));
  while (floors > 1 && heightFor(kind, floors) > maxH) floors--;
  const groundH = S.ground;
  const facadeH = groundH + (floors - 1) * FLOOR_H;
  const roofH = S.roofH;
  const y = base - facadeH - roofH;
  const windows: TownWindow[] = [];
  const win = (x: number, wy: number, w: number, h: number, chance: number) => windows.push({ x, y: wy, w, h, lit: rng() < chance, offAt: 21 + rng() * 6 });
  const garageW = kind === 'villa' ? 44 : 0;
  if (kind !== 'clock') {
    const pitch = S.pitch ?? 16;
    const n = Math.max(1, Math.floor((W - 6) / pitch));
    const step = (W - 8) / n;
    for (let k = 1; k < floors; k++) {
      const top = base - groundH - k * FLOOR_H;
      for (let i = 0; i < n; i++) win(Math.round(X + 4 + i * step + (step - 8) / 2), top + 5, 8, 11, S.upLit ?? 0.6);
    }
  }
  const doorW = S.doorW ?? 10;
  const doorCx = kind === 'villa' ? X + (W - garageW) / 2 : X + W / 2;
  const door: PxRect = { x: Math.round(doorCx - doorW / 2), y: base - (kind === 'supermarket' ? 22 : 17), w: doorW, h: kind === 'supermarket' ? 22 : 17 };
  let sign: TownBuilding['sign'];
  const shopLike = !!S.text;
  if (shopLike && S.text) {
    const tw = [...S.text].length * 4 - 1;
    const cx = Math.round(door.x + door.w / 2);
    sign = { x: Math.round(cx - (tw + 8) / 2), y: base - groundH + 1, w: tw + 8, h: 9, text: S.text, color: S.sign ?? '#fff', bg: S.bg ?? '#333' };
  }
  const left0 = X + 4;
  const rightEnd = X + W - 4 - garageW;
  if (S.gw === 'shop') {
    const left = door.x - left0 - 3;
    if (left >= 8) win(left0, base - 15, left, 11, S.lit ?? 0.95);
    const rx = door.x + door.w + 3;
    const right = rightEnd - rx;
    if (right >= 8) win(rx, base - 15, right, 11, S.lit ?? 0.95);
  } else if (S.gw === 'house') {
    const left = door.x - X;
    if (left >= 16) win(X + Math.round(left / 2) - 5, base - 18, 10, 10, 0.6);
    const rx = door.x + door.w;
    const room = X + W - garageW - rx;
    if (room >= 16) win(rx + Math.round(room / 2) - 5, base - 18, 10, 10, 0.6);
  } else if (S.gw === 'lobby') {
    const left = door.x - left0 - 3;
    if (left >= 8) win(left0, base - 17, left, 13, 0.85);
    const rx = door.x + door.w + 3;
    const right = rightEnd - rx;
    if (right >= 8) win(rx, base - 17, right, 13, 0.85);
  } else if (kind === 'tower') win(X + 6, base - 18, W - 12, 14, 0.9);

  const pitched = S.roof === 'pitched' || S.roof === 'hip';
  const chimney = pitched && rng() < 0.6 ? 6 + Math.floor(rng() * Math.max(1, W - 22)) : undefined;
  const wall = S.walls[Math.floor(rng() * S.walls.length)];
  const roof = S.roofs[Math.floor(rng() * S.roofs.length)];
  const garage: PxRect | undefined = kind === 'villa' ? { x: X + W - garageW, y: base - 22, w: garageW - 4, h: 22 } : undefined;
  const yard: PxRect | undefined = kind === 'villa' ? { x: X - 4, y: base + 2, w: W + 8, h: S.off - 4 } : undefined;
  return {
    id,
    kind,
    x: X,
    y,
    w: W,
    h: base - y,
    base,
    floors,
    roofH,
    roofStyle: S.roof,
    wall,
    roof: kind === 'clock' ? '#5a6f8a' : roof,
    trim: '#5b5148',
    door,
    windows,
    balcony: (kind === 'house' || kind === 'townhouse') && floors >= 2 && rng() < 0.6,
    awning: S.awning,
    sign,
    seed: Math.floor(rng() * 1e9),
    groundH,
    chimney,
    garage,
    yard,
    neon: S.neon,
    style: Math.floor(rng() * 4),
  };
}

/** Recuo (px) da base do prédio até a linha da calçada. */
export const offFor = (k: TownKind): number => SPEC[k].off;

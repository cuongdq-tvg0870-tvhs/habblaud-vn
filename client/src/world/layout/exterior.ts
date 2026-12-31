// Área externa: grama, árvores, calçada e rua; pátio/jardim nos slots sem sala.
import type { WallStyle } from '../../art/api';
import { mulberry32 } from '../../../../shared/hash';
import { BUILDING_H, COL_W, CORRIDOR_Y, DOOR_X, EXT_EAST, EXT_NORTH, EXT_SOUTH, EXT_WEST, ROOM_H, SOUTH_Y, TILE } from '../constants';
import { cellRect, outerWalkRects, resortRect, slotAt, slotColumn, slotSide, warehouseRect, worldRect } from './geometry';
import type { ExteriorProp, FloorPatch, TileRect, WallItemPlacement, WallSegment } from './types';
import { layoutTown, type FacilityKind, type TownLayout } from '../town/layout';

export const EXTERIOR_WALL: WallStyle = { base: '#cfc8bd', trim: '#8a8174', pattern: 'brick', exterior: true };

export interface ExteriorLayout {
  /** Limites da área desenhada (tiles). */
  bounds: TileRect;
  floors: FloorPatch[];
  props: ExteriorProp[];
  /** Faixas da rua (y em px) e sentido (+1 = leste, -1 = oeste). */
  lanes: { y: number; dir: 1 | -1 }[];
  /** Linha central da rua (px), para as faixas tracejadas. */
  streetY: number;
  streetH: number;
  /** Tile onde a vinheta (escurecimento das bordas) começa: fim do prédio/khu ngoài à direita e embaixo. */
  fadeX: number;
  fadeY: number;
  /** Faixa de pedestres (tiles) que cruza a rua até o resort; null quando não há khu ngoài. */
  crosswalk: TileRect | null;
  /** Cidade em volta (office.json core.city) ou null. */
  town: TownLayout | null;
}

/** Fechamento do corredor e pátio de um slot sem sala. */
export interface SlotShell {
  slot: number;
  rect: TileRect;
  walls: WallSegment[];
  windows: WallItemPlacement[];
  floors: FloorPatch[];
  props: ExteriorProp[];
}

export function layoutExterior(cols: number, outer = false, city = false, layoff = true): ExteriorLayout {
  const w = cols * COL_W;
  const world = worldRect(cols, outer);
  let bounds: TileRect = outer
    ? { x: -EXT_WEST, y: -EXT_NORTH, w: Math.max(w + EXT_EAST, world.w + 8) + EXT_WEST, h: Math.max(BUILDING_H + EXT_SOUTH, world.h + 8) + EXT_NORTH }
    : { x: -EXT_WEST, y: -EXT_NORTH, w: w + EXT_WEST + EXT_EAST, h: BUILDING_H + EXT_NORTH + EXT_SOUTH };
  const px = (t: number) => t * TILE;
  const floors: FloorPatch[] = [];
  const props: ExteriorProp[] = [];
  const rng = mulberry32(0xc0de + cols);

  floors.push({ kind: 'grass', x: px(bounds.x), y: px(bounds.y), w: px(bounds.w), h: px(bounds.h), seed: 11 });
  // calçada em volta do prédio
  const south = BUILDING_H;
  floors.push({ kind: 'sidewalk', x: px(bounds.x), y: px(south + 2), w: px(bounds.w), h: px(2), seed: 12 });
  floors.push({ kind: 'street', x: px(bounds.x), y: px(south + 4), w: px(bounds.w), h: px(5), seed: 13 });
  floors.push({ kind: 'sidewalk', x: px(bounds.x), y: px(south + 9), w: px(bounds.w), h: px(2), seed: 14 });
  // caminho de pedra até a calçada, na frente da recepção
  floors.push({ kind: 'sidewalk', x: px(-3), y: px(CORRIDOR_Y), w: px(3), h: px(5), seed: 15 });
  floors.push({ kind: 'sidewalk', x: px(-3), y: px(CORRIDOR_Y + 5), w: px(2), h: px(south + 2 - CORRIDOR_Y - 5), seed: 16 });

  // árvores ao norte (fileira com variação) e a oeste/leste
  for (let x = bounds.x + 1; x < bounds.x + bounds.w - 1; x += 4 + Math.floor(rng() * 3)) {
    props.push({ kind: rng() < 0.25 ? 'pine' : 'tree', x: px(x) + Math.floor(rng() * 8), y: px(-3) - Math.floor(rng() * 20), seed: Math.floor(rng() * 1e9) });
    if (rng() < 0.6) props.push({ kind: 'bush', x: px(x + 2), y: px(-1) - 2, seed: Math.floor(rng() * 1e9) });
  }
  // bosque ao norte: fileiras irregulares cada vez mais esparsas
  for (const [row, gap] of [
    [-6, 5],
    [-10, 6],
    [-14, 8],
  ] as const) {
    for (let x = bounds.x + 2; x < bounds.x + bounds.w - 1; x += gap + Math.floor(rng() * 4)) {
      props.push({ kind: rng() < 0.3 ? 'pine' : 'tree', x: px(x) + Math.floor(rng() * 8), y: px(row) - Math.floor(rng() * 12), seed: Math.floor(rng() * 1e9) });
    }
  }
  for (const side of [-1, 1]) {
    for (const band of [0, 7, 13]) {
      const baseX = side < 0 ? -6 - band : w + 4 + band;
      for (let y = 1; y < BUILDING_H; y += 3 + Math.floor(rng() * 3)) {
        if (side < 0 && band === 0 && y >= CORRIDOR_Y - 1 && y <= south + 1) continue;
        props.push({ kind: rng() < 0.3 ? 'pine' : 'tree', x: px(baseX + Math.floor(rng() * 5)), y: px(y + 1), seed: Math.floor(rng() * 1e9) });
        if (band === 0 && rng() < 0.5) props.push({ kind: 'bush', x: px(side < 0 ? -2 : w + 1), y: px(y + 2), seed: Math.floor(rng() * 1e9) });
      }
    }
  }
  // cerca viva + flores ao longo da fachada sul e postes na calçada; diante de cada slot de
  // projeto, o trecho do caminho do jardim só tem cerca quando há sala ali
  for (let x = 0; x < w; x += 2) {
    const col = Math.floor(x / COL_W);
    const lx = x - col * COL_W;
    const southSlot = slotAt(col, 'south');
    const gate = southSlot >= 0 && (lx === DOOR_X - 1 || lx === DOOR_X + 1) ? southSlot : undefined;
    props.push({ kind: (x / 2) % 3 === 1 ? 'flowers' : 'hedge', x: px(x) + TILE, y: px(south + 1) + 10, seed: x * 7 + 3, whenRoom: gate });
  }
  for (let x = bounds.x + 4; x < bounds.x + bounds.w; x += 10) {
    props.push({ kind: 'lamp', x: px(x), y: px(south + 3) + 6, seed: x });
  }
  for (const row of [13, 17, 21]) {
    for (let x = bounds.x + 3; x < bounds.x + bounds.w - 2; x += 6 + Math.floor(rng() * 5)) {
      props.push({ kind: rng() < 0.2 ? 'pine' : 'tree', x: px(x) + Math.floor(rng() * 10), y: px(south + row) + Math.floor(rng() * 10), seed: Math.floor(rng() * 1e9) });
      if (rng() < 0.3) props.push({ kind: 'bush', x: px(x + 3), y: px(south + row + 1), seed: Math.floor(rng() * 1e9) });
    }
  }
  // khu ngoài (core.loungeAsResort): lối đi lát đá, vạch qua đường, bãi cát hai bên resort, hàng rào kho layoff
  let crosswalk: TileRect | null = null;
  if (outer) {
    const rs = resortRect(cols);
    const wh = warehouseRect(cols);
    const [hz, up, down] = outerWalkRects(cols);
    floors.push({ kind: 'sidewalk', x: px(hz.x + 1), y: px(hz.y), w: px(hz.w - 1), h: px(hz.h), seed: 21 });
    floors.push({ kind: 'sidewalk', x: px(up.x), y: px(up.y), w: px(up.w), h: px(up.h), seed: 22 });
    floors.push({ kind: 'sidewalk', x: px(down.x), y: px(down.y), w: px(down.w), h: px(south + 2 - down.y), seed: 23 });
    crosswalk = { x: down.x, y: south + 4, w: down.w, h: 5 };
    // areia em volta do resort (o mar fica só dentro da área do resort)
    floors.push({ kind: 'sand', x: px(rs.x - 7), y: px(rs.y), w: px(7), h: px(9), seed: 24 });
    floors.push({ kind: 'sand', x: px(rs.x + rs.w), y: px(rs.y), w: px(7), h: px(9), seed: 25 });
    // cerca viva separando o kho do prédio (bãi cỏ ≥ 3 ô) e fechando o lado leste
    const fence: ExteriorProp[] = [];
    for (let y = 0; layoff && y < ROOM_H; y += 2) {
      fence.push({ kind: 'hedge', x: px(w + 4) + TILE, y: px(y) + 12, seed: 300 + y });
      fence.push({ kind: 'hedge', x: px(wh.x + wh.w + 1) + TILE, y: px(y) + 12, seed: 330 + y });
    }
    // nada de árvore/poste em cima das áreas ngoài trời e dos lối đi
    const pxRect = (r: TileRect, pad: number) => ({ x0: (r.x - pad) * TILE, y0: (r.y - pad) * TILE, x1: (r.x + r.w + pad) * TILE, y1: (r.y + r.h + pad) * TILE });
    const zones = [...(layoff ? [pxRect(wh, 1)] : []), pxRect({ x: rs.x - 7, y: rs.y, w: rs.w + 14, h: rs.h }, 2), ...outerWalkRects(cols).map((r) => pxRect(r, 0))];
    const keep = (p: ExteriorProp) => !zones.some((z) => p.x >= z.x0 && p.x < z.x1 && p.y >= z.y0 && p.y - 1 <= z.y1);
    const rest = props.filter(keep);
    props.length = 0;
    props.push(...rest, ...fence);
  }
  props.push({ kind: 'bench', x: px(-4), y: px(CORRIDOR_Y + 3) + 6, seed: 1 });
  // totem com a marca na entrada principal (oeste)
  props.push({ kind: 'totem', x: px(-3) + 6, y: px(CORRIDOR_Y + 1), seed: 2 });

  const streetY = px(south + 4);
  const streetH = px(5);
  // thành phố (core.city): ruas, quarteirões e parque em volta; os props do campus ficam dentro do campus
  let town: TownLayout | null = null;
  if (city) {
    town = layoutTown(bounds, cols, crosswalk);
    const c = bounds;
    const inside = (p: ExteriorProp) => p.x >= px(c.x + 1) && p.x < px(c.x + c.w - 1) && p.y >= px(c.y + 1) && p.y < px(c.y + c.h);
    const kept = props.filter(inside);
    props.length = 0;
    props.push(...kept, ...town.props);
    campusExtras(cols, outer, layoff, town, floors, props);
    bounds = town.bounds;
    floors.unshift({ kind: 'grass', x: px(bounds.x), y: px(bounds.y), w: px(bounds.w), h: px(bounds.h), seed: 10 });
  }
  return {
    bounds,
    floors,
    props,
    lanes: [
      { y: streetY + Math.round(streetH * 0.36), dir: 1 },
      { y: streetY + Math.round(streetH * 0.86), dir: -1 },
    ],
    streetY,
    streetH,
    fadeX: outer ? world.w : w,
    fadeY: outer ? world.h : BUILDING_H,
    crosswalk,
    town,
  };
}

/** Parede externa + jardim de um slot vazio: deck de madeira com mesas e guarda-sóis, canteiros e caminho. */
export function slotShell(slot: number, lastColumn: boolean): SlotShell {
  const col = slotColumn(slot);
  const side = slotSide(slot);
  const rect = cellRect(col, side);
  const x0 = rect.x * TILE;
  const rng = mulberry32(0x9a7d + slot * 31);
  const walls: WallSegment[] = [];
  const windows: WallItemPlacement[] = [];
  const floors: FloorPatch[] = [];
  const props: ExteriorProp[] = [];
  const W = COL_W * TILE;
  const T = (n: number) => n * TILE;
  const seed = () => Math.floor(rng() * 1e9);
  /** Deck de madeira com borda de pedra (tiles locais). */
  const deck = (lx: number, ly: number, w: number, h: number) => {
    floors.push({ kind: 'sidewalk', x: x0 + T(lx), y: T(rect.y + ly), w: T(w), h: T(h), seed: slot + 7 });
    floors.push({ kind: 'wood', x: x0 + T(lx) + 4, y: T(rect.y + ly) + 4, w: T(w) - 8, h: T(h) - 8, seed: slot + 8 });
  };

  if (side === 'north') {
    // fachada com janelas fechando o corredor (linhas 10–11)
    const fy = (CORRIDOR_Y - 2) * TILE;
    walls.push({ kind: 'face', x: x0, y: fy, w: W, style: EXTERIOR_WALL });
    [4, 8, 12, 16, 20].forEach((cx, i) =>
      windows.push({ id: `shell:${slot}:janela${i}`, kind: 'window', cx: x0 + cx * TILE, baseY: CORRIDOR_Y * TILE, on: 'face', order: 0 }),
    );
    if (lastColumn) walls.push({ kind: 'cap', x: x0 + W - TILE / 2, y: fy, w: TILE / 2, h: 2 * TILE, style: EXTERIOR_WALL });
    // caminho do gramado até o deck, deck no meio e canteiros sob as janelas
    floors.push({ kind: 'sidewalk', x: x0 + T(DOOR_X), y: T(rect.y), w: T(2), h: T(3), seed: slot });
    deck(4, 3, 16, 5);
    for (const px of [7.5, 12, 16.5]) props.push({ kind: 'parasol', x: x0 + T(px), y: T(rect.y + 6) + 4, seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(4.5), y: T(rect.y + 3) + 6, seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(19.5), y: T(rect.y + 3) + 6, seed: seed(), slot });
    for (const cx of [4, 8, 12, 16, 20]) props.push({ kind: 'flowers', x: x0 + T(cx), y: T(rect.y + 9) + 12, seed: slot * 3 + cx, slot });
    props.push({ kind: 'tree', x: x0 + T(1) + 4, y: T(rect.y + 3), seed: seed(), slot });
    props.push({ kind: rng() < 0.5 ? 'pine' : 'tree', x: x0 + T(COL_W - 1) - 4, y: T(rect.y + 3) + 6, seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(1) + 8, y: T(rect.y + 8), seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(COL_W - 1) - 8, y: T(rect.y + 8), seed: seed(), slot });
  } else {
    // mureta externa fechando o corredor (linha 17) e jardim abaixo, ligado à calçada da rua
    walls.push({ kind: 'south', x: x0, y: SOUTH_Y * TILE, w: W, style: EXTERIOR_WALL });
    if (lastColumn) walls.push({ kind: 'cap', x: x0 + W - TILE / 2, y: SOUTH_Y * TILE, w: TILE / 2, h: TILE, style: EXTERIOR_WALL });
    floors.push({ kind: 'sidewalk', x: x0 + T(DOOR_X), y: T(rect.y + 1), w: T(2), h: T(rect.h - 1), seed: slot });
    // trecho entre a fachada e a calçada: só existe enquanto o slot está vazio (a cerca viva fecha)
    props.push({ kind: 'paving', x: x0 + T(DOOR_X), y: T(BUILDING_H), seed: slot, slot });
    deck(4, 3.5, 16, 5);
    for (const px of [7.5, 12, 16.5]) props.push({ kind: 'parasol', x: x0 + T(px), y: T(rect.y + 6.5) + 4, seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(4.5), y: T(rect.y + 4) + 4, seed: seed(), slot });
    props.push({ kind: 'bush', x: x0 + T(19.5), y: T(rect.y + 4) + 4, seed: seed(), slot });
    for (const cx of [4, 20]) props.push({ kind: 'flowers', x: x0 + T(cx), y: T(rect.y + 2), seed: slot * 3 + cx, slot });
    props.push({ kind: 'bench', x: x0 + T(6), y: T(rect.y + 10) + 6, seed: slot, slot });
    props.push({ kind: 'bench', x: x0 + T(18), y: T(rect.y + 10) + 6, seed: slot + 1, slot });
    props.push({ kind: 'tree', x: x0 + T(1) + 6, y: T(rect.y + 11), seed: seed(), slot });
    props.push({ kind: rng() < 0.5 ? 'pine' : 'tree', x: x0 + T(COL_W - 1) - 6, y: T(rect.y + 11) + 4, seed: seed(), slot });
    props.push({ kind: 'rock', x: x0 + T(COL_W - 2), y: T(rect.y + 2) + 4, seed: slot + 3, slot });
  }
  return { slot, rect, walls, windows, floors, props };
}

/**
 * Khuôn viên quanh văn phòng (core.city): bãi đỗ xe, sân tennis, hồ bơi, sân bóng, vườn, quán cà phê ngoài trời,
 * sân chơi; bên resort thêm dù/ghế trên cát và hồ bơi. Tái dùng equipamentos/xe/bàn của thành phố.
 */
function campusExtras(cols: number, outer: boolean, layoff: boolean, town: TownLayout, floors: FloorPatch[], props: ExteriorProp[]): void {
  const w = cols * COL_W;
  const T = (n: number) => n * TILE;
  const rng = mulberry32(0x5eed + cols);
  const seed = () => Math.floor(rng() * 1e9);
  const used: TileRect[] = [];
  const fac = (kind: FacilityKind, r: TileRect) => {
    used.push(r);
    (town.campusFacilities ??= []).push({ id: `campus${used.length}`, kind, x: T(r.x), y: T(r.y), w: T(r.w), h: T(r.h), seed: seed() });
  };
  const area = (r: TileRect) => used.push(r);
  // ---- phía bắc: lối dạo + bãi đỗ xe + thể thao + vườn
  const path: TileRect = { x: -18, y: -5, w: w + 36, h: 2 };
  area(path);
  floors.push({ kind: 'sidewalk', x: T(path.x), y: T(path.y), w: T(path.w), h: T(path.h), seed: 51 });
  const park: TileRect = { x: -18, y: -14, w: 14, h: 8 };
  area(park);
  floors.push({ kind: 'sidewalk', x: T(park.x), y: T(park.y), w: T(park.w), h: T(park.h), seed: 52 });
  floors.push({ kind: 'street', x: T(park.x) + 6, y: T(park.y) + 6, w: T(park.w) - 12, h: T(park.h) - 12, seed: 41 });
  for (let i = 0; i < 4; i++) {
    if (rng() < 0.85) town.parked.push({ kind: rng() < 0.2 ? 'taxi' : 'car', x: T(park.x + 2 + i * 3), y: T(park.y + 3), variant: Math.floor(rng() * 6), flip: false });
    if (rng() < 0.7) town.parked.push({ kind: 'car', x: T(park.x + 2 + i * 3), y: T(park.y + 7) - 4, variant: Math.floor(rng() * 6), flip: true });
  }
  props.push({ kind: 'lamp', x: T(park.x + park.w) - 6, y: T(park.y + 4), seed: seed() });
  fac('tennis', { x: 0, y: -12, w: 10, h: 5 });
  const pool: TileRect = { x: 13, y: -13, w: 10, h: 6 };
  fac('pool', pool);
  for (const dx of [0.5, pool.w - 0.5]) props.push({ kind: 'parasol', x: T(pool.x + dx), y: T(pool.y + pool.h) + 10, seed: seed() });
  if (w >= 44) fac('pitch', { x: 26, y: -13, w: 16, h: 6 });
  fac('garden', { x: w + 2, y: -12, w: 5, h: 4 });
  fac('orchard', { x: w + 9, y: -13, w: 8, h: 5 });
  for (let x = -16; x < w + 18; x += 6) props.push({ kind: x % 12 === 2 ? 'lamp' : 'bush', x: T(x), y: T(path.y) - 4, seed: seed() });
  for (let x = -15; x < w + 18; x += 9) props.push({ kind: 'bench', x: T(x), y: T(path.y + path.h) + 6, seed: seed() });
  // ---- phía tây: quán cà phê ngoài trời, vườn hoa, sân chơi
  const deck: TileRect = { x: -18, y: 2, w: 11, h: 7 };
  area(deck);
  floors.push({ kind: 'sidewalk', x: T(deck.x), y: T(deck.y), w: T(deck.w), h: T(deck.h), seed: 53 });
  floors.push({ kind: 'wood', x: T(deck.x) + 4, y: T(deck.y) + 4, w: T(deck.w) - 8, h: T(deck.h) - 8, seed: 54 });
  for (const [dx, dy] of [[2, 2], [6, 2], [2, 5], [6, 5], [9, 3.5]] as const) town.tables.push({ x: T(deck.x + dx), y: T(deck.y + dy), seed: seed() });
  for (const [dx, dy] of [[4, 3], [8, 6]] as const) props.push({ kind: 'parasol', x: T(deck.x + dx), y: T(deck.y + dy), seed: seed() });
  for (let x = deck.x; x < deck.x + deck.w; x += 2) props.push({ kind: 'flowers', x: T(x) + 8, y: T(deck.y + deck.h) + 6, seed: seed() });
  fac('garden', { x: -17, y: 11, w: 5, h: 4 });
  fac('playground', { x: -17, y: 17, w: 7, h: 5 });
  props.push({ kind: 'rock', x: T(-10), y: T(13), seed: seed() });
  // ---- phía đông (chỗ kho layoff cũ khi không còn layoff)
  if (outer && !layoff) {
    fac('schoolyard', { x: w + 7, y: 1, w: 8, h: 5 });
    fac('garden', { x: w + 16, y: 2, w: 5, h: 4 });
    for (const dx of [8, 12, 17, 20]) props.push({ kind: 'bench', x: T(w + dx), y: T(8) + 6, seed: seed() });
    for (let x = w + 7; x < w + 22; x += 3) props.push({ kind: 'flowers', x: T(x), y: T(10), seed: seed() });
  }
  // ---- quanh resort: dù + ghế trên bãi cát, hồ bơi phía tây
  if (outer) {
    const rs = resortRect(cols);
    for (const sx of [rs.x - 6, rs.x + rs.w + 1]) {
      props.push({ kind: 'parasol', x: T(sx + 2), y: T(rs.y + 3), seed: seed() });
      props.push({ kind: 'parasol', x: T(sx + 4), y: T(rs.y + 7), seed: seed() });
      props.push({ kind: 'bench', x: T(sx + 1), y: T(rs.y + 5) + 6, seed: seed() });
      props.push({ kind: 'flowers', x: T(sx + 3), y: T(rs.y + 1), seed: seed() });
    }
    fac('pool', { x: -19, y: rs.y + 1, w: 10, h: 6 });
    props.push({ kind: 'parasol', x: T(-8), y: T(rs.y + 3), seed: seed() });
  }
  // gỡ cây/bụi cũ đè lên các khu mới
  const hit = (p: ExteriorProp) => used.some((r) => p.x >= T(r.x - 1) && p.x < T(r.x + r.w + 1) && p.y >= T(r.y - 1) && p.y < T(r.y + r.h + 1));
  const keep = props.filter((p) => (p.kind !== 'tree' && p.kind !== 'pine' && p.kind !== 'bush') || !hit(p));
  props.length = 0;
  props.push(...keep);
}

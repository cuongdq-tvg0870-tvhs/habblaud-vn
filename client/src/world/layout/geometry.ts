// Geometria do prédio: mapeamento de slots, colunas e retângulos. Puro e testável.
import { BUILDING_H, COL_W, CORE_COLS, CORRIDOR_H, CORRIDOR_Y, DOOR_W, DOOR_X, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants';
import { coreOptions } from './core';
import type { TileRect } from './types';

export type Side = 'north' | 'south';

/** Coluna do prédio (0 = núcleo A) ocupada por um slot de sala de projeto. */
export function slotColumn(slot: number): number {
  return Math.floor((Math.max(0, slot) + slotBase()) / 2);
}

/** Células (coluna*2 + lado) ocupadas pelo núcleo: 4 no prédio original; 1 (só a copa) com core.minimal. */
export function slotBase(): number {
  return coreOptions().minimal ? 1 : CORE_COLS * 2;
}

/** Colunas do núcleo (2, ou 1 com core.minimal). */
export function coreCols(): number {
  return coreOptions().minimal ? 1 : CORE_COLS;
}

/** Slot par = norte do corredor; ímpar = sul. */
export function slotSide(slot: number): Side {
  return (Math.max(0, slot) + slotBase()) % 2 === 0 ? 'north' : 'south';
}

/** Retângulo (tiles) de uma sala em uma coluna/lado. */
export function cellRect(col: number, side: Side): TileRect {
  return { x: col * COL_W, y: side === 'north' ? NORTH_Y : SOUTH_Y, w: COL_W, h: ROOM_H };
}

export function slotRect(slot: number): TileRect {
  return cellRect(slotColumn(slot), slotSide(slot));
}

/** Slot correspondente a uma coluna/lado de projeto (inverso de slotColumn/slotSide). */
export function slotAt(col: number, side: Side): number {
  return col * 2 + (side === 'north' ? 0 : 1) - slotBase();
}

/** Total de colunas do prédio para um conjunto de slots em uso (mínimo: 1 coluna de projeto; com core.minimal, 1 coluna no total). */
export function columnsFor(slots: Iterable<number>): number {
  let maxSlot = 0;
  for (const s of slots) maxSlot = Math.max(maxSlot, s);
  return Math.floor((maxSlot + slotBase()) / 2) + 1;
}

export function corridorRect(cols: number): TileRect {
  return { x: 0, y: CORRIDOR_Y, w: cols * COL_W, h: CORRIDOR_H };
}

export function buildingRect(cols: number): TileRect {
  return { x: 0, y: 0, w: cols * COL_W, h: BUILDING_H };
}

export function rectPx(r: TileRect): { x: number; y: number; w: number; h: number } {
  return { x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE };
}

export function inRect(r: TileRect, tx: number, ty: number): boolean {
  return tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h;
}

// ---------------------------------------------------------------- khu ngoài dãy nhà (resort + kho layoff)
// Chỉ dùng khi office.json bật core.loungeAsResort. Tất cả neo theo mép ĐÔNG của toà nhà (E = cols*COL_W),
// vì lối ra duy nhất của toà nhà là cửa kính ở đầu đông hành lang (lưới đi bộ không có toạ độ âm).

/** Slot giả của phòng layoff đặt ở nhà kho riêng (không chiếm ô trong dãy nhà). */
export const OUTER_SLOT = -2;
/** Khoảng trống (tiles) giữa toà nhà và nhà kho layoff: bãi cỏ + hàng rào. */
export const WAREHOUSE_GAP = 6;
/** Resort nằm cách mép nam toà nhà: vỉa hè 2 + đường 5 + vỉa hè 2 + 2 hàng cỏ. */
export const RESORT_DY = 11;
/** Lề lưới đi bộ phía đông/nam quanh các khu ngoài. */
const OUTER_PAD = 2;

/** Resort bãi biển: dải RỘNG ở nam, bên kia đường, chạy suốt từ mép tây toà nhà tới hết kho layoff (đông). */
export function resortRect(cols: number): TileRect {
  const wh = warehouseRect(cols);
  return { x: 0, y: BUILDING_H + RESORT_DY, w: wh.x + wh.w, h: ROOM_H };
}

/** Cột (tile tuyệt đối) bắt đầu của lối vào resort (3 ô), thẳng hàng với lối đi bộ E+1..E+3 từ cửa kính hành lang. */
export function resortDoorX(cols: number): number {
  return cols * COL_W + 1;
}

/** Nhà kho layoff: góc đông bắc, cách toà nhà WAREHOUSE_GAP tiles, cửa quay xuống lối đi ngang. */
export function warehouseRect(cols: number): TileRect {
  return { x: cols * COL_W + WAREHOUSE_GAP, y: 0, w: COL_W, h: ROOM_H };
}

/** Lối đi bộ ngoài trời (tiles tuyệt đối): cửa kính hành lang -> kho layoff, và xuống vạch qua đường -> resort. */
export function outerWalkRects(cols: number): TileRect[] {
  const e = cols * COL_W;
  const wh = warehouseRect(cols);
  const rs = resortRect(cols);
  const sidewalkN = BUILDING_H + 2;
  const sidewalkS = BUILDING_H + 9;
  return [
    { x: e - 1, y: CORRIDOR_Y + 1, w: wh.x + DOOR_X + DOOR_W - (e - 1), h: 3 }, // ngang: cửa hành lang -> chân cửa kho
    { x: wh.x + DOOR_X, y: wh.y + ROOM_H, w: DOOR_W, h: 2 }, // lên cửa kho
    { x: resortDoorX(cols), y: CORRIDOR_Y + 1, w: 3, h: rs.y - CORRIDOR_Y - 1 }, // dọc xuống resort (qua vạch)
    { x: resortDoorX(cols) - 2, y: sidewalkN, w: 7, h: 2 },
    { x: resortDoorX(cols) - 2, y: sidewalkS, w: 7, h: 2 },
  ];
}

/** Toàn bộ thế giới đi bộ được (tiles): toà nhà + resort (nam) + kho (đông). */
export function worldRect(cols: number, outer: boolean): TileRect {
  if (!outer) return buildingRect(cols);
  const wh = warehouseRect(cols);
  const rs = resortRect(cols);
  return { x: 0, y: 0, w: Math.max(cols * COL_W, wh.x + wh.w, rs.x + rs.w) + OUTER_PAD, h: rs.y + rs.h + OUTER_PAD };
}

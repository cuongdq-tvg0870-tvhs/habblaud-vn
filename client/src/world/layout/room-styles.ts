// Nội thất theo vai trò của các phòng cố định (office.json): Đại ca, Điều phối, PM, Dev, QA, Research, Layoff.
// Mỗi kiểu dùng đồ sẵn có + vài đồ pixel riêng (art/furniture/boss.ts). Số chỗ ngồi không ít hơn phòng văn phòng gốc.
// Toạ độ cục bộ (tiles), phòng không soi gương; làn cửa (cột 6–9, hàng 2–3 và 9–10) luôn để trống.
import { type Dir, type FurnitureKind, type RoomTheme } from '../../art/api';
import type { RoomStyle } from '../../../../shared/types';
import { TILE } from '../constants';
import type { SpotOpts } from './builder';
import type { SpotKind } from './types';

export type StyledKind = Exclude<RoomStyle, 'office'>;

export interface StyleCtx {
  north: boolean;
  theme: RoomTheme;
  seed: number;
  pick: <T>(arr: readonly T[]) => T;
  furn: (kind: FurnitureKind, lx: number, ly: number, variant?: string, o?: { dx?: number; dy?: number; order?: number; seat?: string }) => string;
  seat: (kind: SpotKind, fk: FurnitureKind, lx: number, ly: number, dir: Dir, variant?: string, o?: SpotOpts & { order?: number; noFurniture?: boolean; furnitureId?: string }, dirVariant?: boolean) => unknown;
  spot: (kind: SpotKind, lx: number, ly: number, dir: Dir, o?: SpotOpts) => unknown;
  wall: (kind: FurnitureKind, cx: number, variant?: string, o?: { order?: number }) => string;
  rug: (lx: number, ly: number, w: number, h: number, color: string, seed: number) => void;
  /** Tô sáng/tối uma cor hex. */
  shade: (hex: string, amount: number) => string;
  /** Tom aplicado sobre o piso (área.floorTint). */
  tint: (hex: string) => void;
}

const BEANBAGS = ['red', 'blue', 'yellow', 'green'] as const;
const PLANTS = ['palm', 'ficus', 'monstera', 'bonsai'] as const;

/** Estilo padrão pelo id da sala (role:boss -> boss ...). */
export function styleForRoomId(id: string): StyledKind | null {
  if (!id.startsWith('role:')) return null;
  const key = id.slice(5);
  return (['boss', 'lead', 'pm', 'dev', 'qa', 'research', 'layoff'] as const).find((s) => s === key) ?? null;
}

/** Mesa central comprida (duas meeting_table) com 6 cadeiras de cada lado; devolve a ordem de preferência usada. */
function centralTable(c: StyleCtx, x0: number, rank0: number): void {
  c.furn('meeting_table', x0, 5, undefined, { order: 0.4 });
  c.furn('meeting_table', x0 + 3, 5, undefined, { order: 0.41 });
  for (let i = 0; i < 6; i++) {
    const lx = x0 + i;
    c.seat('desk', 'office_chair_front', lx, 4, 'down', c.theme.chairVariant, { rank: rank0 + i * 2 + 1, side: 'N', order: 0.55 + i * 0.01 });
    c.seat('desk', 'office_chair', lx, 7, 'up', c.theme.chairVariant, { rank: rank0 + i * 2, side: 'S', order: 0.6 + i * 0.01 });
  }
}

/** Mesas individuais encostadas nas laterais (2 de cada lado), de frente para a câmera. */
function wallDesks(c: StyleCtx, variant: string | undefined, rank0: number): void {
  const spots: [number, number][] = [[1, 4], [1, 7], [13, 4], [13, 7]];
  spots.forEach(([lx, ly], i) => {
    const id = c.furn('desk', lx, ly, variant, { order: 0.45 + i * 0.01, seat: `W${i}` });
    c.seat('desk', 'office_chair', lx, ly + 1, 'up', c.theme.chairVariant, { dx: TILE / 2, deskId: id, rank: rank0 + i, side: 'S', order: 0.62 + i * 0.01 });
  });
}

/** Ilha 3x2 de seis lugares face a face (a do escritório padrão), colunas 2–7. */
function island(c: StyleCtx, variant: string | undefined, rank0 = 0): void {
  const ranks = [2, 0, 4];
  for (let i = 0; i < 3; i++) {
    const lx = 2 + i * 2;
    const back = c.furn('desk_back', lx, 5, variant, { order: 0.35 + i * 0.05, seat: `N${i}` });
    const front = c.furn('desk', lx, 6, variant, { order: 0.4 + i * 0.05, seat: `S${i}` });
    c.seat('desk', 'office_chair_front', lx, 4, 'down', c.theme.chairVariant, { dx: TILE / 2, deskId: back, rank: rank0 + ranks[i] + 1, side: 'N', order: 0.55 + i * 0.03 });
    c.seat('desk', 'office_chair', lx, 7, 'up', c.theme.chairVariant, { dx: TILE / 2, deskId: front, rank: rank0 + ranks[i], side: 'S', order: 0.6 + i * 0.03 });
  }
}

function stands(c: StyleCtx, which: 'center' | 'sides' = 'center'): void {
  c.spot('stand', 9, 3, 'left');
  if (which === 'center') {
    c.spot('stand', 1, 7, 'right');
    c.spot('stand', 13, 9, 'up', { dy: -2 });
  } else {
    c.spot('stand', 3, 9, 'up', { dy: -2 });
    c.spot('stand', 12, 9, 'up', { dy: -2 });
  }
}

/** Sala do Đại ca: mesa de diretor, poltrona de couro, cofre, vitrine de troféus, bar de chá e cantinho de visitas. */
function boss(c: StyleCtx): void {
  const { north } = c;
  c.rug(3.5, 6, 9, 4.2, '#8f2a2e', c.seed);
  c.rug(5.5, 3.4, 5, 2.8, '#2b2a30', c.seed + 1);
  // parede
  if (north) {
    c.wall('painting', 2.5, undefined, { order: 0.5 });
    c.wall('clock', 10.2, undefined, { order: 0.7 });
    c.wall('tv', 12.8, undefined, { order: 0.55 });
  } else {
    c.wall('painting', 2.5, undefined, { order: 0.5 });
    c.wall('clock', 8, undefined, { order: 0.7 });
    c.wall('tv', 13.5, undefined, { order: 0.55 });
  }
  c.furn('bookshelf', 4, 2, undefined, { order: 0.25 });
  c.spot('shelf', 4, 3, 'up', { dx: 8, dy: -2 });
  // mesa + poltrona (o Đại ca senta aqui, virado para quem entra)
  c.furn('boss_desk', 6, 5, undefined, { order: 0.4 });
  c.seat('desk', 'boss_chair', 7, 4, 'down', undefined, { dx: TILE / 2, rank: 0, side: 'N', order: 0.55 });
  // cofre, vitrine, globo, bar
  c.furn('safe', 1, 3, undefined, { order: 0.3 });
  c.furn('trophy_cabinet', 1, 5, undefined, { order: 0.32 });
  c.furn('bar_cart', 14, 4, undefined, { order: 0.34 });
  c.furn('globe', 12, 3, undefined, { order: 0.36 });
  c.furn('floor_lamp', 14, 6, undefined, { order: 0.38 });
  c.furn('plant_tall', 14, 3, 'ficus', { order: 0.2 });
  c.furn('plant_tall', 1, 9, 'palm', { order: 0.21 });
  c.furn('plant_tall', 14, 9, 'monstera', { order: 0.22 });
  // canto de visitas: sofá (de costas), mesa de centro, duas poltronas
  const sofa = c.furn('sofa', 5, 8, 'up', { order: 0.5 });
  for (let i = 0; i < 3; i++) c.seat('nook', 'sofa', 5 + i, 8, 'up', 'up', { noFurniture: true, furnitureId: sofa });
  c.furn('coffee_table', 6, 7, undefined, { order: 0.45 });
  c.seat('nook', 'armchair', 5, 7, 'right', undefined, { order: 0.55 }, true);
  c.seat('nook', 'armchair', 8, 7, 'left', undefined, { order: 0.56 }, true);
  c.spot('stand', 11, 8, 'up', { dy: -2 });
  c.spot('stand', 3, 3, 'right');
  c.spot('stand', 11, 5, 'left');
}

/** Phòng chỉ huy: bàn họp dài ở giữa, 2 TV treo tường, bảng trắng, bàn đơn dọc tường. */
function lead(c: StyleCtx): void {
  const { north } = c;
  c.rug(4.5, 3.4, 7.5, 5.8, c.shade(c.theme.carpet, 0.1), c.seed);
  if (north) {
    c.wall('whiteboard', 4.5, undefined, { order: 0.6 });
    c.wall('tv', 11.2, undefined, { order: 0.55 });
    c.wall('tv', 13.6, undefined, { order: 0.56 });
    c.spot('whiteboard', 4, 2, 'up', { dx: 8, dy: 2 });
  } else {
    c.wall('whiteboard', 2.5, undefined, { order: 0.6 });
    c.wall('clock', 8, undefined, { order: 0.7 });
    c.wall('tv', 13.6, undefined, { order: 0.55 });
    c.spot('whiteboard', 2, 2, 'up', { dx: 8, dy: 2 });
  }
  centralTable(c, 5, 0);
  wallDesks(c, c.theme.deskVariant, 12);
  c.furn('floor_lamp', 14, 3, undefined, { order: 0.3 });
  c.furn('plant_tall', 1, 10, 'ficus', { order: 0.2 });
  c.furn('plant_tall', 14, 10, 'palm', { order: 0.21 });
  c.furn('filing_cabinet', 3, 3, undefined, { order: 0.32 });
  c.furn('printer', 12, 10, undefined, { order: 0.33 });
  c.furn('trash_bin', 4, 10, undefined, { order: 0.34 });
  stands(c, 'sides');
  c.spot('stand', 11, 3, 'right');
  c.spot('stand', 3, 8, 'right');
}

/** PM: bảng kanban, giá hồ sơ, lịch treo tường, bàn họp nhỏ. */
function pm(c: StyleCtx): void {
  const { north } = c;
  island(c, c.theme.deskVariant);
  if (north) {
    c.wall('whiteboard', 4.5, undefined, { order: 0.6 });
    c.wall('clock', 10, undefined, { order: 0.7 });
    c.wall('poster', 11.1, 'ship_it', { order: 0.5 });
    c.wall('whiteboard', 13.4, undefined, { order: 0.62 });
    c.spot('whiteboard', 4, 2, 'up', { dx: 8, dy: 2 });
  } else {
    c.wall('whiteboard', 2.5, undefined, { order: 0.6 });
    c.wall('poster', 8, 'ship_it', { order: 0.5 });
    c.wall('clock', 13.4, undefined, { order: 0.7 });
    c.spot('whiteboard', 2, 2, 'up', { dx: 8, dy: 2 });
  }
  // bàn họp nhỏ với 4 ghế đẩu
  c.furn('meeting_table', 10, 5, undefined, { order: 0.45 });
  c.seat('stool', 'stool', 10, 4, 'down', undefined, { order: 0.65 });
  c.seat('stool', 'stool', 12, 4, 'down', undefined, { order: 0.66 });
  c.seat('stool', 'stool', 10, 7, 'up', undefined, { order: 0.67 });
  c.seat('stool', 'stool', 12, 7, 'up', undefined, { order: 0.68 });
  for (const ly of [3, 4, 5]) c.furn('binder_shelf', 14, ly, undefined, { order: 0.3 + ly * 0.01 });
  c.furn('plant_tall', 12, 10, c.pick(PLANTS), { order: 0.2 });
  c.spot('stand', 11, 9, 'up', { dy: -2 });
  c.furn('floor_lamp', 14, 8, undefined, { order: 0.34 });
  c.furn('printer', 1, 10, undefined, { order: 0.4 });
  c.furn('binder_shelf', 2, 10, undefined, { order: 0.41 });
  c.furn('filing_cabinet', 3, 10, undefined, { order: 0.42 });
  c.seat('nook', 'beanbag', 11, 10, 'up', c.pick(BEANBAGS), { order: 0.43 });
  c.seat('nook', 'beanbag', 13, 10, 'up', c.pick(BEANBAGS), { order: 0.44 });
  c.furn('trash_bin', 9, 6, undefined, { order: 0.7 });
  stands(c);
}

/** Dev: bàn dày hơn, beanbag, máy bán đồ ăn vặt, ánh sáng tối hơn, poster. */
function dev(c: StyleCtx): void {
  const { north } = c;
  c.tint(c.shade(c.theme.carpet, -0.35));
  island(c, 'dark');
  if (north) {
    c.wall('whiteboard', 4.5, undefined, { order: 0.6 });
    c.wall('poster', 10, 'code', { order: 0.5 });
    c.wall('poster', 11.3, 'bug', { order: 0.51 });
    c.wall('window', 13, undefined, { order: 0.4 });
    c.spot('whiteboard', 4, 2, 'up', { dx: 8, dy: 2 });
  } else {
    c.wall('whiteboard', 2.5, undefined, { order: 0.6 });
    c.wall('poster', 12.3, 'code', { order: 0.5 });
    c.wall('poster', 13.6, 'bug', { order: 0.51 });
    c.spot('whiteboard', 2, 2, 'up', { dx: 8, dy: 2 });
  }
  // góc thư giãn: 2 beanbag + 3 beanbag quanh bàn thấp
  c.rug(9.6, 3.7, 4.8, 4.6, c.shade(c.theme.carpet2, -0.2), c.seed + 2);
  c.furn('coffee_table', 10, 5, undefined, { order: 0.45 });
  c.seat('nook', 'armchair', 9, 5, 'right', undefined, { order: 0.65 }, true);
  c.seat('nook', 'armchair', 12, 5, 'left', undefined, { order: 0.66 }, true);
  c.seat('nook', 'beanbag', 10, 7, 'up', c.pick(BEANBAGS), { order: 0.67 });
  c.seat('nook', 'beanbag', 11, 7, 'up', c.pick(BEANBAGS), { order: 0.68 });
  c.seat('nook', 'beanbag', 11, 3, 'down', c.pick(BEANBAGS), { order: 0.69 });
  c.furn('vending_machine', 14, 4, undefined, { order: 0.3 });
  c.spot('snack', 14, 5, 'up', { dy: -3 });
  c.furn('plant_tall', 14, 2, c.pick(PLANTS), { order: 0.2 });
  c.furn('floor_lamp', 14, 8, undefined, { order: 0.34 });
  // góc dưới: beanbag + bàn đứng
  c.rug(1.5, 8.85, 4, 2, c.shade(c.theme.carpet, -0.1), c.seed + 3);
  c.seat('nook', 'beanbag', 2, 10, 'up', c.pick(BEANBAGS), { order: 0.6 });
  c.seat('nook', 'beanbag', 4, 10, 'up', c.pick(BEANBAGS), { order: 0.61 });
  c.furn('plant_small', 3, 10, 'fern', { order: 0.2 });
  c.furn('cafe_table', 12, 10, undefined, { order: 0.2 });
  c.spot('stand', 12, 9, 'down', { dy: -1 });
  c.furn('trash_bin', 9, 6, undefined, { order: 0.7 });
  stands(c);
}

/** QA: nhiều bàn kiểm thử, tủ hồ sơ, đèn đứng, poster bug. */
function qa(c: StyleCtx): void {
  const { north } = c;
  island(c, 'white');
  if (north) {
    c.wall('whiteboard', 4.5, undefined, { order: 0.6 });
    c.wall('poster', 10, 'bug', { order: 0.5 });
    c.wall('poster', 11.2, 'bug', { order: 0.51 });
    c.wall('clock', 13, undefined, { order: 0.7 });
    c.spot('whiteboard', 4, 2, 'up', { dx: 8, dy: 2 });
  } else {
    c.wall('whiteboard', 2.5, undefined, { order: 0.6 });
    c.wall('poster', 12.2, 'bug', { order: 0.5 });
    c.wall('poster', 13.4, 'bug', { order: 0.51 });
    c.wall('clock', 8, undefined, { order: 0.7 });
    c.spot('whiteboard', 2, 2, 'up', { dx: 8, dy: 2 });
  }
  // cột tủ hồ sơ + đèn
  for (const ly of [3, 4, 5, 6]) c.furn('filing_cabinet', 14, ly, undefined, { order: 0.3 + ly * 0.01 });
  c.furn('floor_lamp', 14, 8, undefined, { order: 0.34 });
  c.furn('plant_tall', 14, 2, c.pick(PLANTS), { order: 0.2 });
  // bàn thử máy (thêm 2 chỗ) cạnh bàn họp tròn
  c.furn('cafe_table', 11, 4, undefined, { order: 0.45 });
  c.seat('stool', 'stool', 10, 4, 'right', undefined, { order: 0.65 });
  c.seat('stool', 'stool', 12, 4, 'left', undefined, { order: 0.66 });
  c.furn('cafe_table', 11, 7, undefined, { order: 0.46 });
  c.seat('stool', 'stool', 10, 7, 'right', undefined, { order: 0.67 });
  c.seat('stool', 'stool', 12, 7, 'left', undefined, { order: 0.68 });
  c.furn('printer', 1, 10, undefined, { order: 0.4 });
  c.furn('filing_cabinet', 2, 10, undefined, { order: 0.41 });
  c.furn('filing_cabinet', 3, 10, undefined, { order: 0.42 });
  c.furn('trash_bin', 4, 10, undefined, { order: 0.43 });
  c.seat('nook', 'beanbag', 11, 10, 'up', c.pick(BEANBAGS), { order: 0.44 });
  c.seat('nook', 'beanbag', 13, 10, 'up', c.pick(BEANBAGS), { order: 0.45 });
  c.spot('stand', 11, 9, 'up', { dy: -2 });
  c.furn('trash_bin', 9, 6, undefined, { order: 0.7 });
  stands(c);
}

/** Research: thư viện, giá sách kín tường, bàn đọc dài, ghế đọc sách, quả địa cầu. */
function research(c: StyleCtx): void {
  const { north } = c;
  c.rug(4.5, 3.4, 7.5, 5.8, c.shade(c.theme.carpet2, 0.2), c.seed);
  // tường: chỉ biển + đồng hồ (giá sách che phần còn lại)
  if (north) {
    for (const lx of [1, 3, 10, 12]) c.furn('bookshelf', lx, 2, undefined, { order: 0.25 });
    c.furn('binder_shelf', 14, 2, undefined, { order: 0.26 });
    c.furn('binder_shelf', 5, 2, undefined, { order: 0.27 });
  } else {
    for (const lx of [1, 3, 12]) c.furn('bookshelf', lx, 2, undefined, { order: 0.25 });
    c.furn('binder_shelf', 14, 2, undefined, { order: 0.26 });
    c.furn('binder_shelf', 5, 2, undefined, { order: 0.27 });
  }
  c.spot('shelf', 3, 3, 'up', { dx: 8, dy: -2 });
  centralTable(c, 5, 0);
  // ghế đọc sách + đèn + quả địa cầu
  c.seat('nook', 'armchair', 1, 5, 'right', undefined, { order: 0.55 }, true);
  c.seat('nook', 'armchair', 1, 8, 'right', undefined, { order: 0.56 }, true);
  c.seat('nook', 'armchair', 14, 5, 'left', undefined, { order: 0.57 }, true);
  c.seat('nook', 'armchair', 14, 8, 'left', undefined, { order: 0.58 }, true);
  c.furn('floor_lamp', 1, 4, undefined, { order: 0.3 });
  c.furn('floor_lamp', 14, 4, undefined, { order: 0.31 });
  c.furn('globe', 1, 6, undefined, { order: 0.32 });
  c.furn('plant_tall', 14, 6, 'ficus', { order: 0.2 });
  c.furn('plant_tall', 1, 10, 'bonsai', { order: 0.21 });
  c.furn('plant_tall', 14, 10, 'palm', { order: 0.22 });
  c.furn('trash_bin', 3, 10, undefined, { order: 0.4 });
  stands(c, 'sides');
  c.spot('stand', 11, 3, 'right');
  c.spot('stand', 3, 3, 'left');
}

/** Layoff: thùng các-tông chồng đống, ghế đẩu, ánh sáng lạnh, cây héo, không máy tính. */
function layoff(c: StyleCtx): void {
  const { north } = c;
  c.tint('#6d7b92');
  c.rug(3, 4, 10, 5, '#586174', c.seed);
  if (north) c.wall('clock', 10, undefined, { order: 0.7 });
  else c.wall('clock', 8, undefined, { order: 0.7 });
  // chồng thùng dọc tường và góc
  for (const [lx, ly] of [[1, 3], [2, 3], [14, 3], [14, 4], [1, 10], [14, 10], [13, 10]] as const) c.furn('cardboard_stack', lx, ly, undefined, { order: 0.3 + lx * 0.005 });
  // ghế đẩu thành hàng + thùng dùng làm chỗ ngồi
  [3, 5, 10, 12].forEach((lx, i) => {
    c.seat('stool', 'stool', lx, 5, 'down', undefined, { order: 0.6 + i * 0.01 });
    c.seat('stool', 'stool', lx, 8, 'up', undefined, { order: 0.65 + i * 0.01 });
  });
  [4, 11].forEach((lx, i) => c.seat('nook', 'cardboard_box', lx, 6, 'down', undefined, { order: 0.7 + i * 0.01 }));
  c.seat('nook', 'cardboard_box', 2, 8, 'right', undefined, { order: 0.72 });
  c.seat('nook', 'cardboard_box', 13, 8, 'left', undefined, { order: 0.73 });
  c.seat('nook', 'cardboard_box', 5, 3, 'down', undefined, { order: 0.74 });
  c.seat('nook', 'cardboard_box', 11, 3, 'down', undefined, { order: 0.75 });
  c.furn('plant_small', 3, 3, 'dead', { order: 0.2 });
  c.furn('plant_small', 13, 3, 'dead', { order: 0.21 });
  c.furn('trash_bin', 7, 6, undefined, { order: 0.7 });
  stands(c, 'sides');
  c.spot('stand', 11, 5, 'left');
  c.spot('stand', 3, 6, 'right');
}

const FURNISH: Record<StyledKind, (c: StyleCtx) => void> = { boss, lead, pm, dev, qa, research, layoff, ops, kanban, library, hacker, studio, lab };

export function furnishStyled(style: StyledKind, c: StyleCtx): void {
  FURNISH[style](c);
}

// ---------------------------------------------------------------------------------------------------------------
// Phòng ban theo chủ đề: ops (NASA), kanban, library (thư viện cổ), hacker (hang hacker), studio, lab (QA).
// Dùng lại chỗ ngồi/đường đi của các kiểu cũ để không giảm số chỗ.

const GAMING = ['red', 'green', 'blue'] as const;

/** Phòng chỉ huy kiểu NASA: 2 hàng bàn điều khiển cong, dãy màn hình + bản đồ trên tường. */
function ops(c: StyleCtx): void {
  const { north } = c;
  c.tint(c.shade(c.theme.carpet, -0.3));
  c.rug(4.5, 3.4, 7.5, 5.8, '#1d2a3f', c.seed);
  if (north) {
    c.wall('ops_screens', 4, undefined, { order: 0.6 });
    c.wall('countdown', 10.7, undefined, { order: 0.7 });
    c.wall('world_map', 13.5, undefined, { order: 0.55 });
  } else {
    c.wall('ops_screens', 3, undefined, { order: 0.6 });
    c.wall('countdown', 7, undefined, { order: 0.7 });
    c.wall('world_map', 13.5, undefined, { order: 0.55 });
  }
  c.spot('stand', 3, 3, 'up');
  // 2 hàng x 2 bàn điều khiển (3 ô), ghế ngay phía nam quay lên
  [4, 7].forEach((ly, row) => {
    [5, 8].forEach((lx, k) => {
      c.furn('console_desk', lx, ly, undefined, { order: 0.4 + row * 0.05 + k * 0.01 });
      for (let i = 0; i < 3; i++) c.seat('desk', 'office_chair', lx + i, ly + 1, 'up', 'blue', { rank: row * 6 + k * 3 + i, side: 'S', order: 0.6 + row * 0.03 + i * 0.01 });
    });
  });
  wallDesks(c, c.theme.deskVariant, 12);
  c.furn('floor_lamp', 14, 3, undefined, { order: 0.3 });
  c.furn('plant_tall', 1, 10, 'ficus', { order: 0.2 });
  c.furn('plant_tall', 14, 10, 'palm', { order: 0.21 });
  c.furn('printer', 12, 10, undefined, { order: 0.33 });
  c.furn('trash_bin', 4, 10, undefined, { order: 0.34 });
  stands(c, 'sides');
  c.spot('stand', 11, 3, 'right');
  c.spot('stand', 3, 8, 'right');
}

/** Phòng bảng kanban: tường thẻ dán, lịch, đồng hồ đếm ngược, bàn tròn họp. */
function kanban(c: StyleCtx): void {
  const { north } = c;
  island(c, c.theme.deskVariant);
  if (north) {
    c.wall('kanban_wall', 4.5, undefined, { order: 0.6 });
    c.wall('calendar', 10.2, undefined, { order: 0.7 });
    c.wall('countdown', 12, undefined, { order: 0.65 });
    c.wall('calendar', 14, undefined, { order: 0.7 });
  } else {
    c.wall('kanban_wall', 2.5, undefined, { order: 0.6 });
    c.wall('calendar', 7, undefined, { order: 0.7 });
    c.wall('countdown', 13.4, undefined, { order: 0.65 });
  }
  c.spot('stand', 4, 3, 'up');
  c.furn('round_table', 10, 5, undefined, { order: 0.45 });
  c.seat('stool', 'stool', 10, 4, 'down', undefined, { order: 0.65 });
  c.seat('stool', 'stool', 12, 4, 'down', undefined, { order: 0.66 });
  c.seat('stool', 'stool', 10, 7, 'up', undefined, { order: 0.67 });
  c.seat('stool', 'stool', 12, 7, 'up', undefined, { order: 0.68 });
  for (const ly of [3, 4, 5]) c.furn('binder_shelf', 14, ly, undefined, { order: 0.3 + ly * 0.01 });
  c.furn('plant_tall', 12, 10, c.pick(PLANTS), { order: 0.2 });
  c.spot('stand', 11, 9, 'up', { dy: -2 });
  c.furn('floor_lamp', 14, 8, undefined, { order: 0.34 });
  c.furn('printer', 1, 10, undefined, { order: 0.4 });
  c.furn('binder_shelf', 2, 10, undefined, { order: 0.41 });
  c.furn('filing_cabinet', 3, 10, undefined, { order: 0.42 });
  c.seat('nook', 'beanbag', 11, 10, 'up', 'yellow', { order: 0.43 });
  c.seat('nook', 'beanbag', 13, 10, 'up', 'red', { order: 0.44 });
  c.furn('trash_bin', 9, 6, undefined, { order: 0.7 });
  stands(c);
}

/** Thư viện cổ: kệ sách cao, thang trượt, đèn đọc xanh, địa cầu lớn, kính hiển vi. */
function library(c: StyleCtx): void {
  const { north } = c;
  c.tint('#6f8f7e');
  c.rug(4.5, 3.4, 7.5, 5.8, '#2f5a45', c.seed);
  const shelves = north ? [1, 3, 10, 12] : [1, 3, 12];
  for (const lx of shelves) c.furn('tall_bookshelf', lx, 2, undefined, { order: 0.25 });
  c.furn('binder_shelf', 14, 2, undefined, { order: 0.26 });
  c.furn('binder_shelf', 5, 2, undefined, { order: 0.27 });
  c.furn('library_ladder', 5, 3, undefined, { order: 0.28 });
  c.spot('shelf', 3, 3, 'up', { dx: 8, dy: -2 });
  centralTable(c, 5, 0);
  c.seat('nook', 'armchair', 1, 5, 'right', undefined, { order: 0.55 }, true);
  c.seat('nook', 'armchair', 1, 8, 'right', undefined, { order: 0.56 }, true);
  c.seat('nook', 'armchair', 14, 5, 'left', undefined, { order: 0.57 }, true);
  c.seat('nook', 'armchair', 14, 8, 'left', undefined, { order: 0.58 }, true);
  c.furn('reading_lamp', 1, 4, undefined, { order: 0.3 });
  c.furn('reading_lamp', 14, 4, undefined, { order: 0.31 });
  c.furn('big_globe', 1, 6, undefined, { order: 0.32 });
  c.furn('plant_tall', 14, 6, 'ficus', { order: 0.2 });
  c.furn('plant_tall', 1, 10, 'bonsai', { order: 0.21 });
  c.furn('plant_tall', 14, 10, 'palm', { order: 0.22 });
  c.furn('microscope', 3, 10, undefined, { order: 0.4 });
  stands(c, 'sides');
  c.spot('stand', 11, 3, 'right');
  c.spot('stand', 3, 3, 'left');
}

/** Hang hacker: nền tối, bàn nhiều màn hình, ghế gaming, PC RGB, máy bán nước tăng lực, poster. */
function hacker(c: StyleCtx): void {
  const { north } = c;
  c.tint(c.shade(c.theme.carpet, -0.5));
  c.rug(1.5, 3.25, 7, 5.5, '#14102a', c.seed);
  for (let i = 0; i < 3; i++) {
    const lx = 2 + i * 2;
    const back = c.furn('desk_back', lx, 5, 'dark', { order: 0.35 + i * 0.05, seat: `N${i}` });
    const front = c.furn('desk', lx, 6, 'dark', { order: 0.4 + i * 0.05, seat: `S${i}` });
    c.seat('desk', 'office_chair_front', lx, 4, 'down', 'black', { dx: TILE / 2, deskId: back, rank: [2, 0, 4][i] + 1, side: 'N', order: 0.55 + i * 0.03 });
    c.seat('desk', 'gaming_chair', lx, 7, 'up', GAMING[i], { dx: TILE / 2, deskId: front, rank: [2, 0, 4][i], side: 'S', order: 0.6 + i * 0.03 });
  }
  if (north) {
    c.wall('whiteboard', 4.5, undefined, { order: 0.6 });
    c.wall('poster', 10, 'code', { order: 0.5 });
    c.wall('poster', 11.3, 'bug', { order: 0.51 });
    c.wall('poster', 13, 'rocket', { order: 0.52 });
    c.spot('whiteboard', 4, 2, 'up', { dx: 8, dy: 2 });
  } else {
    c.wall('whiteboard', 2.5, undefined, { order: 0.6 });
    c.wall('poster', 12.3, 'code', { order: 0.5 });
    c.wall('poster', 13.6, 'bug', { order: 0.51 });
    c.spot('whiteboard', 2, 2, 'up', { dx: 8, dy: 2 });
  }
  c.rug(9.6, 3.7, 4.8, 4.6, '#241a45', c.seed + 2);
  c.furn('coffee_table', 10, 5, undefined, { order: 0.45 });
  c.seat('nook', 'armchair', 9, 5, 'right', undefined, { order: 0.65 }, true);
  c.seat('nook', 'armchair', 12, 5, 'left', undefined, { order: 0.66 }, true);
  c.seat('nook', 'beanbag', 10, 7, 'up', 'green', { order: 0.67 });
  c.seat('nook', 'beanbag', 11, 7, 'up', 'blue', { order: 0.68 });
  c.seat('nook', 'beanbag', 11, 3, 'down', 'red', { order: 0.69 });
  c.furn('energy_vending', 14, 4, undefined, { order: 0.3 });
  c.spot('snack', 14, 5, 'up', { dy: -3 });
  c.furn('plant_tall', 14, 2, c.pick(PLANTS), { order: 0.2 });
  c.furn('rgb_pc', 14, 7, undefined, { order: 0.34 });
  c.furn('rgb_pc', 14, 8, undefined, { order: 0.35 });
  c.rug(1.5, 8.85, 4, 2, '#1c1636', c.seed + 3);
  c.seat('nook', 'beanbag', 2, 10, 'up', 'red', { order: 0.6 });
  c.seat('nook', 'beanbag', 4, 10, 'up', 'blue', { order: 0.61 });
  c.furn('plant_small', 3, 10, 'fern', { order: 0.2 });
  c.furn('cafe_table', 12, 10, undefined, { order: 0.2 });
  c.spot('stand', 12, 9, 'down', { dy: -1 });
  c.furn('trash_bin', 9, 6, undefined, { order: 0.7 });
  stands(c);
}

/** Studio sáng tạo: mood board, ring light, camera tripod, sofa màu, bảng "viral". */
function studio(c: StyleCtx): void {
  const { north } = c;
  island(c, 'white');
  if (north) {
    c.wall('mood_board', 4.5, undefined, { order: 0.6 });
    c.wall('viral_chart', 11.1, undefined, { order: 0.55 });
    c.wall('poster', 13.4, 'rocket', { order: 0.5 });
  } else {
    c.wall('mood_board', 2.5, undefined, { order: 0.6 });
    c.wall('viral_chart', 6.8, undefined, { order: 0.55 });
    c.wall('poster', 13.4, 'rocket', { order: 0.5 });
  }
  c.spot('stand', 4, 3, 'up');
  c.rug(9, 6.4, 6, 3.6, '#e47aa8', c.seed + 2);
  const sofa = c.furn('sofa', 10, 8, 'up', { order: 0.5 });
  for (let i = 0; i < 3; i++) c.seat('nook', 'sofa', 10 + i, 8, 'up', 'up', { noFurniture: true, furnitureId: sofa });
  c.furn('coffee_table', 10, 7, undefined, { order: 0.45 });
  c.seat('nook', 'armchair', 9, 7, 'right', undefined, { order: 0.55 }, true);
  c.seat('nook', 'armchair', 12, 7, 'left', undefined, { order: 0.56 }, true);
  c.furn('ring_light', 14, 3, undefined, { order: 0.3 });
  c.furn('camera_tripod', 14, 5, undefined, { order: 0.31 });
  c.furn('ring_light', 1, 3, undefined, { order: 0.32 });
  c.furn('floor_lamp', 14, 9, undefined, { order: 0.34 });
  c.furn('plant_tall', 1, 10, c.pick(PLANTS), { order: 0.2 });
  c.furn('binder_shelf', 2, 10, undefined, { order: 0.41 });
  c.furn('printer', 3, 10, undefined, { order: 0.42 });
  c.seat('nook', 'beanbag', 11, 10, 'up', 'yellow', { order: 0.43 });
  c.seat('nook', 'beanbag', 13, 10, 'up', 'green', { order: 0.44 });
  c.furn('trash_bin', 4, 10, undefined, { order: 0.7 });
  stands(c);
}

/** Phòng thí nghiệm QA: bàn thử máy, kính lúp, cờ pass/fail, bảng bug đỏ có con bọ. */
function lab(c: StyleCtx): void {
  const { north } = c;
  c.tint('#9fc9d8');
  island(c, 'white');
  if (north) {
    c.wall('bug_board', 4.5, undefined, { order: 0.6 });
    c.wall('passfail', 11, undefined, { order: 0.55 });
    c.wall('clock', 13.5, undefined, { order: 0.7 });
  } else {
    c.wall('bug_board', 2.5, undefined, { order: 0.6 });
    c.wall('passfail', 6.8, undefined, { order: 0.55 });
    c.wall('clock', 13.4, undefined, { order: 0.7 });
  }
  c.spot('stand', 4, 3, 'up');
  for (const ly of [3, 4, 5, 6]) c.furn('filing_cabinet', 14, ly, undefined, { order: 0.3 + ly * 0.01 });
  c.furn('floor_lamp', 14, 8, undefined, { order: 0.34 });
  c.furn('plant_tall', 14, 2, c.pick(PLANTS), { order: 0.2 });
  for (const [ly, o] of [[4, 0.45], [7, 0.46]] as const) {
    c.furn('test_bench', 10, ly, undefined, { order: o });
    c.seat('stool', 'stool', 9, ly, 'right', undefined, { order: o + 0.2 });
    c.seat('stool', 'stool', 12, ly, 'left', undefined, { order: o + 0.21 });
  }
  c.furn('printer', 1, 10, undefined, { order: 0.4 });
  c.furn('filing_cabinet', 2, 10, undefined, { order: 0.41 });
  c.furn('filing_cabinet', 3, 10, undefined, { order: 0.42 });
  c.furn('trash_bin', 4, 10, undefined, { order: 0.43 });
  c.seat('nook', 'beanbag', 11, 10, 'up', 'red', { order: 0.44 });
  c.seat('nook', 'beanbag', 13, 10, 'up', 'green', { order: 0.45 });
  c.spot('stand', 11, 9, 'up', { dy: -2 });
  c.furn('microscope', 9, 6, undefined, { order: 0.7 });
  stands(c);
}


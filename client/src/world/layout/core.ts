// Núcleo do prédio (colunas 0 e 1): recepção com elevadores, banheiros, copa e lounge.
import type { WallStyle } from '../../art/api';
import { COL_W, DOOR_X, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants';

/** Deslocamento que centra o layout pensado em 16 colunas dentro de COL_W (as sobras são lapidadas por fillSides). */
const OX = (COL_W - 16) / 2;
const W = COL_W;
const pickFrom = (seed: number) => { let s = seed >>> 0; return <T,>(arr: readonly T[]): T => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return arr[s % arr.length]; }; };
import { AreaBuilder, SEATED_SORT_BIAS } from './builder';
import { fillSides } from './side-fill';
import type { AreaLayout, TileRect } from './types';

export const RECEPTION_ID = 'core:recepcao';
export const RESTROOM_ID = 'core:banheiros';
export const CAFE_ID = 'core:copa';
export const LOUNGE_ID = 'core:lounge';
/** Jardim interno: ocupa o lugar do banheiro quando office.json "core.restroom" = false. */
/** Id da sala fixa do resort no snapshot (office.json). */
export const RESORT_ROOM = 'role:resort';
/** Id da sala fixa do layoff no snapshot. */
export const LAYOFF_ROOM = 'role:layoff';
export const GARDEN_ID = 'core:vuon';
/** Resort de praia ao ar livre (khu riêng phía nam, bên kia đường). */
export const RESORT_AREA_ID = 'core:resort';

/** Opções do núcleo vindas do office.json (meta.office.core); padrão = prédio original. */
export interface CoreOptions {
  restroom: boolean;
  loungeAsResort: boolean;
  /** Só a copa no núcleo (1 coluna): sem recepção/banheiro/jardim/lounge; elevadores na copa; a célula sul da coluna 0 vira sala de projeto. */
  minimal: boolean;
  /** Thành phố nhỏ quanh khu văn phòng (só cenário: a grade de caminhada dos agentes não muda). */
  city: boolean;
}
export const DEFAULT_CORE: CoreOptions = { restroom: true, loungeAsResort: false, minimal: false, city: false };
let coreOpts: CoreOptions = DEFAULT_CORE;
export const coreOptions = (): CoreOptions => coreOpts;
/** `?cidade=1` na URL liga a cidade sem mexer no office.json (demonstração / capturas). */
function cityParam(): boolean {
  try {
    return typeof location !== 'undefined' && /[?&]cidade=1(&|$)/.test(location.search);
  } catch {
    return false;
  }
}
/** Troca as opções; devolve true se mudaram. */
export function setCoreOptions(o: Partial<CoreOptions> | null | undefined): boolean {
  const next: CoreOptions = { restroom: o?.restroom !== false, loungeAsResort: o?.loungeAsResort === true, minimal: o?.minimal === true, city: o?.city === true || cityParam() };
  if (next.restroom === coreOpts.restroom && next.loungeAsResort === coreOpts.loungeAsResort && next.minimal === coreOpts.minimal && next.city === coreOpts.city) return false;
  coreOpts = next;
  return true;
}

/** Paredes do núcleo: tons claros e neutros (frios), com acabamentos diferentes por ambiente. */
export const CORE_WALLS = {
  reception: { base: '#e9e5dc', trim: '#a88e6c', pattern: 'wood_panel' } satisfies WallStyle,
  restroom: { base: '#dce8ee', trim: '#8fb0c0', pattern: 'tiles' } satisfies WallStyle,
  cafe: { base: '#eef0ee', trim: '#9aa6ad', pattern: 'plain' } satisfies WallStyle,
  cafeSplash: { base: '#d9dcdf', trim: '#8d969e', pattern: 'marble' } satisfies WallStyle,
  lounge: { base: '#e6e2ea', trim: '#8f8aa3', pattern: 'plain' } satisfies WallStyle,
  glass: { base: '#cfe6f0', trim: '#9fb9c6', pattern: 'glass' } satisfies WallStyle,
  /** Nhà kho layoff: tường gạch cũ, ngoài trời. */
  warehouse: { base: '#93705f', trim: '#4f3d34', pattern: 'brick', exterior: true } satisfies WallStyle,
  /** Cabana de bambu do resort de praia (parede baixa de madeira clara, sem cara de escritório). */
  beach: { base: '#d9bb82', trim: '#8a6a3a', pattern: 'wood_panel' } satisfies WallStyle,
};

/** Centros (em tiles locais) dos dois elevadores na face norte da recepção. */
export const ELEVATOR_CX = [3, 6.5] as const;
/** Núcleo mínimo: elevadores na face norte da copa (a leste da bancada). */
export const MINIMAL_ELEVATOR_CX = [11.5, 14] as const;

export function layoutReception(): AreaLayout {
  const b = new AreaBuilder(RECEPTION_ID, 'reception', { x: 0, y: NORTH_Y, w: COL_W, h: ROOM_H });
  b.ox = OX;
  const wall = CORE_WALLS.reception;
  b.floor('marble', 0, 0, W, 12, 101);
  b.rug(1.5, 2.2, 6.5, 2.6, '#3d5a80', 102);
  b.rug(8.6, 6.4, 5.2, 3.2, '#b65f3a', 103);
  b.face(0.5, W - 1, wall);
  b.cap(0, 0, 0.5, 12, wall);
  b.cap(W - 0.5, 0, 0.5, 12, wall);

  // elevadores (é por onde todos chegam e vão embora)
  ELEVATOR_CX.forEach((cx, i) => {
    b.wall('elevator', cx, undefined, { order: 0.2 + i * 0.1 });
    const lx = Math.floor(cx - 0.5);
    b.spot('elevator', lx, 2, 'up', { x: b.px(cx), y: b.py(2) + 2, group: `elevator:${i}` });
  });
  b.wall('sign', 11, undefined, { order: 0.9 });
  b.wall('clock', 8.15, undefined, { order: 0.7 });
  b.wall('painting', 14.25, undefined, { order: 0.6 });

  b.furn('plant_tall', 1, 2, 'monstera', { order: 0.2 });
  b.furn('plant_tall', 14, 4, 'ficus', { order: 0.21 });
  b.furn('reception_desk', 9, 5, undefined, { order: 0.4 });
  b.furn('plant_small', 12, 5, 'flower', { order: 0.45 });
  b.furn('filing_cabinet', 8, 5, undefined, { order: 0.42 });
  // cantinho de espera com poltronas
  b.seat('armchair', 'armchair', 9, 8, 'right', 'right', { order: 0.6 });
  b.furn('coffee_table', 10, 8, undefined, { order: 0.58 });
  b.seat('armchair', 'armchair', 12, 8, 'left', 'left', { order: 0.61 });
  b.furn('plant_tall', 14, 9, 'palm', { order: 0.22 });

  // banco de espera (olhando para baixo)
  const bench = b.furn('bench', 2, 7, undefined, { order: 0.5 });
  for (let i = 0; i < 2; i++) b.seat('bench', 'bench', 2 + i, 7, 'down', undefined, { noFurniture: true, furnitureId: bench });
  b.furn('plant_small', 4, 7, 'fern', { order: 0.52 });
  b.furn('water_cooler', 1, 7, undefined, { order: 0.53 });
  b.spot('water', 1, 8, 'up', { dy: -3 });

  // aberta para o corredor: divisórias de vidro nas pontas
  for (const lx of [1, 2, 3, 12, 13, 14]) b.furn('glass_partition', lx, 11, 'h', { order: 0.15 });
  b.walk(1, 2, W - 2, 10);
  fillSides(b, 'lounge', { north: true, pick: pickFrom(101), glass: true });
  b.spot('talk', 6, 9, 'right', { group: 'talk:recepcao', dx: -1 });
  b.spot('talk', 7, 9, 'left', { group: 'talk:recepcao', dx: 1 });

  const a = b.build();
  a.shade = undefined;
  return a;
}

export function layoutRestroom(): AreaLayout {
  const b = new AreaBuilder(RESTROOM_ID, 'restroom', { x: 0, y: SOUTH_Y, w: COL_W, h: ROOM_H });
  b.ox = OX;
  const wall = CORE_WALLS.restroom;
  b.floor('tile_white', 0, 0, W, 12, 201);
  // tapetinho só na frente das pias (nada de tapete grande no meio do banheiro)
  b.rug(2, 3.15, 3, 0.85, '#6fa3b8', 202);
  b.face(0.5, W - 1, wall, [{ lx: DOOR_X, w: 2 }]);
  b.wall('door_frame', 8, undefined, { order: 0.05 });
  b.south(0.5, W - 1, 11, { ...wall, exterior: true });
  b.cap(0, 0, 0.5, 12, wall);
  b.cap(W - 0.5, 0, 0.5, 12, wall);
  b.walk(1, 2, W - 2, 9);
  b.walk(DOOR_X, 0, 2, 2);
  b.area.door = { x: DOOR_X, y: SOUTH_Y, w: 2, h: 2 };

  // pias com espelho
  for (let i = 0; i < 3; i++) {
    b.wall('mirror', 2.5 + i, undefined, { order: 0.3 });
    b.furn('sink', 2 + i, 2, undefined, { order: 0.35 });
    b.spot('sink', 2 + i, 3, 'up', { dy: -3 });
  }
  b.furn('trash_bin', 5, 2, undefined, { order: 0.4 });
  b.furn('plant_small', 1, 2, 'fern', { order: 0.2 });
  b.wall('clock', 6, undefined, { order: 0.5 });

  // cabines encostadas na parede norte (entram pela porta ao sul e somem)
  for (let i = 0; i < 3; i++) {
    const lx = 9 + i * 2;
    const stall = b.furn('toilet_stall', lx, 2, undefined, { order: 0.3 + i * 0.05 });
    b.spot('stall', lx, 4, 'up', { furnitureId: stall, x: b.px(lx + 1), y: b.py(4) - 3, sortY: b.py(4) - 0.5 });
  }
  b.wall('poster', 1.5, 'cat', { order: 0.5 });
  b.furn('plant_small', 14, 6, 'succulent', { order: 0.2 });
  b.furn('plant_tall', 1, 10, 'ficus', { order: 0.21 });
  b.furn('plant_tall', 14, 10, 'monstera', { order: 0.22 });
  const bench = b.furn('bench', 3, 9, undefined, { order: 0.5 });
  for (let i = 0; i < 2; i++) b.seat('bench', 'bench', 3 + i, 9, 'down', undefined, { noFurniture: true, furnitureId: bench });
  b.furn('trash_bin', 9, 10, undefined, { order: 0.6 });
  b.rug(2.5, 9.9, 3, 0.9, '#9cc3cf', 203);
  b.furn('plant_small', 1, 6, 'flower', { order: 0.24 });
  b.furn('plant_small', 12, 10, 'fern', { order: 0.25 });
  restroomSides(b);
  return b.build();
}

/** Hai dải bên của phòng vệ sinh: thêm bồn rửa (trái), cabin (phải), ghế băng và cây xanh. */
function restroomSides(b: AreaBuilder): void {
  const saved = b.ox;
  b.ox = 0;
  const lastX = W - 1; // ô cuối cùng của sàn (cột W-1 là tường cap)
  for (const lx of [2, 3, 4]) {
    b.wall('mirror', lx + 0.5, undefined, { order: 0.3 });
    b.furn('sink', lx, 2, undefined, { order: 0.35 });
    b.spot('sink', lx, 3, 'up', { dy: -3 });
  }
  b.furn('plant_small', 1, 2, 'fern', { order: 0.2 });
  b.wall('poster', 1.5, 'cat', { order: 0.5 });
  for (const lx of [W - 5, W - 3]) {
    const stall = b.furn('toilet_stall', lx, 2, undefined, { order: 0.4 + lx * 0.001 });
    b.spot('stall', lx, 4, 'up', { furnitureId: stall, x: b.px(lx + 1), y: b.py(4) - 3, sortY: b.py(4) - 0.5 });
  }
  for (const [lx, bx] of [[1, 2], [lastX - 1, W - 4]] as const) {
    b.furn('plant_tall', lx, 10, lx === 1 ? 'ficus' : 'monstera', { order: 0.21 });
    const bench = b.furn('bench', bx, 6, undefined, { order: 0.5 });
    for (let i = 0; i < 2; i++) b.seat('bench', 'bench', bx + i, 6, 'down', undefined, { noFurniture: true, furnitureId: bench });
  }
  for (const lx of [1, 4, W - 5, W - 2]) b.furn('plant_small', lx, 8, lx % 2 ? 'flower' : 'succulent', { order: 0.24 });
  b.furn('trash_bin', 4, 10, undefined, { order: 0.6 });
  b.furn('trash_bin', W - 5, 10, undefined, { order: 0.6 });
  b.ox = saved;
}

/** Sem banheiro: o mesmo espaço vira um jardim interno (grama, canteiros, banco e árvores), aberto para o corredor. */
export function layoutGarden(): AreaLayout {
  const b = new AreaBuilder(GARDEN_ID, 'garden', { x: 0, y: SOUTH_Y, w: COL_W, h: ROOM_H });
  b.ox = OX;
  const wall = CORE_WALLS.lounge;
  b.floor('grass', 0, 0, W, 12, 501);
  b.face(0.5, W - 1, wall, [{ lx: DOOR_X, w: 2 }]);
  b.wall('door_frame', 8, undefined, { order: 0.05 });
  b.wall('window', 3.5, undefined, { order: 0.4 });
  b.wall('window', 12.5, undefined, { order: 0.45 });
  b.south(0.5, W - 1, 11, { ...wall, exterior: true });
  b.cap(0, 0, 0.5, 12, wall);
  b.cap(W - 0.5, 0, 0.5, 12, wall);
  b.walk(1, 2, W - 2, 9);
  b.walk(DOOR_X, 0, 2, 2);
  b.area.door = { x: DOOR_X, y: SOUTH_Y, w: 2, h: 2 };
  // caminho de pedra do corredor até o banco
  b.rug(6.5, 0.5, 3, 7, '#b9b2a4', 502);
  const plants = ['palm', 'ficus', 'monstera', 'bonsai'] as const;
  [1, 5, 10, 14].forEach((lx, i) => b.furn('plant_tall', lx, 2, plants[i % plants.length], { order: 0.2 + i * 0.01 }));
  [2, 5, 10, 13].forEach((lx, i) => b.furn('plant_small', lx, 4, (['flower', 'fern', 'succulent', 'flower'] as const)[i], { order: 0.3 + i * 0.01 }));
  b.furn('plant_tall', 1, 6, 'ficus', { order: 0.4 });
  b.furn('plant_tall', 14, 6, 'palm', { order: 0.41 });
  const bench = b.furn('bench', 7, 8, undefined, { order: 0.5 });
  for (let i = 0; i < 2; i++) b.seat('bench', 'bench', 7 + i, 8, 'down', undefined, { noFurniture: true, furnitureId: bench });
  b.furn('plant_small', 5, 9, 'fern', { order: 0.52 });
  b.furn('plant_small', 10, 9, 'flower', { order: 0.53 });
  b.furn('plant_tall', 1, 10, 'monstera', { order: 0.54 });
  b.furn('plant_tall', 14, 10, 'bonsai', { order: 0.55 });
  fillSides(b, 'garden', { north: false, pick: pickFrom(501) });
  return b.build();
}

export function layoutCafe(minimal = false): AreaLayout {
  const b = new AreaBuilder(CAFE_ID, 'cafe', { x: minimal ? 0 : COL_W, y: NORTH_Y, w: COL_W, h: ROOM_H });
  b.ox = OX;
  const wall = CORE_WALLS.cafe;
  b.floor('tile_check', 0, 0, W, 12, 301);
  // frontão de mármore atrás da bancada + parede clara com janelas
  b.face(0.5, 9 + OX, CORE_WALLS.cafeSplash);
  b.face(9.5 + OX, 6 + OX, wall);
  b.cap(0, 0, 0.5, 12, wall);
  b.cap(W - 0.5, 0, 0.5, 12, wall);

  // bancada encostada na parede norte
  b.furn('fridge', 1, 2, undefined, { order: 0.2 });
  b.spot('fridge', 1, 3, 'up', { dy: -3 });
  b.furn('counter', 2, 2, 'drawers', { order: 0.22 });
  b.furn('counter_sink', 3, 2, undefined, { order: 0.24 });
  b.spot('sink', 3, 3, 'up', { dy: -3 });
  b.furn('counter', 4, 2, 'plain', { order: 0.26 });
  for (const lx of [5, 6]) {
    const m = b.furn('coffee_machine', lx, 2, undefined, { order: 0.28 });
    b.spot('coffee', lx, 3, 'up', { dy: -3, furnitureId: m });
  }
  b.furn('microwave', 7, 2, undefined, { order: 0.3 });
  b.furn('counter', 8, 2, 'drawers', { order: 0.32 });
  b.wall('shelf_wall', 3, undefined, { order: 0.4 });
  // cardápio do café acima das cafeteiras
  b.wall('poster', 5.5, 'coffee', { order: 0.45 });
  b.wall('clock', 7.5, undefined, { order: 0.6 });

  const vend = b.furn('vending_machine', 9, 2, undefined, { order: 0.34 });
  b.spot('snack', 9, 3, 'up', { dy: -3, furnitureId: vend });
  b.furn('water_cooler', 10, 2, undefined, { order: 0.36 });
  b.spot('water', 10, 3, 'up', { dy: -3 });
  if (minimal) {
    // núcleo mínimo: os dois elevadores ocupam a parede norte, no lugar das janelas
    MINIMAL_ELEVATOR_CX.forEach((cx, i) => {
      b.wall('elevator', cx, undefined, { order: 0.2 + i * 0.1 });
      b.spot('elevator', Math.floor(cx - 0.5), 2, 'up', { x: b.px(cx), y: b.py(2) + 2, group: `elevator:${i}` });
    });
  } else {
    // janelas (nada alto na frente delas)
    b.wall('window', 12, undefined, { order: 0.4 });
    b.wall('window', 14.25, undefined, { order: 0.45 });
    b.spot('window', 11, 2, 'up', { dx: 8, dy: 1 });
    b.spot('window', 13, 2, 'up', { dx: 12, dy: 1 });
  }

  // mesa comunitária comprida no centro, sobre um tapete, com cadeiras dos dois lados
  b.rug(2.6, 4.15, 8.8, 3.7, '#b98a5e', 302);
  b.furn('meeting_table', 4, 5, undefined, { order: 0.5 });
  b.furn('meeting_table', 7, 5, undefined, { order: 0.51 });
  for (let i = 0; i < 6; i++) {
    const lx = 4 + i;
    b.seat('cafe_seat', 'cafe_chair', lx, 4, 'down', 'down', { order: 0.55 + i * 0.01 });
    b.seat('cafe_seat', 'cafe_chair', lx, 7, 'up', 'up', { order: 0.62 + i * 0.01 });
  }
  b.furn('plant_small', 3, 5, 'flower', { order: 0.52 });

  // mesinhas bistrô junto às janelas
  for (const [lx, ly, i] of [
    [12, 5, 0],
    [12, 8, 1],
  ] as const) {
    b.furn('cafe_table', lx, ly, undefined, { order: 0.7 + i * 0.03 });
    b.seat('cafe_seat', 'cafe_chair', lx - 1, ly, 'right', 'right', { order: 0.72 + i * 0.03 });
    b.seat('cafe_seat', 'cafe_chair', lx + 1, ly, 'left', 'left', { order: 0.73 + i * 0.03 });
  }
  b.furn('plant_tall', 1, 10, 'monstera', { order: 0.2 });
  b.furn('plant_tall', 14, 10, 'ficus', { order: 0.21 });
  b.furn('trash_bin', 1, 6, undefined, { order: 0.6 });

  // aberta para o corredor com vidro
  for (const lx of [1, 2, 3, 4, 5, 10, 11, 12, 13, 14]) b.furn('glass_partition', lx, 11, 'h', { order: 0.15 });
  b.walk(1, 2, W - 2, 10);
  fillSides(b, 'cafe', { north: true, pick: pickFrom(301), glass: true });
  b.spot('talk', 7, 9, 'right', { group: 'talk:copa', dx: -1 });
  b.spot('talk', 8, 9, 'left', { group: 'talk:copa', dx: 1 });
  b.area.shade = undefined;
  return b.build();
}

export function layoutLounge(): AreaLayout {
  const b = new AreaBuilder(LOUNGE_ID, 'lounge', { x: COL_W, y: SOUTH_Y, w: COL_W, h: ROOM_H });
  b.ox = OX;
  const wall = CORE_WALLS.lounge;
  b.floor('wood', 0, 0, W, 12, 401);
  b.rug(1.5, 3.2, 7, 5.2, '#4f8a5b', 402);
  b.rug(9.2, 4.6, 5.6, 4.4, '#d7c8a8', 403);
  // parede com TV a oeste; vidro a leste; passagem larga no meio
  b.face(0.5, 6.5 + OX, wall);
  b.face(10 + OX, 5.5 + OX, CORE_WALLS.glass);
  b.south(0.5, W - 1, 11, { ...wall, exterior: true });
  b.cap(0, 0, 0.5, 12, wall);
  b.cap(W - 0.5, 0, 0.5, 12, wall);
  b.walk(1, 2, W - 2, 9);
  b.walk(DOOR_X, 0, 3, 2);
  b.area.door = { x: COL_W + DOOR_X, y: SOUTH_Y, w: 3, h: 2 };

  b.wall('tv', 4.5, undefined, { order: 0.4 });
  b.wall('painting', 1.75, undefined, { order: 0.5 });

  // sofá de costas para a câmera, de frente para a TV
  const sofa = b.furn('sofa', 3, 6, 'up', { order: 0.5 });
  for (let i = 0; i < 3; i++) b.seat('sofa', 'sofa', 3 + i, 6, 'up', 'up', { noFurniture: true, furnitureId: sofa });
  b.furn('coffee_table', 3, 4, undefined, { dx: TILE / 2, order: 0.45 });
  b.block(5, 4, 1, 1);
  b.seat('armchair', 'armchair', 2, 4, 'right', 'right', { order: 0.55 });
  b.seat('armchair', 'armchair', 6, 4, 'left', 'left', { order: 0.56 });

  // ping-pong (jogadores nas pontas oeste/leste)
  b.furn('pingpong_table', 10, 6, undefined, { order: 0.4 });
  const ppY = b.py(7) + 5;
  const ppSort = b.py(8) + SEATED_SORT_BIAS;
  b.spot('pingpong', 9, 7, 'right', { x: b.px(10) - 8, y: ppY, group: 'pingpong', sortY: ppSort });
  b.spot('pingpong', 13, 7, 'left', { x: b.px(13) + 8, y: ppY, group: 'pingpong', sortY: ppSort });

  // fliperamas e estantes
  for (const lx of [13, 14]) {
    b.furn('arcade', lx, 2, undefined, { order: 0.3 });
    b.spot('arcade', lx, 3, 'up', { dy: -3 });
  }
  b.furn('bookshelf', 10, 2, undefined, { order: 0.3 });
  b.spot('shelf', 10, 3, 'up', { dx: 8, dy: -2 });
  b.furn('binder_shelf', 12, 2, undefined, { order: 0.31 });
  // planta baixa sob o quadro (uma alta cobriria a pintura)
  b.furn('plant_small', 1, 2, 'fern', { order: 0.2 });
  b.furn('plant_tall', 6, 2, 'palm', { order: 0.21 });
  b.furn('printer', 1, 10, undefined, { order: 0.3 });
  b.furn('floor_lamp', 1, 7, undefined, { order: 0.32 });
  b.furn('plant_tall', 14, 10, 'monstera', { order: 0.22 });

  fillSides(b, 'lounge', { north: true, pick: pickFrom(401) });

  // puffs
  (['red', 'blue', 'yellow'] as const).forEach((c, i) => {
    b.seat('beanbag', 'beanbag', 6 + i * 2, 9, 'down', c, { order: 0.6 + i * 0.02 });
  });
  b.spot('talk', 11, 9, 'right', { group: 'talk:lounge', dx: -1 });
  b.spot('talk', 12, 9, 'left', { group: 'talk:lounge', dx: 1 });
  // torcida do ping-pong: atrás da mesa, de frente para a câmera
  b.spot('watch', 10, 5, 'down', { group: 'watch:pingpong', dx: 2 });
  b.spot('watch', 12, 5, 'down', { group: 'watch:pingpong', dx: -2 });
  return b.build();
}

/**
 * Lounge servindo de Resort de praia (office.json core.loungeAsResort): areia com conchas, faixa de mar ao sul
 * (sem parede sul), cabana de bambu ao norte, espreguiçadeiras/toalhas como assento e bar tiki.
 * Os assentos reutilizam os SpotKind do lounge ('sofa' = espreguiçadeira, 'beanbag' = toalha), então a
 * simulação (RELAX, celular, soneca) funciona sem mudanças.
 */
export function layoutResort(rect: TileRect = { x: COL_W, y: SOUTH_Y, w: COL_W, h: ROOM_H }, doorLx = 7): AreaLayout {
  const b = new AreaBuilder(RESORT_AREA_ID, 'lounge', rect);
  const W = rect.w;
  const wall = CORE_WALLS.beach;
  b.floor('sand', 0, 0, W, 8, 401);
  b.floor('sand', 0, 8, W, 1, 700);
  b.floor('sea', 0, 9, W, 1, 600);
  b.floor('sea', 0, 10, W, 1, 601);
  b.floor('sea', 0, 11, W, 1, 602);
  // cabana de bambu só em volta da entrada; no resto a praia fica aberta
  const wide = W > COL_W;
  if (wide) {
    b.face(Math.max(0.5, doorLx - 6.5), Math.min(6.5, doorLx - 0.5), wall);
    b.face(doorLx + 3, Math.min(5.5, W - doorLx - 3.5), wall);
  } else {
    b.face(0.5, 6.5, wall);
    b.face(10, 5.5, wall);
    b.cap(0, 0, 0.5, 12, wall);
    b.cap(15.5, 0, 0.5, 12, wall);
  }
  b.walk(1, 2, W - 2, 7);
  b.walk(doorLx, 0, 3, 2);
  b.area.door = { x: rect.x + doorLx, y: rect.y, w: 3, h: 2 };
  b.area.outdoor = true;
  b.area.sea = { x: b.px(0), y: b.py(9), w: W * TILE, h: 3 * TILE };

  /** A faixa da entrada (3 ô + folga) fica livre no fundo da praia. */
  const nearDoor = (lx: number, w = 1) => lx + w > doorLx - 1 && lx < doorLx + 4;
  const colors = ['blue', 'red', 'yellow', 'teal', 'yellow', 'teal', 'blue', 'red'] as const;
  const umb = ['red', 'blue', 'yellow', 'green'] as const;
  const towel = ['red', 'blue', 'yellow', 'green'] as const;
  let n = 0;
  // módulos de 12 ô repetidos ao longo de toda a praia: fundo (coqueiro/pranchas/tochas/bar), 2 guarda-sóis
  // com espreguiçadeiras, toalhas, vôlei de praia e brinquedos; as linhas 3, 5–6 e 8 ficam livres para andar
  const MOD = 12;
  for (let m = 0, x0 = 2; x0 + MOD <= W - 1; m++, x0 += MOD) {
    const back = (lx: number, kind: 'palm_tree' | 'surfboard_rack' | 'tiki_torch', k: number) => {
      if (!nearDoor(lx)) b.furn(kind, lx, 2, undefined, { order: 0.2 + (m * 8 + k) * 0.001 });
    };
    back(x0, 'palm_tree', 0);
    back(x0 + 2, 'surfboard_rack', 1);
    back(x0 + 4, 'tiki_torch', 2);
    if (m % 2 === 0 && !nearDoor(x0 + 6, 3)) {
      const bar = b.furn('tiki_bar', x0 + 6, 2, undefined, { order: 0.4 + m * 0.001 });
      b.spot('coffee', x0 + 7, 3, 'up', { dy: -3, furnitureId: bar });
    } else back(x0 + 6, 'surfboard_rack', 3);
    back(x0 + 10, m % 2 ? 'palm_tree' : 'tiki_torch', 4);
    for (const [ux, ly] of [[x0 + 2, 4], [x0 + 8, 7]] as const) {
      b.furn('beach_umbrella', ux, ly, umb[n % 4], { order: 0.5 + n * 0.0005 });
      for (const lx of [ux - 1, ux + 1]) {
        b.seat('sofa', 'sun_lounger', lx, ly, 'down', colors[n % colors.length], { order: 0.55 + n * 0.0005 });
        n++;
      }
    }
    for (const [lx, ly] of [[x0 + 5, 4], [x0 + 7, 4], [x0 + 10, 4], [x0 + 1, 7], [x0 + 4, 7], [x0 + 11, 7]] as const) {
      b.seat('beanbag', 'beach_towel', lx, ly, 'down', towel[n % 4], { order: 0.7 + n * 0.0005 });
      n++;
    }
    if (m % 2 === 0) b.furn('volleyball_net', x0 + 5, 5, undefined, { order: 0.6 + m * 0.001 });
    b.furn('beach_props', x0 + 11, 8, (['ball', 'ring', 'bucket'] as const)[m % 3], { order: 0.62 + m * 0.001 });
    b.spot('talk', x0 + 5, 8, 'right', { group: `talk:resort:${m}`, dx: -1 });
    b.spot('talk', x0 + 6, 8, 'left', { group: `talk:resort:${m}`, dx: 1 });
  }
  return b.build();
}

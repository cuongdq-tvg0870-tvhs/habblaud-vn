// Despacho dos móveis por kind (puro). Cada combinação (kind, variant, state, variação) é gerada uma
// vez e guardada em cache por quem chama (ver art/index.ts).
import { FURNITURE, type FurnitureKind } from '../api';
import { trim, type BufFurniture } from '../core/sprite';
import * as B from './boss';
import * as BE from './beach';
import * as C from './common';
import * as O from './office';
import * as T from './themed';
import * as W from './wall';

/** Quantas variações de detalhes (seed) cada kind tem; os demais ignoram a seed. */
export const SEED_VARIATIONS: Partial<Record<FurnitureKind, number>> = {
  desk: 6,
  desk_back: 4,
  bookshelf: 4,
  binder_shelf: 4,
  meeting_table: 2,
  shelf_wall: 3,
  painting: 2,
  coffee_table: 2,
  plant_small: 3,
  plant_tall: 3,
  palm_tree: 3,
  tiki_bar: 2,
  surfboard_rack: 3,
  tall_bookshelf: 3,
};

/** Normaliza variante/estado para valores válidos do catálogo. */
export function normalizeFurniture(kind: FurnitureKind, variant?: string, state?: number, seed?: number): { variant: string | undefined; state: number; vseed: number } {
  const def = FURNITURE[kind];
  const v = def.variants ? (variant && def.variants.includes(variant) ? variant : def.variants[0]) : undefined;
  const states = def.states ?? 1;
  const st = Math.max(0, Math.min(states - 1, Math.floor(state ?? 0)));
  const n = SEED_VARIATIONS[kind] ?? 1;
  const vseed = n > 1 ? (((Math.floor(seed ?? 0) % n) + n) % n) : 0;
  return { variant: v, state: st, vseed };
}

function build(kind: FurnitureKind, variant: string | undefined, state: number, seed: number): BufFurniture {
  switch (kind) {
    case 'desk':
      return O.desk(variant, seed);
    case 'desk_back':
      return O.deskBack(variant, seed);
    case 'office_chair':
      return O.officeChair(variant);
    case 'office_chair_front':
      return O.officeChairFront(variant);
    case 'bookshelf':
      return O.bookshelf(seed);
    case 'filing_cabinet':
      return O.filingCabinet();
    case 'printer':
      return O.printer();
    case 'trash_bin':
      return O.trashBin();
    case 'plant_small':
      return O.plantSmall(variant, seed);
    case 'plant_tall':
      return O.plantTall(variant, seed);
    case 'glass_partition':
      return O.glassPartition(variant);
    case 'binder_shelf':
      return O.binderShelf(seed);
    case 'meeting_table':
      return O.meetingTable(seed);
    case 'stool':
      return O.stool();
    case 'floor_lamp':
      return O.floorLamp();
    case 'water_cooler':
      return O.waterCooler();
    case 'whiteboard':
      return W.whiteboard();
    case 'window':
      return W.windowItem();
    case 'clock':
      return W.clock();
    case 'poster':
      return W.poster(variant);
    case 'painting':
      return W.painting(seed);
    case 'tv':
      return W.tv();
    case 'light_switch':
      return W.lightSwitch(variant);
    case 'elevator':
      return W.elevator(state);
    case 'door_frame':
      return W.doorFrame();
    case 'sign':
      return W.sign();
    case 'mirror':
      return W.mirror();
    case 'shelf_wall':
      return W.shelfWall(seed);
    case 'counter':
      return C.counter(variant);
    case 'counter_sink':
      return C.counterSink();
    case 'coffee_machine':
      return C.coffeeMachine(state);
    case 'microwave':
      return C.microwave();
    case 'fridge':
      return C.fridge();
    case 'vending_machine':
      return C.vendingMachine();
    case 'cafe_table':
      return C.cafeTable();
    case 'cafe_chair':
      return C.cafeChair(variant);
    case 'sofa':
      return C.sofa(variant);
    case 'armchair':
      return C.armchair(variant);
    case 'coffee_table':
      return C.coffeeTable(seed);
    case 'pingpong_table':
      return C.pingpongTable();
    case 'beanbag':
      return C.beanbag(variant);
    case 'arcade':
      return C.arcade();
    case 'toilet_stall':
      return C.toiletStall(state);
    case 'sink':
      return C.sink();
    case 'reception_desk':
      return C.receptionDesk(seed);
    case 'bench':
      return C.bench();
    case 'boss_desk':
      return B.bossDesk();
    case 'boss_chair':
      return B.bossChair();
    case 'safe':
      return B.safe();
    case 'trophy_cabinet':
      return B.trophyCabinet();
    case 'bar_cart':
      return B.barCart();
    case 'globe':
      return B.globe();
    case 'cardboard_box':
      return B.cardboardBox();
    case 'cardboard_stack':
      return B.cardboardStack();
    case 'sun_lounger':
      return BE.sunLounger(variant);
    case 'beach_towel':
      return BE.beachTowel(variant);
    case 'beach_umbrella':
      return BE.beachUmbrella(variant);
    case 'palm_tree':
      return BE.palmTree(seed);
    case 'tiki_bar':
      return BE.tikiBar(seed);
    case 'surfboard_rack':
      return BE.surfboardRack(seed);
    case 'volleyball_net':
      return BE.volleyballNet();
    case 'beach_props':
      return BE.beachProps(variant);
    case 'tiki_torch':
      return BE.tikiTorch();
    case 'ops_screens':
      return T.opsScreens();
    case 'world_map':
      return T.worldMap();
    case 'kanban_wall':
      return T.kanbanWall();
    case 'countdown':
      return T.countdown();
    case 'calendar':
      return T.calendar();
    case 'viral_chart':
      return T.viralChart();
    case 'mood_board':
      return T.moodBoard();
    case 'bug_board':
      return T.bugBoard();
    case 'passfail':
      return T.passFail();
    case 'console_desk':
      return T.consoleDesk();
    case 'round_table':
      return T.roundTable();
    case 'gaming_chair':
      return T.gamingChair(variant);
    case 'energy_vending':
      return T.energyVending();
    case 'rgb_pc':
      return T.rgbPc();
    case 'tall_bookshelf':
      return T.tallBookshelf(seed);
    case 'library_ladder':
      return T.libraryLadder();
    case 'reading_lamp':
      return T.readingLamp();
    case 'big_globe':
      return T.bigGlobe();
    case 'microscope':
      return T.microscope();
    case 'ring_light':
      return T.ringLight();
    case 'camera_tripod':
      return T.cameraTripod();
    case 'test_bench':
      return T.testBench();
  }
}

/** Gera os sprites (em buffer) de um móvel, recortados ao conteúdo. */
export function renderFurniture(kind: FurnitureKind, variant?: string, state?: number, seed?: number): BufFurniture {
  const n = normalizeFurniture(kind, variant, state, seed);
  const f = build(kind, n.variant, n.state, n.vseed);
  return { base: trim(f.base), front: f.front ? trim(f.front) : undefined };
}

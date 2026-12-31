import { describe, expect, it } from 'vitest';
import { FURNITURE, TILE, type FurnitureKind, type RoomTheme } from '../../art/api';
import { BUILDING_H, COL_W, CORRIDOR_Y, DOOR_X, SOUTH_Y } from '../constants';
import { assembleBuilding, coreAreas } from './building';
import { CORE_WALLS, setCoreOptions } from './core';
import { columnsFor, OUTER_SLOT, slotAt, slotColumn, slotRect, slotSide, warehouseRect } from './geometry';
import { layoutProjectRoom, roomVariant } from './room';
import { layoutExterior, slotShell } from './exterior';
import { RECEPTION_ID } from './core';
import type { AreaLayout, TileRect } from './types';

const theme: RoomTheme = {
  carpet: '#4f6d8f',
  carpet2: '#486685',
  wall: { base: '#e6e2da', trim: '#9a8f80', pattern: 'plain' },
  accent: '#3f7fd8',
  deskVariant: 'wood',
  chairVariant: 'black',
};

function roomsFor(slots: number[]): AreaLayout[] {
  return slots.map((slot) => layoutProjectRoom({ id: `/proj/${slot}`, slot, seed: 1000 + slot * 77 }, theme));
}

describe('mapeamento de slots', () => {
  it('coluna = núcleo + floor(slot/2); par = norte, ímpar = sul', () => {
    expect(slotColumn(0)).toBe(2);
    expect(slotColumn(1)).toBe(2);
    expect(slotColumn(2)).toBe(3);
    expect(slotColumn(7)).toBe(5);
    expect(slotSide(0)).toBe('north');
    expect(slotSide(1)).toBe('south');
    expect(slotSide(6)).toBe('north');
    expect(slotAt(3, 'south')).toBe(3);
    expect(slotAt(slotColumn(9), slotSide(9))).toBe(9);
  });

  it('retângulos das salas não se sobrepõem e respeitam o corredor', () => {
    const a = slotRect(0);
    const b = slotRect(1);
    expect(a).toEqual({ x: 2 * COL_W, y: 0, w: COL_W, h: 12 });
    expect(b.y).toBe(SOUTH_Y);
    expect(a.y + a.h).toBe(CORRIDOR_Y);
    expect(b.y + b.h).toBe(BUILDING_H);
  });

  it('largura do prédio: núcleo + maior coluna usada + 1 (mínimo 1 coluna de projeto)', () => {
    expect(columnsFor([])).toBe(3);
    expect(columnsFor([0, 1])).toBe(3);
    expect(columnsFor([5])).toBe(5);
    expect(columnsFor([2, 11])).toBe(8);
  });
});

describe('layout do prédio', () => {
  const slots = [0, 1, 2, 3, 4, 7];
  const rooms = roomsFor(slots);
  const cols = columnsFor(slots);
  const b = assembleBuilding(cols, rooms);
  const reception = coreAreas().find((a) => a.id === RECEPTION_ID)!;
  const elevator = reception.spots.find((s) => s.kind === 'elevator')!;
  const reach = b.grid.reachableFrom(elevator.tx, elevator.ty);
  const reachable = (x: number, y: number) => reach[y * b.grid.w + x] === 1;

  it('há dois elevadores com tiles de aproximação caminháveis', () => {
    const elevators = reception.spots.filter((s) => s.kind === 'elevator');
    expect(elevators).toHaveLength(2);
    for (const e of elevators) expect(b.grid.walkable(e.tx, e.ty)).toBe(true);
  });

  it('todos os spots são alcançáveis a partir dos elevadores', () => {
    const unreachable = b.spots.filter((s) => !reachable(s.tx, s.ty)).map((s) => s.id);
    expect(unreachable).toEqual([]);
  });

  it('as portas conectam cada sala ao corredor', () => {
    for (const room of rooms) {
      const door = room.door!;
      expect(door).toBeDefined();
      for (let x = door.x; x < door.x + door.w; x++) {
        for (let y = door.y; y < door.y + door.h; y++) expect(b.grid.walkable(x, y)).toBe(true);
        // tile do corredor imediatamente fora da porta
        const outside = room.side === 'north' ? door.y + door.h : door.y - 1;
        expect(outside >= CORRIDOR_Y && outside < SOUTH_Y).toBe(true);
        expect(reachable(x, outside)).toBe(true);
      }
      // o interior inteiro (fora móveis) é alcançável
      const r = room.rect;
      for (let y = r.y + 2; y < r.y + 11; y++)
        for (let x = r.x + 1; x < r.x + COL_W - 1; x++) if (b.grid.walkable(x, y)) expect(reachable(x, y)).toBe(true);
    }
  });

  it('cada sala tem 6 mesas, ao menos 4 lugares extras sentados, interruptor e quadro', () => {
    for (const room of rooms) {
      const desks = room.spots.filter((s) => s.kind === 'desk');
      expect(desks).toHaveLength(10);
      expect(new Set(desks.map((d) => d.rank))).toEqual(new Set([0, 1, 2, 3, 4, 5, 10, 11, 12, 13]));
      expect(desks.filter((d) => d.side === 'N')).toHaveLength(5);
      expect(room.spots.filter((s) => s.kind === 'stool' || s.kind === 'nook').length).toBeGreaterThanOrEqual(4);
      expect(room.spots.filter((s) => s.kind === 'stand').length).toBeGreaterThanOrEqual(3);
      expect(room.spots.filter((s) => s.kind === 'switch')).toHaveLength(1);
      expect(room.wallItems.some((w) => w.kind === 'whiteboard')).toBe(true);
      expect(room.wallItems.some((w) => w.kind === 'sign')).toBe(true);
      expect(room.wallItems.some((w) => w.kind === 'light_switch')).toBe(true);
      for (const d of desks) expect(room.furniture.some((f) => f.id === d.deskId)).toBe(true);
    }
  });

  it('móveis bloqueantes não se sobrepõem e ficam dentro da área', () => {
    for (const area of [...b.core, b.corridor, ...rooms]) {
      const used = new Map<string, string>();
      for (const f of area.furniture) {
        const def = FURNITURE[f.kind];
        expect(def.mount).toBe('floor');
        for (let y = f.ty; y < f.ty + def.footprint.h; y++) {
          for (let x = f.tx; x < f.tx + def.footprint.w; x++) {
            expect(x >= area.rect.x && x < area.rect.x + area.rect.w && y >= area.rect.y && y < area.rect.y + area.rect.h).toBe(true);
            const key = `${x},${y}`;
            if (def.blocks) {
              expect(used.get(key), `${f.id} sobre ${used.get(key)}`).toBeUndefined();
              used.set(key, f.id);
            }
          }
        }
      }
      for (const w of area.wallItems) expect(FURNITURE[w.kind].mount).toBe('wall');
    }
  });

  it('spots têm ids únicos', () => {
    const ids = b.spots.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('pontos de conversa e ping-pong vêm em pares', () => {
    const groups = new Map<string, number>();
    for (const s of b.spots) if (s.group && (s.kind === 'talk' || s.kind === 'pingpong')) groups.set(s.group, (groups.get(s.group) ?? 0) + 1);
    for (const [, n] of groups) expect(n).toBe(2);
  });

  it('corredor alterna bebedouro e banco nas colunas de projeto, sem excesso de plantas', () => {
    const coolers = b.corridor.furniture.filter((f) => f.kind === 'water_cooler');
    expect(coolers.length).toBeGreaterThanOrEqual(Math.ceil((cols - 2) / 2));
    const benches = b.corridor.furniture.filter((f) => f.kind === 'bench');
    expect(benches.length).toBeGreaterThanOrEqual(Math.floor((cols - 2) / 2));
    const plants = b.corridor.furniture.filter((f) => f.kind === 'plant_tall' || f.kind === 'plant_small');
    expect(plants.length).toBeLessThanOrEqual(cols * 2);
  });

  it('a área externa e os pátios cobrem o prédio', () => {
    const ext = layoutExterior(cols);
    expect(ext.bounds.x).toBeLessThan(0);
    expect(ext.bounds.x + ext.bounds.w).toBeGreaterThan(cols * COL_W);
    const shell = slotShell(5, true);
    expect(shell.walls.length).toBeGreaterThan(0);
    expect(shell.props.every((p) => p.slot === 5)).toBe(true);
  });
});

/** Móveis de chão altos que escondem o que está pendurado na parede logo atrás. */
const TALL_FLOOR = new Set<FurnitureKind>(['plant_tall', 'bookshelf', 'binder_shelf', 'fridge', 'vending_machine', 'arcade', 'water_cooler', 'floor_lamp', 'toilet_stall']);
const WALL_DECOR = new Set<FurnitureKind>(['painting', 'poster', 'window', 'tv', 'whiteboard', 'sign', 'clock', 'mirror', 'door_frame']);

/** Itens de parede decorativos com algum móvel alto encostado na frente (ids). */
function hiddenWallItems(area: AreaLayout): string[] {
  const out: string[] = [];
  for (const w of area.wallItems) {
    if (w.on !== 'face' || !WALL_DECOR.has(w.kind)) continue;
    const half = (FURNITURE[w.kind].footprint.w * TILE) / 2 - 2;
    const wy = w.baseY / TILE;
    for (const f of area.furniture) {
      if (!TALL_FLOOR.has(f.kind) || f.ty !== wy) continue;
      const fx0 = f.tx * TILE + (f.dx ?? 0);
      const fx1 = fx0 + FURNITURE[f.kind].footprint.w * TILE;
      if (fx0 < w.cx + half && fx1 > w.cx - half) out.push(`${w.id} atrás de ${f.id}`);
    }
  }
  return out;
}

describe('variações das salas de projeto', () => {
  const seeds = Array.from({ length: 90 }, (_, i) => (i * 7919 + 13) >>> 0);

  it('toda variação é válida: sem sobreposição, tudo alcançável, lugares suficientes', () => {
    for (const slot of [0, 1]) {
      for (const seed of seeds) {
        const room = layoutProjectRoom({ id: `/v/${seed}`, slot, seed }, theme);
        const b = assembleBuilding(columnsFor([slot]), [room]);
        const used = new Map<string, string>();
        for (const f of room.furniture) {
          const def = FURNITURE[f.kind];
          for (let y = f.ty; y < f.ty + def.footprint.h; y++)
            for (let x = f.tx; x < f.tx + def.footprint.w; x++) {
              expect(x >= room.rect.x + 1 && x < room.rect.x + COL_W - 1 && y >= room.rect.y + 2 && y < room.rect.y + 11, `${f.id} fora do piso`).toBe(true);
              if (!def.blocks) continue;
              expect(used.get(`${x},${y}`), `${f.id} sobre ${used.get(`${x},${y}`)}`).toBeUndefined();
              used.set(`${x},${y}`, f.id);
            }
        }
        const door = room.door!;
        const reach = b.grid.reachableFrom(door.x, door.y);
        for (const sp of room.spots) expect(reach[sp.ty * b.grid.w + sp.tx], `${sp.id} inalcançável (semente ${seed})`).toBe(1);
        const r = room.rect;
        for (let y = r.y + 2; y < r.y + 11; y++)
          for (let x = r.x + 1; x < r.x + COL_W - 1; x++) if (b.grid.walkable(x, y)) expect(reach[y * b.grid.w + x], `tile ${x},${y} isolado (semente ${seed})`).toBe(1);
        expect(room.spots.filter((sp) => sp.kind === 'desk')).toHaveLength(10);
        expect(room.spots.filter((sp) => sp.kind === 'stool' || sp.kind === 'nook').length).toBeGreaterThanOrEqual(4);
        // spots de uso não podem cair em cima de móvel que bloqueia
        for (const sp of room.spots) expect(b.grid.walkable(sp.tx, sp.ty), `${sp.id} sobre móvel`).toBe(true);
        expect(hiddenWallItems(room)).toEqual([]);
      }
    }
  });

  it('as salas não são todas iguais: espelhamento, canto de reunião e cantos variam', () => {
    const vs = seeds.map(roomVariant);
    expect(new Set(vs.map((v) => v.mirror)).size).toBe(2);
    expect(new Set(vs.map((v) => v.meeting)).size).toBe(3);
    expect(new Set(vs.map((v) => v.left)).size).toBeGreaterThan(1);
    expect(new Set(vs.map((v) => v.right)).size).toBeGreaterThan(1);
    // o piso é porcelanato (azulejo é do banheiro) com um leve tom da sala
    const room = layoutProjectRoom({ id: '/v/x', slot: 0, seed: 42 }, theme);
    expect(room.floors.every((f) => f.kind !== 'tile_white')).toBe(true);
    expect(room.floorTint).toBe(theme.carpet);
  });
});

describe('itens de parede', () => {
  it('quadros, janelas, TV, placas e espelhos não ficam atrás de móveis altos', () => {
    for (const area of [...coreAreas(), ...roomsFor([0, 1, 2, 3, 4, 7])]) expect(hiddenWallItems(area), area.id).toEqual([]);
  });

  it('passagens nas faces das paredes têm batente', () => {
    const restroom = coreAreas().find((a) => a.kind === 'restroom')!;
    expect(restroom.wallItems.some((w) => w.kind === 'door_frame')).toBe(true);
    for (const room of roomsFor([1, 3, 7])) expect(room.wallItems.some((w) => w.kind === 'door_frame'), room.id).toBe(true);
  });
});

describe('núcleo sem banheiro (office.json core)', () => {
  it('troca o banheiro por jardim, sem cabines nem pias, e volta ao original', () => {
    expect(setCoreOptions({ restroom: false, loungeAsResort: true })).toBe(true);
    try {
      const core = coreAreas();
      expect(core.some((a) => a.kind === 'restroom')).toBe(false);
      const garden = core.find((a) => a.kind === 'garden')!;
      expect(garden).toBeTruthy();
      expect(core.flatMap((a) => a.spots).some((sp) => sp.kind === 'stall' || sp.kind === 'sink' && sp.areaId === garden.id)).toBe(false);
      expect(hiddenWallItems(garden)).toEqual([]);
    } finally {
      setCoreOptions(null);
    }
    expect(coreAreas().some((a) => a.kind === 'restroom')).toBe(true);
  });
});

describe('lounge como resort de praia (office.json core.loungeAsResort)', () => {
  const loungeOf = () => coreAreas().find((a) => a.id === 'core:lounge')!;

  it('desligado: o lounge original continua (TV, ping-pong, fliperama)', () => {
    const l = loungeOf();
    expect(l.outdoor).toBeUndefined();
    expect(l.spots.some((sp) => sp.kind === 'pingpong')).toBe(true);
    expect(l.furniture.some((f) => f.kind === 'sun_lounger')).toBe(false);
  });

  it('ligado: o lounge volta ao original e o resort vira área externa: areia + mar, >= 8 lugares, tudo alcançável', () => {
    setCoreOptions({ restroom: true, loungeAsResort: true });
    try {
      expect(loungeOf().outdoor).toBeUndefined();
      expect(loungeOf().spots.some((sp) => sp.kind === 'pingpong')).toBe(true);
      const l = assembleBuilding(columnsFor([0, 1]), roomsFor([0, 1])).outer[0];
      expect(l.id).toBe('core:resort');
      expect(l.outdoor).toBe(true);
      expect(l.sea).toBeTruthy();
      expect(l.floors.some((f) => f.kind === 'sand')).toBe(true);
      expect(l.floors.some((f) => f.kind === 'sea')).toBe(true);
      expect(l.walls.some((w) => w.kind === 'south')).toBe(false);
      const seats = l.spots.filter((sp) => sp.kind === 'sofa' || sp.kind === 'armchair' || sp.kind === 'beanbag');
      expect(seats.length).toBeGreaterThanOrEqual(8);
      expect(l.spots.some((sp) => sp.kind === 'pingpong' || sp.kind === 'arcade')).toBe(false);
      expect(l.spots.some((sp) => sp.kind === 'coffee')).toBe(true);
      expect(hiddenWallItems(l)).toEqual([]);
      const used = new Map<string, string>();
      for (const f of l.furniture) {
        const { w, h } = FURNITURE[f.kind].footprint;
        for (let y = f.ty; y < f.ty + h; y++) for (let x = f.tx; x < f.tx + w; x++) {
          const k = `${x},${y}`;
          expect(used.has(k), `${f.id} sobrepõe ${used.get(k)}`).toBe(false);
          used.set(k, f.id);
        }
      }
      // nada fora do piso de areia (o mar não tem móvel)
      const seaTop = l.rect.y + 9;
      for (const f of l.furniture) expect(f.ty).toBeLessThan(seaTop);
      const b = assembleBuilding(columnsFor([0, 1]), roomsFor([0, 1]));
      const door = l.door!;
      const reach = b.grid.reachableFrom(door.x + 1, door.y);
      const bad = l.spots.filter((sp) => reach[sp.ty * b.grid.w + sp.tx] !== 1).map((sp) => sp.id);
      expect(bad).toEqual([]);
    } finally {
      setCoreOptions(null);
    }
    expect(assembleBuilding(columnsFor([0, 1]), roomsFor([0, 1])).outer).toEqual([]);
  });
});

describe('3 khu: toà nhà, resort (nam, bên kia đường) và nhà kho layoff (đông)', () => {
  const whRect = (cols: number) => warehouseRect(cols);
  const build = (slots: number[]) => {
    const cols = columnsFor(slots);
    const wh = layoutProjectRoom(
      { id: 'role:layoff', slot: OUTER_SLOT, seed: 5, style: 'layoff', rect: whRect(cols), side: 'north', wall: CORE_WALLS.warehouse },
      theme,
    );
    return { cols, wh, b: assembleBuilding(cols, [...roomsFor(slots), wh]) };
  };
  const overlap = (a: TileRect, c: TileRect) => a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;

  for (const slots of [[0, 1], [0, 1, 2, 3, 4, 7]]) {
    it(`cols=${columnsFor(slots)}: 3 khu không chồng, kho cách toà nhà >= 3 ô, resort ở nam đường, mọi spot đi tới được từ elevator`, () => {
      setCoreOptions({ restroom: true, loungeAsResort: true });
      try {
        const { cols, wh, b } = build(slots);
        const resort = b.outer[0];
        const building = b.rect;
        expect(b.hasOuter).toBe(true);
        expect(overlap(building, resort.rect)).toBe(false);
        expect(overlap(building, wh.rect)).toBe(false);
        expect(overlap(resort.rect, wh.rect)).toBe(false);
        // kho layoff: cách toà nhà một bãi cỏ/hàng rào (>= 3 ô) và không còn nằm trong dãy phòng
        expect(wh.rect.x - (building.x + building.w)).toBeGreaterThanOrEqual(3);
        expect(roomsFor(slots).some((r) => overlap(r.rect, wh.rect))).toBe(false);
        // resort: bên kia con đường (vỉa hè + đường 5 ô + vỉa hè), xa mép nam toà nhà
        const ext = layoutExterior(cols, true);
        const streetBottom = ext.streetY / TILE + ext.streetH / TILE;
        expect(resort.rect.y).toBeGreaterThanOrEqual(streetBottom);
        expect(ext.crosswalk).toBeTruthy();
        expect(ext.crosswalk!.y).toBe(ext.streetY / TILE);
        // lưới bao cả 3 khu
        expect(b.grid.w).toBeGreaterThanOrEqual(wh.rect.x + wh.rect.w);
        expect(b.grid.h).toBeGreaterThanOrEqual(resort.rect.y + resort.rect.h);
        const elevator = coreAreas().find((a) => a.id === RECEPTION_ID)!.spots.find((sp) => sp.kind === 'elevator')!;
        const reach = b.grid.reachableFrom(elevator.tx, elevator.ty);
        const bad = [...resort.spots, ...wh.spots].filter((sp) => reach[sp.ty * b.grid.w + sp.tx] !== 1).map((sp) => sp.id);
        expect(bad).toEqual([]);
        expect(resort.spots.filter((sp) => sp.kind === 'sofa' || sp.kind === 'beanbag').length).toBeGreaterThanOrEqual(8);
        expect(wh.spots.some((sp) => sp.kind === 'stool')).toBe(true);
        // não anda no meio da rua fora da faixa de pedestres
        const cw = ext.crosswalk!;
        for (let y = cw.y; y < cw.y + cw.h; y++) {
          for (let x = 0; x < b.grid.w; x++) if (b.grid.walkable(x, y)) expect(x >= cw.x && x < cw.x + cw.w, `rua x=${x} y=${y}`).toBe(true);
        }
        // sem tường xuyên: nhà kho chỉ có một lối vào (cửa) từ phía nam
        const wallRow = wh.rect.y + 11;
        const open = [];
        for (let x = wh.rect.x + 1; x < wh.rect.x + wh.rect.w - 1; x++) if (b.grid.walkable(x, wallRow)) open.push(x);
        expect(open).toEqual([wh.rect.x + DOOR_X, wh.rect.x + DOOR_X + 1]);
      } finally {
        setCoreOptions(null);
      }
    });
  }

  it('desligado: sem khu ngoài, lưới só cobre o prédio', () => {
    const b = assembleBuilding(columnsFor([0, 1]), roomsFor([0, 1]));
    expect(b.hasOuter).toBe(false);
    expect(b.outer).toEqual([]);
    expect(b.grid.w).toBe(b.cols * COL_W);
    expect(b.grid.h).toBe(BUILDING_H);
    expect(layoutExterior(b.cols).crosswalk).toBeNull();
  });
});

describe('kiểu phòng theo vai trò (office.json)', () => {
  const styles = ['boss', 'lead', 'pm', 'dev', 'qa', 'research', 'layoff', 'ops', 'kanban', 'library', 'hacker', 'studio', 'lab'] as const;
  const baseSeats = (r: AreaLayout) => r.spots.filter((sp) => sp.kind === 'desk' || sp.kind === 'stool' || sp.kind === 'nook' || sp.kind === 'stand').length;
  const original = baseSeats(layoutProjectRoom({ id: '/x', slot: 0, seed: 5 }, theme));

  for (const style of styles) {
    for (const slot of [0, 1]) {
      it(`${style} (slot ${slot}): hợp lệ, tới được mọi chỗ, không che đồ trên tường`, () => {
        const room = layoutProjectRoom({ id: `role:${style}`, slot, seed: 777, style }, theme);
        const b = assembleBuilding(columnsFor([slot]), [room]);
        const used = new Map<string, string>();
        for (const f of room.furniture) {
          const def = FURNITURE[f.kind];
          for (let y = f.ty; y < f.ty + def.footprint.h; y++)
            for (let x = f.tx; x < f.tx + def.footprint.w; x++) {
              expect(Number.isInteger(x) && Number.isInteger(y), `${f.id} toạ độ lẻ`).toBe(true);
              expect(x >= room.rect.x + 1 && x < room.rect.x + COL_W - 1 && y >= room.rect.y + 2 && y < room.rect.y + 11, `${f.id} fora do piso`).toBe(true);
              if (!def.blocks) continue;
              expect(used.get(`${x},${y}`), `${f.id} sobre ${used.get(`${x},${y}`)}`).toBeUndefined();
              used.set(`${x},${y}`, f.id);
            }
        }
        const door = room.door!;
        const reach = b.grid.reachableFrom(door.x, door.y);
        for (const sp of room.spots) {
          expect(reach[sp.ty * b.grid.w + sp.tx], `${sp.id} inalcançável`).toBe(1);
          expect(b.grid.walkable(sp.tx, sp.ty), `${sp.id} sobre móvel`).toBe(true);
        }
        expect(hiddenWallItems(room)).toEqual([]);
        if (style === 'boss') expect(room.spots.filter((sp) => sp.kind === 'desk')).toHaveLength(1);
        else expect(baseSeats(room)).toBeGreaterThanOrEqual(original);
        if (style === 'boss') {
          expect(room.furniture.some((f) => f.kind === 'boss_desk')).toBe(true);
          expect(room.furniture.some((f) => f.kind === 'desk' || f.kind === 'office_chair' || f.kind === 'desk_back')).toBe(false);
        }
        if (style === 'layoff') expect(room.furniture.some((f) => f.kind === 'desk' || f.kind === 'desk_back')).toBe(false);
      });
    }
  }

  it("style 'office' e sem style = bố cục gốc", () => {
    const a = layoutProjectRoom({ id: '/y', slot: 0, seed: 9 }, theme);
    const b = layoutProjectRoom({ id: '/y', slot: 0, seed: 9, style: 'office' }, theme);
    expect(b).toEqual(a);
  });
});

describe('núcleo mínimo (office.json core.minimal) + resort em faixa larga', () => {
  const MIN = { restroom: false, loungeAsResort: true, minimal: true } as const;

  it('slots: célula sul da coluna 0 é o slot 0, colunas contínuas, sem célula vazia', () => {
    setCoreOptions(MIN);
    try {
      expect(slotColumn(0)).toBe(0);
      expect(slotSide(0)).toBe('south');
      expect(slotColumn(1)).toBe(1);
      expect(slotSide(1)).toBe('north');
      expect(slotAt(0, 'south')).toBe(0);
      expect(slotAt(0, 'north')).toBeLessThan(0);
      for (const s of [0, 1, 2, 3, 4, 7, 9]) expect(slotAt(slotColumn(s), slotSide(s))).toBe(s);
      expect(columnsFor([])).toBe(1);
      expect(columnsFor([0, 1])).toBe(2);
      // todas as células 0..N-1 de cada coluna, exceto a norte da coluna 0 (copa), são ocupadas por slots consecutivos
      const rects = [0, 1, 2, 3, 4, 5].map(slotRect);
      expect(new Set(rects.map((r) => `${r.x},${r.y}`)).size).toBe(6);
    } finally {
      setCoreOptions(null);
    }
    expect(slotColumn(0)).toBe(2);
  });

  it('só a copa no núcleo; elevadores na copa; tudo alcançável; resort cobre >= 90% da largura', () => {
    setCoreOptions(MIN);
    try {
      const core = coreAreas();
      expect(core.map((a) => a.id)).toEqual(['core:copa']);
      expect(core.some((a) => ['reception', 'lounge', 'garden', 'restroom'].includes(a.kind))).toBe(false);
      const elev = core[0].spots.filter((sp) => sp.kind === 'elevator');
      expect(elev).toHaveLength(2);
      expect(hiddenWallItems(core[0])).toEqual([]);
      for (const slots of [[0], [0, 1, 2, 3, 4, 7]]) {
        const cols = columnsFor(slots);
        const wh = layoutProjectRoom({ id: 'role:layoff', slot: OUTER_SLOT, seed: 5, style: 'layoff', rect: warehouseRect(cols), side: 'north', wall: CORE_WALLS.warehouse }, theme);
        const b = assembleBuilding(cols, [...roomsFor(slots), wh]);
        const resort = b.outer[0];
        expect(resort.rect.w / b.world.w).toBeGreaterThanOrEqual(0.9);
        expect(resort.rect.x).toBe(0);
        expect(resort.spots.filter((sp) => sp.kind === 'sofa' || sp.kind === 'beanbag').length).toBeGreaterThanOrEqual(20);
        expect(resort.spots.filter((sp) => sp.kind === 'coffee').length).toBeGreaterThanOrEqual(1);
        // nenhum lounge/tv/pingpong/arcade no prédio
        const all = [...b.core, b.corridor, ...b.outer].flatMap((a) => a.spots).map((sp) => sp.kind);
        expect(all.some((k) => k === 'pingpong' || k === 'arcade' || k === 'watch' || k === 'shelf')).toBe(false);
        const reach = b.grid.reachableFrom(elev[0].tx, elev[0].ty);
        // (o spot 'snack' fica dentro do footprint da máquina, como no prédio original: fora da checagem)
        const bad = b.spots.filter((sp) => sp.kind !== 'snack' && reach[sp.ty * b.grid.w + sp.tx] !== 1).map((sp) => sp.id);
        expect(bad).toEqual([]);
        // a partir da faixa de pedestres também
        const ext = layoutExterior(cols, true);
        const cw = ext.crosswalk!;
        const reach2 = b.grid.reachableFrom(cw.x + 1, cw.y);
        expect(resort.spots.filter((sp) => reach2[sp.ty * b.grid.w + sp.tx] !== 1).map((sp) => sp.id)).toEqual([]);
        // mar ocupa toda a largura da faixa
        expect(resort.sea!.w).toBe(resort.rect.w * TILE);
        // salas de projeto não se sobrepõem à copa
        const copa = core[0].rect;
        expect(copa).toEqual({ x: 0, y: 0, w: COL_W, h: 12 });
        for (const r of b.rooms) expect(r.rect.x < copa.x + copa.w && copa.x < r.rect.x + r.rect.w && r.rect.y < copa.y + copa.h && copa.y < r.rect.y + r.rect.h).toBe(false);
      }
    } finally {
      setCoreOptions(null);
    }
  });
});

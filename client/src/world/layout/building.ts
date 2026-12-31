// Montagem do prédio: núcleo + corredor + salas de projeto -> grade de caminhabilidade e spots.
import { FURNITURE } from '../../art/api';
import { BLOCKED, FREE, SEAT, WalkGrid } from '../path/grid';
import { furnitureBlocks, furnitureIsSeat } from './builder';
import { coreOptions, layoutCafe, layoutGarden, layoutLounge, layoutReception, layoutResort, layoutRestroom } from './core';
import { layoutCorridor } from './corridor';
import { buildingRect, outerWalkRects, resortDoorX, resortRect, worldRect } from './geometry';
import type { AreaLayout, SpotDef, TileRect } from './types';

export interface BuildingLayout {
  cols: number;
  rect: TileRect;
  core: AreaLayout[];
  corridor: AreaLayout;
  rooms: AreaLayout[];
  /** Khu ngoài trời riêng (resort bãi biển, bên kia đường); vazio quando core.loungeAsResort está desligado. */
  outer: AreaLayout[];
  /** Há khu externo (resort + kho layoff) ligado à ponta leste do corredor. */
  hasOuter: boolean;
  /** Thành phố quanh khu văn phòng (office.json core.city): só cenário, fora da grade. */
  hasCity: boolean;
  /** Retângulo (tiles) de todo o mundo caminhável: o prédio sozinho ou prédio + resort + kho. */
  world: TileRect;
  grid: WalkGrid;
  spots: SpotDef[];
}

let coreCache: { restroom: boolean; minimal: boolean; areas: AreaLayout[] } | null = null;

/** Áreas fixas do núcleo (calculadas uma vez por configuração; sem banheiro, o espaço vira jardim). */
export function coreAreas(): AreaLayout[] {
  const { restroom, minimal } = coreOptions();
  if (coreCache?.restroom !== restroom || coreCache.minimal !== minimal) {
    const areas = minimal ? [layoutCafe(true)] : [layoutReception(), restroom ? layoutRestroom() : layoutGarden(), layoutCafe(), layoutLounge()];
    coreCache = { restroom, minimal, areas };
  }
  return coreCache.areas;
}

/** Marca na grade as células caminháveis de uma área, os bloqueios e os assentos. */
export function paintArea(grid: WalkGrid, area: AreaLayout): void {
  for (const r of area.walkable) grid.fill(r.x, r.y, r.w, r.h, FREE);
  for (const r of area.blocked ?? []) grid.fill(r.x, r.y, r.w, r.h, BLOCKED);
  for (const f of area.furniture) {
    const def = FURNITURE[f.kind];
    if (def.mount !== 'floor') continue;
    const { w, h } = def.footprint;
    if (furnitureBlocks(f.kind)) grid.fill(f.tx, f.ty, w, h, BLOCKED);
    else if (furnitureIsSeat(f.kind)) {
      for (let y = f.ty; y < f.ty + h; y++) for (let x = f.tx; x < f.tx + w; x++) if (grid.get(x, y) === FREE) grid.set(x, y, SEAT);
    }
  }
}

export function buildWalkGrid(cols: number, areas: readonly AreaLayout[], version = 0, outer = false): WalkGrid {
  const world = worldRect(cols, outer);
  const grid = new WalkGrid(world.w, world.h, version);
  // lối đi ngoài trời trước (các khu vẽ đè lên: tường/đồ vật chặn lại)
  if (outer) for (const r of outerWalkRects(cols)) grid.fill(r.x, r.y, r.w, r.h, FREE);
  for (const a of areas) paintArea(grid, a);
  return grid;
}

export function assembleBuilding(cols: number, rooms: readonly AreaLayout[], version = 0): BuildingLayout {
  const core = coreAreas();
  const hasOuter = coreOptions().loungeAsResort;
  const corridor = layoutCorridor(cols, hasOuter);
  const outer = hasOuter ? [layoutResort(resortRect(cols), resortDoorX(cols))] : [];
  const all = [...core, corridor, ...outer, ...rooms];
  const grid = buildWalkGrid(cols, all, version, hasOuter);
  const spots: SpotDef[] = [];
  for (const a of all) spots.push(...a.spots);
  return { cols, rect: buildingRect(cols), core, corridor, rooms: [...rooms], outer, hasOuter, hasCity: coreOptions().city, world: worldRect(cols, hasOuter), grid, spots };
}

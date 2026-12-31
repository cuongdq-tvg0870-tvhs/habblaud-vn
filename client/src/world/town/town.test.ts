import { afterEach, describe, expect, it } from 'vitest';
import { BUILDING_H, TILE } from '../constants';
import { assembleBuilding } from '../layout/building';
import { setCoreOptions } from '../layout/core';
import { layoutExterior } from '../layout/exterior';
import type { TileRect } from '../layout/types';
import { laneAt, LIGHT_CYCLE, signalAt, type TownLayout } from './layout';
import { carPose, Traffic, walkerPos } from './traffic';

const px = (r: TileRect) => ({ x0: r.x * TILE, y0: r.y * TILE, x1: (r.x + r.w) * TILE, y1: (r.y + r.h) * TILE });
const inside = (r: TileRect, x: number, y: number) => {
  const p = px(r);
  return x >= p.x0 && x < p.x1 && y >= p.y0 && y < p.y1;
};
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function towns(): { label: string; town: TownLayout; campus: TileRect }[] {
  const out: { label: string; town: TownLayout; campus: TileRect }[] = [];
  for (const cols of [1, 2, 4, 7]) {
    for (const outer of [false, true]) {
      const plain = layoutExterior(cols, outer, false);
      const ext = layoutExterior(cols, outer, true);
      out.push({ label: `cols=${cols} outer=${outer}`, town: ext.town!, campus: plain.bounds });
    }
  }
  return out;
}

afterEach(() => setCoreOptions(null));

describe('cidade: semáforo', () => {
  it('nunca abre H e V ao mesmo tempo; os dois têm verde e amarelo no ciclo', () => {
    const seen = new Set<string>();
    for (let t = 0; t < LIGHT_CYCLE * 2; t += 50) {
      const h = signalAt('h', t);
      const v = signalAt('v', t);
      expect(h === 'r' || v === 'r').toBe(true);
      seen.add(`h${h}`).add(`v${v}`);
    }
    for (const k of ['hg', 'hy', 'hr', 'vg', 'vy', 'vr']) expect(seen.has(k)).toBe(true);
    expect(signalAt('h', -1)).toBe(signalAt('h', LIGHT_CYCLE - 1));
  });
});

describe('cidade: layout', () => {
  it('sem core.city, a área externa é a mesma de antes (nada de cidade)', () => {
    const e = layoutExterior(3, true);
    expect(e.town).toBeNull();
    expect(layoutExterior(3, true, false).bounds).toEqual(e.bounds);
  });

  it('a cidade só acrescenta ao norte, oeste e leste; o campus fica dentro', () => {
    for (const { label, town, campus } of towns()) {
      const b = town.bounds;
      expect(b.x, label).toBeLessThan(campus.x);
      expect(b.y, label).toBeLessThan(campus.y);
      expect(b.x + b.w, label).toBeGreaterThan(campus.x + campus.w);
      expect(b.y + b.h, label).toBe(campus.y + campus.h);
    }
  });

  it('ruas e prédios não invadem o campus nem se sobrepõem; prédios fora das ruas e calçadas', () => {
    for (const { label, town, campus } of towns()) {
      const C = { x: campus.x * TILE, y: campus.y * TILE, w: campus.w * TILE, h: campus.h * TILE };
      for (const r of town.roads) expect(overlap({ x: r.rect.x * TILE, y: r.rect.y * TILE, w: r.rect.w * TILE, h: r.rect.h * TILE }, C), `${label} rua`).toBe(false);
      const bs = town.buildings;
      for (let i = 0; i < bs.length; i++) {
        const b = bs[i];
        expect(overlap(b, C), `${label} ${b.id}`).toBe(false);
        for (const r of [...town.roads.map((x) => x.rect), ...town.sidewalks]) expect(overlap(b, { x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE }), `${label} ${b.id} na rua`).toBe(false);
        for (let j = i + 1; j < bs.length; j++) expect(overlap(b, bs[j]), `${label} ${b.id}×${bs[j].id}`).toBe(false);
        for (const w of b.windows) expect(w.x >= b.x && w.x + w.w <= b.x + b.w && w.y >= b.y && w.y + w.h <= b.base, `${label} janela`).toBe(true);
      }
      const kinds = new Set(bs.map((b) => b.kind));
      for (const k of ['house', 'cafe', 'bakery', 'store', 'mart', 'tower', 'clock']) expect(kinds.has(k as never), `${label} ${k}`).toBe(true);
      expect(town.intersections.length).toBe(7);
      expect(town.lights.length).toBe(14);
    }
  });

  it('pedestres NPC: trechos só em calçadas da cidade, fora das ruas e do campus', () => {
    for (const { label, town, campus } of towns()) {
      expect(town.walks.length, label).toBeGreaterThan(10);
      for (const w of town.walks) {
        for (let u = 0; u <= 1; u += 0.05) {
          const x = w.x0 + (w.x1 - w.x0) * u;
          const y = w.y0 + (w.y1 - w.y0) * u;
          expect(town.sidewalks.some((s) => inside(s, x, y)), `${label} calçada`).toBe(true);
          expect(town.roads.some((r) => inside(r.rect, x, y)), `${label} rua`).toBe(false);
          expect(inside(campus, x, y), `${label} campus`).toBe(false);
        }
      }
    }
  });

  it('faixas de carro: todo ponto dentro do mapa fica numa rua; cada faixa tem semáforo', () => {
    for (const { label, town, campus } of towns()) {
      const B = px(town.bounds);
      for (const lane of town.lanes) {
        expect(lane.stops.length, `${label} ${lane.id}`).toBeGreaterThan(0);
        for (let s = 0; s <= lane.len; s += 8) {
          const p = laneAt(lane, s);
          if (p.x < B.x0 || p.x >= B.x1 || p.y < B.y0 || p.y >= B.y1) continue;
          const campusStreet = { x: campus.x, y: BUILDING_H + 4, w: campus.w, h: 5 };
          expect(town.roads.some((r) => inside(r.rect, p.x, p.y)) || inside(campusStreet, p.x, p.y), `${label} ${lane.id} s=${s}`).toBe(true);
        }
      }
      expect(town.lanes.some((l) => l.bus)).toBe(true);
    }
  });
});

describe('cidade: grade dos agentes', () => {
  it('ligar core.city não muda a grade de caminhada nem os lugares', () => {
    for (const loungeAsResort of [false, true]) {
      setCoreOptions({ loungeAsResort, minimal: true });
      const a = assembleBuilding(3, []);
      setCoreOptions({ loungeAsResort, minimal: true, city: true });
      const b = assembleBuilding(3, []);
      expect(b.hasCity).toBe(true);
      expect(a.hasCity).toBe(false);
      expect(b.world).toEqual(a.world);
      expect(b.grid.w).toBe(a.grid.w);
      expect(b.grid.h).toBe(a.grid.h);
      for (let y = 0; y < a.grid.h; y++) for (let x = 0; x < a.grid.w; x++) expect(b.grid.get(x, y)).toBe(a.grid.get(x, y));
      expect(b.spots.length).toBe(a.spots.length);
    }
  });
});

describe('cidade: trânsito', () => {
  const town = layoutExterior(3, true, true).town!;

  it('carro para antes da linha no vermelho e segue no verde', () => {
    const tr = new Traffic(town, 1);
    const lane = town.lanes.find((l) => l.id === 'N-e')!;
    const stop = lane.stops[0];
    const it = town.intersections[stop.light];
    // instante em que o eixo H está vermelho nesse cruzamento
    let t0 = 0;
    while (signalAt('h', t0 + it.offset) !== 'r') t0 += 100;
    tr.cars = [{ lane, s: stop.s - 120, speed: 50, max: 50, len: 34, variant: 0, bus: false, dwellUntil: 0, served: false }];
    // spawn desligado: só este carro
    (tr as unknown as { spawn: () => void }).spawn = () => {};
    let t = t0;
    for (let i = 0; i < 40 && signalAt('h', t + it.offset) === 'r'; i++, t += 50) tr.update(t, 0.05);
    expect(tr.cars[0].s).toBeLessThanOrEqual(stop.s + 0.01);
    for (let i = 0; i < 600; i++, t += 50) tr.update(t, 0.05);
    expect(tr.cars.length === 0 || tr.cars[0].s > stop.s).toBe(true);
  });

  it('para na faixa de pedestres ocupada', () => {
    const tr = new Traffic(town, 2);
    (tr as unknown as { spawn: () => void }).spawn = () => {};
    const lane = town.lanes.find((l) => l.id === 'S-e')!;
    const cross = lane.stops.find((s) => s.light === -1)!;
    expect(cross).toBeDefined();
    tr.crossBusy = true;
    tr.cars = [{ lane, s: cross.s - 100, speed: 40, max: 50, len: 34, variant: 0, bus: false, dwellUntil: 0, served: false }];
    for (let i = 0, t = 0; i < 200; i++, t += 50) tr.update(t, 0.05);
    expect(tr.cars[0].s).toBeLessThanOrEqual(cross.s + 0.01);
  });

  it('simulação longa: carros não se atravessam na mesma faixa; NPCs ficam nos trechos', () => {
    const tr = new Traffic(town, 3);
    for (let i = 0, t = 0; i < 3000; i++, t += 50) {
      tr.update(t, 0.05);
      const byLane = new Map<string, { s: number; len: number }[]>();
      for (const c of tr.cars) {
        const l = byLane.get(c.lane.id) ?? [];
        l.push({ s: c.s, len: c.len });
        byLane.set(c.lane.id, l);
        const p = carPose(c);
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
      for (const list of byLane.values()) {
        list.sort((a, b) => a.s - b.s);
        // a frente de trás nunca passa da traseira do carro da frente
        for (let k = 1; k < list.length; k++) expect(list[k].s - list[k - 1].s).toBeGreaterThan(list[k].len);
      }
    }
    expect(tr.cars.length).toBeGreaterThan(0);
    for (const w of tr.walkers) {
      const p = walkerPos(w);
      expect(town.sidewalks.some((s) => inside(s, p.x, p.y))).toBe(true);
    }
  });
});

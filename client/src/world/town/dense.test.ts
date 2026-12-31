// Cidade densa (core.city): sem sobreposição, sem nada sobre as ruas, quantidade mínima de cada tipo, zonas
// coerentes, determinismo, e os tetos/efeitos de trânsito e NPC. Só cenário: a grade dos agentes não muda
// (coberto em town.test.ts).
import { describe, expect, it } from 'vitest';
import { TILE } from '../constants';
import { layoutExterior } from '../layout/exterior';
import type { TileRect } from '../layout/types';
import { GROUP } from './buildings';
import { FACILITY_SIZE } from './fill';
import type { PxRect, TownKind, TownLayout } from './layout';
import { DOG_WALKERS, JOGGERS, KIDS, MAX_CARS, MAX_NPC, Traffic, VISITORS, WALKERS } from './traffic';

const px = (r: TileRect): PxRect => ({ x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE });
const hit = (a: PxRect, b: PxRect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (r: PxRect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

interface Cfg {
  label: string;
  town: TownLayout;
  campus: TileRect;
}
/** Duas sementes (cols diferentes mudam a semente) × com/sem resort externo. */
function configs(): Cfg[] {
  const out: Cfg[] = [];
  for (const cols of [1, 2, 3, 4, 7]) {
    for (const outer of [false, true]) {
      const ext = layoutExterior(cols, outer, true);
      out.push({ label: `cols=${cols} outer=${outer}`, town: ext.town!, campus: layoutExterior(cols, outer, false).bounds });
    }
  }
  return out;
}
const CFGS = configs();

const RES: TownKind[] = ['house', 'townhouse', 'apartment', 'villa', 'tilehouse'];
const UTIL: TownKind[] = ['hospital', 'school', 'fire', 'police', 'post', 'bank', 'supermarket', 'restaurant', 'cinema', 'library', 'station', 'florist', 'barber'];

describe('cidade densa: quantidade e variedade', () => {
  it('tem de cada tipo de moradia, de serviço e de comércio', () => {
    for (const { label, town } of CFGS) {
      const kinds = new Map<string, number>();
      for (const b of town.buildings) kinds.set(b.kind, (kinds.get(b.kind) ?? 0) + 1);
      for (const k of [...RES, ...UTIL, 'cafe', 'bakery', 'store', 'mart', 'tower', 'clock']) expect(kinds.get(k) ?? 0, `${label} ${k}`).toBeGreaterThanOrEqual(1);
      expect(town.buildings.length, label).toBeGreaterThanOrEqual(45);
      const floors = new Set(town.buildings.filter((b) => GROUP[b.kind] === 'residential').map((b) => b.floors));
      expect(floors.size, `${label} andares`).toBeGreaterThanOrEqual(3);
    }
  });

  it('equipamentos: estádio, piscina, tênis, feira, parquinho, posto, pátio, trilhos, caixa d’água, jardim', () => {
    for (const { label, town } of CFGS) {
      const kinds = new Map<string, number>();
      for (const f of town.facilities) kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1);
      for (const k of ['stadium', 'pool', 'tennis', 'market', 'playground', 'gas', 'schoolyard', 'rails', 'watertower', 'garden']) expect(kinds.get(k) ?? 0, `${label} ${k}`).toBeGreaterThanOrEqual(1);
      if (town.bounds.h >= 100) expect(kinds.get('pitch') ?? 0, `${label} pitch`).toBeGreaterThanOrEqual(1);
      expect(town.fx.trains.length, label).toBeGreaterThanOrEqual(1);
      expect(town.fx.sirens.length, label).toBeGreaterThanOrEqual(2);
      expect(town.fx.flags.length, label).toBeGreaterThanOrEqual(1);
      expect(town.playgrounds.length, label).toBeGreaterThanOrEqual(1);
      expect(town.entrances.length, label).toBeGreaterThanOrEqual(10);
      expect(town.details.filter((d) => d.kind === 'pole').length, label).toBeGreaterThanOrEqual(20);
      expect(town.wires.length, label).toBeGreaterThanOrEqual(10);
      const trees = new Set(town.details.map((d) => d.kind).filter((k) => ['oak', 'birch', 'cherry', 'palm', 'fruit', 'pine', 'shrub'].includes(k)));
      expect(trees.size, `${label} espécies`).toBeGreaterThanOrEqual(5);
      for (const f of town.facilities) {
        const [w, h] = FACILITY_SIZE[f.kind];
        expect([f.w, f.h], `${label} ${f.id}`).toEqual([w * TILE, h * TILE]);
      }
    }
  });

  it('tem estacionamento com carros, ônibus, mesas de café e carros de serviço parados', () => {
    for (const { label, town } of CFGS) {
      expect(town.parking.cars.length, label).toBeGreaterThanOrEqual(3);
      expect(town.tables.length, label).toBeGreaterThanOrEqual(4);
      for (const k of ['firetruck', 'police', 'ambulance']) expect(town.parked.some((p) => p.kind === k), `${label} ${k}`).toBe(true);
    }
  });
});

describe('cidade densa: nada sobreposto nem sobre as ruas', () => {
  it('prédios e equipamentos não se sobrepõem, nem tocam ruas, calçadas ou o campus', () => {
    for (const { label, town, campus } of CFGS) {
      const solids = [...town.roads.map((r) => px(r.rect)), ...town.sidewalks.map(px)];
      const C = px(campus);
      const items: { id: string; r: PxRect }[] = [
        ...town.buildings.map((b) => ({ id: b.id, r: b.yard ? { x: b.x, y: b.y, w: b.w, h: b.yard.y + b.yard.h - b.y } : { x: b.x, y: b.y, w: b.w, h: b.base - b.y } })),
        ...town.facilities.map((f) => ({ id: f.id, r: { x: f.x, y: f.y, w: f.w, h: f.h } })),
      ];
      for (let i = 0; i < items.length; i++) {
        const a = items[i];
        expect(hit(a.r, C), `${label} ${a.id} campus`).toBe(false);
        for (const s of solids) expect(hit(a.r, s), `${label} ${a.id} rua/calçada`).toBe(false);
        for (let j = i + 1; j < items.length; j++) expect(hit(a.r, items[j].r), `${label} ${a.id}×${items[j].id}`).toBe(false);
      }
      // parque e lago ficam livres
      const park = px(town.park.rect);
      for (const it of items) expect(hit(it.r, park), `${label} ${it.id} parque`).toBe(false);
    }
  });

  it('detalhes, árvores, postes e placas ficam fora das pistas e do campus; coordenadas válidas', () => {
    for (const { label, town, campus } of CFGS) {
      const roads = town.roads.map((r) => px(r.rect));
      const C = px(campus);
      for (const d of town.details) {
        expect(Number.isFinite(d.x) && Number.isFinite(d.y), `${label} ${d.kind}`).toBe(true);
        if (d.kind === 'bridge' || d.kind === 'shelter') continue; // ponte sobre o lago; abrigo na calçada (largura própria)
        expect(
          roads.some((r) => inside(r, d.x, d.y)),
          `${label} ${d.kind}@${d.x},${d.y} na pista`,
        ).toBe(false);
        expect(inside(C, d.x, d.y), `${label} ${d.kind} no campus`).toBe(false);
      }
      for (const w of town.wires) expect([w.x0, w.y0, w.x1, w.y1].every(Number.isFinite)).toBe(true);
      for (const v of town.parked) expect(roads.some((r) => inside(r, v.x, v.y)), `${label} parado na pista`).toBe(false);
      for (const e of town.entrances) expect(roads.some((r) => inside(r, e.x, e.y + 10)), `${label} porta na pista`).toBe(false);
    }
  });

  it('o canto de amostra da grama (topo esquerdo) fica sem prédios nem equipamentos', () => {
    for (const { label, town } of CFGS) {
      const corner = { x: town.bounds.x * TILE, y: town.bounds.y * TILE, w: 4 * TILE, h: 4 * TILE };
      for (const b of town.buildings) expect(hit(corner, b), `${label} ${b.id}`).toBe(false);
      for (const f of town.facilities) expect(hit(corner, f), `${label} ${f.id}`).toBe(false);
    }
  });
});

describe('cidade densa: zonas e semente', () => {
  it('zonas não se sobrepõem e cada prédio está numa zona da sua vocação (exceto marcos)', () => {
    for (const { label, town } of CFGS) {
      const zs = town.zones.filter((z) => z.rect.w > 0 && z.rect.h > 0);
      for (let i = 0; i < zs.length; i++) for (let j = i + 1; j < zs.length; j++) expect(hit(px(zs[i].rect), px(zs[j].rect)), `${label} zonas ${i}/${j}`).toBe(false);
      const kinds = new Set(zs.map((z) => z.kind));
      for (const k of ['residential', 'commercial', 'civic', 'park']) expect(kinds.has(k as never), `${label} zona ${k}`).toBe(true);
      for (const b of town.buildings) {
        if (b.kind === 'tower' || b.kind === 'clock') continue;
        const cx = b.x + b.w / 2;
        const cy = b.base - 8;
        const z = zs.find((zz) => inside(px(zz.rect), cx, cy));
        expect(z, `${label} ${b.id} ${b.kind} sem zona`).toBeDefined();
        expect(z!.kind, `${label} ${b.id} ${b.kind}`).toBe(GROUP[b.kind]);
      }
    }
  });

  it('é determinístico (mesma entrada, mesmo layout) e sementes diferentes dão cidades diferentes', () => {
    const a = layoutExterior(3, true, true).town!;
    const b = layoutExterior(3, true, true).town!;
    expect(JSON.stringify([a.buildings, a.facilities, a.details])).toBe(JSON.stringify([b.buildings, b.facilities, b.details]));
    const c = layoutExterior(4, true, true).town!;
    expect(JSON.stringify(a.buildings.map((x) => [x.kind, x.x, x.y]))).not.toBe(JSON.stringify(c.buildings.map((x) => [x.kind, x.x, x.y])));
  });
});

describe('cidade densa: trânsito e NPC', () => {
  const town = layoutExterior(3, true, true).town!;

  it('tetos: ≤ 40 carros e ≤ 40 pessoas', () => {
    expect(MAX_CARS).toBeLessThanOrEqual(40);
    expect(WALKERS + JOGGERS + DOG_WALKERS + KIDS + VISITORS).toBeLessThanOrEqual(MAX_NPC);
    const tr = new Traffic(town, 7);
    expect(tr.walkers.length + tr.kids.length + tr.visitors.length).toBeLessThanOrEqual(MAX_NPC);
    expect(tr.walkers.some((w) => w.kind === 'jogger')).toBe(true);
    expect(tr.walkers.some((w) => w.kind === 'dog')).toBe(true);
    expect(tr.kids.length).toBeGreaterThan(0);
    expect(tr.visitors.length).toBeGreaterThan(0);
  });

  it('simulação longa: mistura de veículos, no máximo um caminhão de bombeiros, tetos respeitados', () => {
    const tr = new Traffic(town, 11);
    const seen = new Set<string>();
    let maxFire = 0;
    for (let i = 0, t = 0; i < 12000; i++, t += 50) {
      tr.update(t, 0.05);
      expect(tr.cars.length).toBeLessThanOrEqual(MAX_CARS);
      let fire = 0;
      for (const c of tr.cars) {
        seen.add(c.bus ? 'bus' : (c.kind ?? 'car'));
        if (c.kind === 'fire') fire++;
      }
      maxFire = Math.max(maxFire, fire);
    }
    for (const k of ['car', 'taxi', 'truck', 'bike']) expect(seen.has(k), k).toBe(true);
    expect(maxFire).toBeLessThanOrEqual(1);
  });

  it('crianças ficam no parquinho; clientes só aparecem diante das portas, fora das pistas', () => {
    const tr = new Traffic(town, 5);
    const roads = town.roads.map((r) => px(r.rect));
    const out = new Set<number>();
    for (let i = 0, t = 0; i < 4000; i++, t += 50) {
      tr.update(t, 0.05);
      for (const k of tr.kids) {
        expect(k.x).toBeGreaterThanOrEqual(k.rect.x - 1);
        expect(k.x).toBeLessThanOrEqual(k.rect.x + k.rect.w + 1);
        expect(k.y).toBeGreaterThanOrEqual(k.rect.y - 1);
        expect(k.y).toBeLessThanOrEqual(k.rect.y + k.rect.h + 1);
      }
      tr.visitors.forEach((v, idx) => {
        const p = tr.visitorPos(v, t);
        if (!p) return;
        out.add(idx);
        expect(Math.abs(p.x - v.door.x)).toBeLessThanOrEqual(30);
        expect(roads.some((r) => inside(r, p.x, p.y)), 'cliente na pista').toBe(false);
      });
    }
    expect(out.size).toBeGreaterThan(0);
  });

  it('corredores e quem leva o cachorro andam só em calçadas ou trilhas dos parques', () => {
    const tr = new Traffic(town, 9);
    const ok = (x: number, y: number) => town.sidewalks.some((s) => inside(px(s), x, y)) || town.park.paths.some((p) => inside(px(p), x, y)) || town.trails.some((t) => Math.abs(t.x0 - x) < 1 || Math.abs(t.y0 - y) < 1);
    for (const w of tr.walkers) {
      if (w.kind !== 'jogger' && w.kind !== 'dog') continue;
      for (let u = 0; u <= 1; u += 0.1) expect(ok(w.walk.x0 + (w.walk.x1 - w.walk.x0) * u, w.walk.y0 + (w.walk.y1 - w.walk.y0) * u)).toBe(true);
    }
  });
});

// Desenho da cidade (office.json core.city): o que é fixo vai para a camada base (cache) uma vez; carros,
// pedestres, semáforos, patos e o chafariz entram na ordenação por profundidade; luzes (janelas acesas,
// letreiros piscando, luz de aviso, faróis, pisca-pisca de Natal) vão por cima do mapa de luz.
import type { ArtModule } from '../../art/api';
import { TILE } from '../constants';
import {
  busSprite,
  duckSprite,
  paintBillboard,
  paintBuilding,
  paintBusStop,
  paintFountainBase,
  paintLaneDashes,
  paintParkingLines,
  paintPond,
  paintSign,
  paintTable,
  paintZebra,
  trafficLightSprite,
  verticalCar,
  walkerSprite,
} from '../../art/city/town';
import { bagSprite, dogSprite, kidSprite, sideVehicle, verticalVehicle } from '../../art/city/actors';
import { paintDetail, paintExtras, paintFacility, paintParked, paintWire, trainSprite } from '../../art/city/civic';
import { renderSeasonalProp } from '../../art/seasonal';
import type { SeasonalTheme } from '../api';
import { carSprite, glowSprite } from '../render/props';
import type { TownLayout } from './layout';
import { carPose, Traffic, walkerPos, type TownCar, type Walker } from './traffic';

export interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type TownEnt =
  | { k: 'car'; y: number; car: TownCar }
  | { k: 'walker'; y: number; w: Walker }
  | { k: 'light'; y: number; i: number }
  | { k: 'duck'; y: number; i: number }
  | { k: 'fountain'; y: number }
  | { k: 'xmas'; y: number }
  | { k: 'kid'; y: number; i: number }
  | { k: 'visitor'; y: number; i: number }
  | { k: 'fx'; y: number };

const T = (n: number) => n * TILE;
const DUCKS = 3;

export class TownRenderer {
  readonly traffic: Traffic;
  private ents: TownEnt[] = [];
  private lightEnts: TownEnt[];
  private duckEnts: TownEnt[];
  private fountainEnt: TownEnt;
  private xmasEnt: TownEnt;
  private fxEnt: TownEnt = { k: 'fx', y: 1e9 };
  private kidEnts: TownEnt[];
  private visitorEnts: TownEnt[];
  private view: View = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private xmasTree: HTMLCanvasElement | null = null;
  private signLit = new Map<string, HTMLCanvasElement>();

  constructor(readonly town: TownLayout) {
    this.traffic = new Traffic(town, town.bounds.w);
    this.lightEnts = town.lights.map((l, i) => ({ k: 'light', y: l.y, i }));
    this.duckEnts = Array.from({ length: DUCKS }, (_, i) => ({ k: 'duck' as const, y: 0, i }));
    this.fountainEnt = { k: 'fountain', y: town.park.fountain.y + 10 };
    const f = town.park.fountain;
    this.xmasEnt = { k: 'xmas', y: f.y - 20 };
    this.kidEnts = this.traffic.kids.map((_, i) => ({ k: 'kid' as const, y: 0, i }));
    this.visitorEnts = this.traffic.visitors.map((_, i) => ({ k: 'visitor' as const, y: 0, i }));
  }

  // =================================================================== camada base

  paintBase(art: ArtModule, ctx: CanvasRenderingContext2D, theme: SeasonalTheme): void {
    const t = this.town;
    const safe = (fn: () => void) => {
      try {
        fn();
      } catch {
        // arte incompleta não derruba a cidade
      }
    };
    for (const s of t.sidewalks) safe(() => art.drawFloor(ctx, 'sidewalk', T(s.x), T(s.y), T(s.w), T(s.h), { seed: s.x * 7 + s.y }));
    for (const p of t.park.paths) safe(() => art.drawFloor(ctx, 'sidewalk', T(p.x), T(p.y), T(p.w), T(p.h), { seed: 77 }));
    for (const r of t.roads) {
      const R = r.rect;
      safe(() => art.drawFloor(ctx, 'street', T(R.x), T(R.y), T(R.w), T(R.h), { seed: 13 }));
      paintLaneDashes(ctx, r.axis, T(R.x), T(R.y), T(R.w), T(R.h));
    }
    for (const it of t.intersections) {
      const R = it.rect;
      safe(() => art.drawFloor(ctx, 'street', T(R.x), T(R.y), T(R.w), T(R.h), { seed: 13 }));
      // zebras nas quatro bocas (só onde há rua)
      const onRoad = (px: number, py: number) => t.roads.some((r) => px >= T(r.rect.x) && px < T(r.rect.x + r.rect.w) && py >= T(r.rect.y) && py < T(r.rect.y + r.rect.h));
      const x = T(R.x);
      const y = T(R.y);
      const w = T(R.w);
      const h = T(R.h);
      if (onRoad(x - 12, y + h / 2)) paintZebra(ctx, x - 24, y, 24, h, 'h');
      if (onRoad(x + w + 12, y + h / 2)) paintZebra(ctx, x + w, y, 24, h, 'h');
      if (onRoad(x + w / 2, y - 12)) paintZebra(ctx, x, y - 24, w, 24, 'v');
      if (onRoad(x + w / 2, y + h + 12)) paintZebra(ctx, x, y + h, w, 24, 'v');
    }
    // estacionamento
    const pk = t.parking.rect;
    safe(() => art.drawFloor(ctx, 'street', T(pk.x), T(pk.y), T(pk.w), T(pk.h), { seed: 41 }));
    paintParkingLines(ctx, T(pk.x), T(pk.y), T(pk.w), T(pk.h));
    for (const c of t.parking.cars) {
      const s = carSprite(c.variant, c.flip);
      ctx.drawImage(s.canvas, Math.round(c.x - s.ax), Math.round(c.y - s.ay));
    }
    paintPond(ctx, t.park.pond);
    paintFountainBase(ctx, t.park.fountain.x, t.park.fountain.y);
    paintBusStop(ctx, t.busStop.x, t.busStop.y);
    for (const tb of t.tables) paintTable(ctx, tb.x, tb.y, tb.seed);
    const xmas = theme === 'christmas';
    // tudo o que tem profundidade (prédios, equipamentos, árvores, postes...) em ordem de y, uma vez só
    const items: { y: number; draw: () => void }[] = [];
    for (const b of t.buildings)
      items.push({
        y: b.base,
        draw: () => {
          paintBuilding(ctx, b, xmas);
          paintExtras(ctx, b, xmas);
        },
      });
    for (const fc of [...t.facilities, ...(t.campusFacilities ?? [])]) items.push({ y: fc.y + fc.h, draw: () => paintFacility(ctx, fc) });
    for (const d of t.details) items.push({ y: d.y, draw: () => paintDetail(ctx, d) });
    for (const v of t.parked) items.push({ y: v.y, draw: () => paintParked(ctx, v) });
    items.sort((a, b2) => a.y - b2.y);
    for (const it of items) safe(it.draw);
    for (const w of t.wires) paintWire(ctx, w);
    paintBillboard(ctx, t.billboard);
  }

  // =================================================================== simulação + entidades

  update(now: number, dt: number): void {
    this.traffic.update(now, dt);
  }

  /** Entidades visíveis da cidade (ordenadas pelo renderer junto com o resto). */
  entities(view: View, theme: SeasonalTheme, now: number): TownEnt[] {
    const out = this.ents;
    out.length = 0;
    this.view = view;
    const vis = (x: number, y: number, m: number) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
    for (const car of this.traffic.cars) {
      const p = carPose(car);
      const cy = p.dy !== 0 ? p.y - p.dy * (car.len / 2) + 15 : p.y;
      if (!vis(p.x, cy, 70)) continue;
      out.push({ k: 'car', y: cy, car });
    }
    for (const w of this.traffic.walkers) {
      const p = walkerPos(w);
      if (vis(p.x, p.y, 20)) out.push({ k: 'walker', y: p.y, w });
    }
    for (const e of this.lightEnts) {
      const l = this.town.lights[(e as { i: number }).i];
      if (vis(l.x, l.y, 40)) out.push(e);
    }
    this.traffic.kids.forEach((k, i) => {
      if (!vis(k.x, k.y, 20)) return;
      const e = this.kidEnts[i];
      e.y = k.y;
      out.push(e);
    });
    this.traffic.visitors.forEach((v, i) => {
      const p = this.traffic.visitorPos(v, now);
      if (!p || !vis(p.x, p.y, 20)) return;
      const e = this.visitorEnts[i];
      e.y = p.y;
      out.push(e);
    });
    out.push(this.fxEnt);
    const f = this.town.park.fountain;
    if (vis(f.x, f.y, 60)) out.push(this.fountainEnt);
    if (theme === 'christmas' && vis(f.x, f.y, 80)) out.push(this.xmasEnt);
    const pond = this.town.park.pond;
    if (vis(pond.x + pond.w / 2, pond.y + pond.h / 2, pond.w)) {
      for (const d of this.duckEnts) {
        const pos = this.duckPos((d as { i: number }).i, now);
        d.y = pos.y;
        out.push(d);
      }
    }
    return out;
  }

  /** Giroflex piscando (veículo em movimento). */
  private siren(ctx: CanvasRenderingContext2D, x: number, y: number, now: number, kind: 'fire' | 'police'): void {
    const a = Math.floor(now / 220) % 2 === 0;
    ctx.fillStyle = kind === 'fire' ? (a ? '#ff3a2a' : '#ffffff') : a ? '#3f7fd8' : '#ff3a2a';
    ctx.fillRect(Math.round(x - 5), Math.round(y), 4, 3);
    ctx.fillStyle = kind === 'fire' ? (a ? '#ffffff' : '#ff3a2a') : a ? '#ff3a2a' : '#3f7fd8';
    ctx.fillRect(Math.round(x + 1), Math.round(y), 4, 3);
  }

  /** Bandeiras ao vento, fumaça das chaminés (Natal), poste do barbeiro, trem e brilho da piscina. */
  private drawFx(ctx: CanvasRenderingContext2D, now: number, theme: SeasonalTheme): void {
    const v = this.view;
    const fx = this.town.fx;
    const vis = (x: number, y: number, m: number) => x > v.x0 - m && x < v.x1 + m && y > v.y0 - m && y < v.y1 + m;
    for (const fl of fx.flags) {
      if (!vis(fl.x, fl.y, 24)) continue;
      for (let i = 0; i < 9; i++) {
        const yy = fl.y + Math.round(Math.sin(now / 260 + i * 0.7) * 1.3);
        ctx.fillStyle = fl.color;
        ctx.fillRect(fl.x + 2 + i, yy, 1, 6);
        if (i % 3 === 1) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(fl.x + 2 + i, yy, 1, 2);
        }
      }
    }
    if (theme === 'christmas') {
      ctx.fillStyle = '#eef2f8';
      fx.smoke.forEach((c, idx) => {
        if (!vis(c.x, c.y, 40)) return;
        for (let i = 0; i < 4; i++) {
          const ph = (((now / 2400 + idx * 0.37 + i / 4) % 1) + 1) % 1;
          ctx.globalAlpha = 0.55 * (1 - ph);
          const sz = 2 + Math.round(ph * 3);
          ctx.fillRect(Math.round(c.x + Math.sin(ph * 6 + idx) * 2 + ph * 5), Math.round(c.y - ph * 24), sz, sz);
        }
        ctx.globalAlpha = 1;
      });
    }
    const shift = Math.floor(now / 140);
    for (const b of fx.barber) {
      if (!vis(b.x, b.y, 24)) continue;
      for (let yy = 0; yy < 19; yy++) {
        const k = (yy + shift) % 8;
        ctx.fillStyle = k < 3 ? '#d63a3a' : k < 4 ? '#f4f4ee' : k < 7 ? '#3f6fd0' : '#f4f4ee';
        ctx.fillRect(b.x, b.y - 19 + yy, 4, 1);
      }
    }
    for (const tr of fx.trains) {
      if (!vis((tr.x0 + tr.x1) / 2, tr.y, 480)) continue;
      const u = (now / 1000) % 36;
      const ease = (p: number) => p * p * (3 - 2 * p);
      const t = u < 12 ? ease(u / 12) : u < 18 ? 1 : u < 30 ? 1 - ease((u - 18) / 12) : 0;
      ctx.drawImage(trainSprite(), Math.round(tr.x0 + (tr.x1 - tr.x0) * t), tr.y - 18);
    }
    for (const p of fx.pools) {
      if (!vis(p.x + p.w / 2, p.y + p.h / 2, 120)) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 0; i < 7; i++) {
        const sx = p.x + ((i * 37 + now / 90) % Math.max(10, p.w - 3));
        const sy = p.y + ((i * 13 + Math.floor(now / 700)) % Math.max(4, p.h - 2));
        ctx.fillRect(Math.round(sx), Math.round(sy), 2, 1);
      }
    }
  }

  private duckPos(i: number, now: number): { x: number; y: number; left: boolean } {
    const p = this.town.park.pond;
    const a = now / (9000 + i * 2300) + i * 2.1;
    const rx = Math.max(4, p.w / 2 - 14);
    const ry = Math.max(2, p.h / 2 - 10);
    return { x: p.x + p.w / 2 + Math.cos(a) * rx, y: p.y + p.h / 2 + Math.sin(a) * ry + 3, left: Math.sin(a) > 0 };
  }

  drawEnt(ctx: CanvasRenderingContext2D, e: TownEnt, now: number, theme: SeasonalTheme): void {
    switch (e.k) {
      case 'car': {
        const c = e.car;
        const p = carPose(c);
        const kind = c.kind ?? 'car';
        if (p.dy !== 0) {
          const cy = p.y - p.dy * (c.len / 2);
          if (kind === 'car') {
            ctx.drawImage(verticalCar(c.variant, p.dy > 0), Math.round(p.x - 9), Math.round(cy - 16));
          } else {
            const img = verticalVehicle(kind, c.variant, p.dy > 0);
            ctx.drawImage(img, Math.round(p.x - img.width / 2), Math.round(cy - img.height / 2));
            if (kind === 'fire') this.siren(ctx, p.x, cy - img.height / 2 + 14, now, 'fire');
          }
        } else if (c.bus) {
          const img = busSprite(p.dx < 0);
          ctx.drawImage(img, Math.round(p.x - p.dx * 30 - 30), Math.round(p.y - 23));
        } else {
          const s = sideVehicle(kind, c.variant, p.dx < 0);
          const cx = p.x - p.dx * (c.len / 2);
          ctx.drawImage(s.canvas, Math.round(cx - s.ax), Math.round(p.y - s.ay));
          if (kind === 'fire') this.siren(ctx, cx, p.y - s.ay + 2, now, 'fire');
        }
        break;
      }
      case 'walker': {
        const w = e.w;
        const p = walkerPos(w);
        const moving = now >= w.pauseUntil;
        const stride = w.kind === 'jogger' ? 3 : 5;
        const fr = moving ? Math.floor(w.step / stride) : 0;
        const img = walkerSprite(w.look, fr, theme === 'christmas');
        const bob = moving && fr % 2 ? 1 : 0;
        if (w.kind === 'dog') {
          // o cachorro vai à frente, na direção do passeio
          const sx = Math.sign(w.walk.x1 - w.walk.x0) * w.dir;
          const sy = Math.sign(w.walk.y1 - w.walk.y0) * w.dir;
          const dx = sx * 14;
          const dy = sy * 14 + 1;
          const left = sx < 0 || (sx === 0 && w.look % 2 === 0);
          ctx.drawImage(dogSprite(moving ? Math.floor(w.step / 4) : 0, left, w.look), Math.round(p.x + dx - 5), Math.round(p.y + dy - 7));
          ctx.fillStyle = '#c0392b';
          ctx.fillRect(Math.round(p.x + dx / 2), Math.round(p.y - 5 + dy / 2), 1, 1);
        }
        ctx.drawImage(img, Math.round(p.x - 4), Math.round(p.y - 15 - bob));
        if (w.bag) ctx.drawImage(bagSprite(), Math.round(p.x + 3), Math.round(p.y - 8 - bob));
        break;
      }
      case 'kid': {
        const k = this.traffic.kids[e.i];
        const moving = now >= k.pauseUntil;
        const img = kidSprite(k.look, moving ? Math.floor(k.step / 4) : Math.floor(now / 350));
        ctx.drawImage(img, Math.round(k.x - 4), Math.round(k.y - 13 - (moving ? 0 : Math.floor(now / 350 + k.look) % 2)));
        break;
      }
      case 'visitor': {
        const v = this.traffic.visitors[e.i];
        const p = this.traffic.visitorPos(v, now);
        if (!p) break;
        const u = Math.max(0, Math.min(1, (now - v.since) / Math.max(1, v.until - v.since)));
        ctx.globalAlpha = v.state === 1 ? Math.min(1, u * 5) : v.state === 3 ? Math.min(1, (1 - u) * 5) : 1;
        ctx.drawImage(walkerSprite(v.look, v.state === 2 ? 0 : p.step, theme === 'christmas'), Math.round(p.x - 4), Math.round(p.y - 15));
        if (v.bag && v.state !== 1) ctx.drawImage(bagSprite(), Math.round(p.x + 3), Math.round(p.y - 8));
        ctx.globalAlpha = 1;
        break;
      }
      case 'fx': {
        this.drawFx(ctx, now, theme);
        break;
      }
      case 'light': {
        const l = this.town.lights[e.i];
        const st = this.traffic.signal(l.iid, l.axis, now);
        ctx.drawImage(trafficLightSprite(st), l.x - 4, l.y - 31);
        break;
      }
      case 'duck': {
        const d = this.duckPos(e.i, now);
        ctx.drawImage(duckSprite(Math.floor(now / 600 + e.i) % 2, d.left), Math.round(d.x - 4), Math.round(d.y - 5));
        break;
      }
      case 'fountain': {
        // jatos de água subindo e caindo
        const f = this.town.park.fountain;
        ctx.fillStyle = 'rgba(210,236,255,0.9)';
        for (let i = 0; i < 10; i++) {
          const ph = ((now / 900 + i / 10) % 1 + 1) % 1;
          const side = i % 2 ? 1 : -1;
          const dx = side * ph * (6 + (i % 3) * 2);
          const dy = -18 + ph * ph * 18 - Math.sin(ph * Math.PI) * 8;
          ctx.fillRect(Math.round(f.x + dx), Math.round(f.y - 4 + dy), 1, 2);
        }
        ctx.fillRect(f.x - 1, f.y - 22, 2, 8);
        break;
      }
      case 'xmas': {
        if (!this.xmasTree) {
          try {
            const { buf } = renderSeasonalProp('tree');
            const c = document.createElement('canvas');
            c.width = buf.w;
            c.height = buf.h;
            c.getContext('2d')?.putImageData(new ImageData(buf.data, buf.w, buf.h), 0, 0);
            this.xmasTree = c;
          } catch {
            return;
          }
        }
        const f = this.town.park.fountain;
        ctx.drawImage(this.xmasTree, f.x + 26, f.y - 80, 40, 64);
        break;
      }
    }
  }

  // =================================================================== luzes por cima do mapa de luz

  /** `night` 0..1, `hour` decimal. Desenhado depois da iluminação (brilha no escuro). */
  drawGlow(ctx: CanvasRenderingContext2D, view: View, now: number, night: number, hour: number, theme: SeasonalTheme): void {
    const t = this.town;
    const vis = (x: number, y: number, w: number, h: number) => x < view.x1 && x + w > view.x0 && y < view.y1 && y + h > view.y0;
    ctx.save();
    // janelas acesas (cada uma apaga na sua hora, de madrugada)
    if (night > 0.15) {
      const h = hour < 6 ? hour + 24 : hour;
      ctx.globalAlpha = Math.min(1, (night - 0.15) * 1.6);
      for (const b of t.buildings) {
        if (!vis(b.x, b.y, b.w, b.h)) continue;
        for (const w of b.windows) {
          if (!w.lit || h > w.offAt) continue;
          ctx.fillStyle = '#ffd98a';
          ctx.fillRect(w.x, w.y, w.w, w.h);
          ctx.fillStyle = '#fff1c4';
          ctx.fillRect(w.x, w.y, w.w, 2);
        }
      }
      ctx.globalAlpha = 1;
    }
    // letreiros: piscam o tempo todo (mais fortes à noite)
    const blink = Math.floor(now / 700) % 2 === 0;
    for (const b of t.buildings) {
      const s = b.sign;
      if (!s || !vis(s.x - 4, s.y - 4, s.w + 8, s.h + 8)) continue;
      const lit = blink || b.kind === 'store';
      if (!lit) continue;
      let c = this.signLit.get(b.id);
      if (!c) {
        c = document.createElement('canvas');
        c.width = s.w + 4;
        c.height = s.h + 4;
        const sctx = c.getContext('2d');
        if (sctx) {
          sctx.translate(2 - s.x, 2 - s.y);
          paintSign(sctx, s, true);
        }
        this.signLit.set(b.id, c);
      }
      ctx.drawImage(c, s.x - 2, s.y - 2);
      if (night > 0.2) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * night;
        ctx.drawImage(glowSprite('#ffcf6a', 64), s.x - 10, s.y - 14, s.w + 20, s.h + 28);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // outdoor iluminado à noite
    const bb = t.billboard;
    if (night > 0.2 && vis(bb.x - 10, bb.y - 10, bb.w + 20, bb.h + 20)) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4 * night;
      ctx.drawImage(glowSprite('#fff1c4', 64), bb.x - 12, bb.y - 10, bb.w + 24, bb.h + 30);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // luz de aviso vermelha no topo da torre (pisca sempre) + ponteiros do relógio
    for (const b of t.buildings) {
      if (b.kind === 'tower' && vis(b.x - 10, b.y - 30, b.w + 20, 40)) {
        const on = Math.floor(now / 900) % 2 === 0;
        const bx = b.x + b.w - 7;
        const by = b.y - 20;
        ctx.fillStyle = on ? '#ff3a2a' : '#7a2a26';
        ctx.fillRect(bx - 1, by, 4, 3);
        if (on) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.5 + 0.4 * night;
          ctx.drawImage(glowSprite('#ff3a2a', 32), bx - 11, by - 11, 24, 24);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
      } else if (b.kind === 'clock' && vis(b.x, b.y, b.w, b.h)) {
        const cx = Math.round(b.x + b.w / 2);
        const cy = b.y + b.roofH + 14;
        const hh = (hour % 12) / 12;
        const mm = hour % 1;
        ctx.fillStyle = '#2e3648';
        for (const [ang, len] of [
          [hh * Math.PI * 2, 3.5],
          [mm * Math.PI * 2, 5],
        ] as const) {
          for (let k = 0; k <= len; k += 0.5) ctx.fillRect(Math.round(cx + Math.sin(ang) * k), Math.round(cy - Math.cos(ang) * k), 1, 1);
        }
        if (night > 0.2) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.35 * night;
          ctx.drawImage(glowSprite('#fff1c4', 32), cx - 12, cy - 12, 24, 24);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
      }
    }
    // semáforos: a lente acesa brilha
    if (night > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      for (const l of t.lights) {
        if (!vis(l.x - 10, l.y - 40, 20, 40)) continue;
        const st = this.traffic.signal(l.iid, l.axis, now);
        const ly = l.y - 31 + (st === 'r' ? 2 : st === 'y' ? 6 : 10);
        ctx.globalAlpha = 0.7 * night;
        ctx.drawImage(glowSprite(st === 'r' ? '#ff4a3a' : st === 'y' ? '#ffc23a' : '#4ae06a', 16), l.x - 8, ly - 8, 16, 16);
      }
      // faróis
      const beam = glowSprite('#fff1c4', 64);
      for (const c of this.traffic.cars) {
        const p = carPose(c);
        if (!vis(p.x - 60, p.y - 60, 120, 120)) continue;
        ctx.globalAlpha = 0.5 * night;
        if (p.dy !== 0) ctx.drawImage(beam, Math.round(p.x - 10), Math.round(p.dy > 0 ? p.y + 14 : p.y - 46), 20, 34);
        else ctx.drawImage(beam, Math.round(p.dx > 0 ? p.x : p.x - 40), Math.round(p.y - 14), 40, 14);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // giroflex dos bombeiros/polícia parados, neon do restaurante/cinema e refletores
    const sw = Math.floor(now / 250) % 2 === 0;
    for (const sr of t.fx.sirens) {
      if (!vis(sr.x - 20, sr.y - 20, 40, 30)) continue;
      const c1 = sr.kind === 'fire' ? '#ff3a2a' : '#3f7fd8';
      const c2 = sr.kind === 'fire' ? '#ffd0c8' : '#ff3a2a';
      ctx.fillStyle = sw ? c1 : '#2a2f3a';
      ctx.fillRect(sr.x - 6, sr.y - 4, 5, 3);
      ctx.fillStyle = sw ? '#2a2f3a' : c2;
      ctx.fillRect(sr.x + 1, sr.y - 4, 5, 3);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + 0.3 * night;
      ctx.drawImage(glowSprite(sw ? c1 : c2, 32), sr.x + (sw ? -14 : -2), sr.y - 14, 24, 24);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (night > 0.2) {
      ctx.globalCompositeOperation = 'lighter';
      for (const g of t.fx.glows) {
        if (!vis(g.x - g.size, g.y - g.size, g.size * 2, g.size * 2)) continue;
        ctx.globalAlpha = 0.38 * night;
        ctx.drawImage(glowSprite(g.color, 64), g.x - g.size / 2, g.y - g.size / 2, g.size, g.size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      for (const b of t.buildings) {
        if (!b.neon || !b.sign || !vis(b.x, b.y, b.w, b.h)) continue;
        if (Math.floor(now / 380 + b.seed) % 9 === 0) continue; // falha do neon
        const s = b.sign;
        ctx.globalAlpha = Math.min(1, night * 1.4);
        ctx.fillStyle = b.neon;
        ctx.fillRect(s.x - 3, s.y - 3, s.w + 6, 1);
        ctx.fillRect(s.x - 3, s.y + s.h + 2, s.w + 6, 1);
        ctx.fillRect(s.x - 3, s.y - 3, 1, s.h + 6);
        ctx.fillRect(s.x + s.w + 2, s.y - 3, 1, s.h + 6);
        if (b.kind === 'restaurant') {
          ctx.fillRect(b.x + 4, b.base - 30, 2, 24);
          ctx.fillRect(b.x + b.w - 6, b.base - 30, 2, 24);
        } else {
          ctx.fillStyle = '#ffe08a';
          for (let xx = b.x + 3; xx < b.x + b.w - 3; xx += 5) if ((xx / 5 + Math.floor(now / 300)) % 2 === 0) ctx.fillRect(xx, b.base - b.groundH - 4, 2, 2);
        }
        ctx.globalAlpha = 1;
      }
    }
    // Natal: pisca-pisca nos beirais das casas (à noite mais forte)
    if (theme === 'christmas') {
      const colors = ['#ff4a4a', '#4ae06a', '#ffd84a', '#5ab0ff'];
      const step = Math.floor(now / 500);
      ctx.globalAlpha = 0.55 + 0.45 * night;
      for (const b of t.buildings) {
        if (b.kind === 'tower' || !vis(b.x, b.y, b.w, b.h)) continue;
        const ey = b.y + b.roofH - 1;
        for (let x = b.x + 2, i = 0; x < b.x + b.w - 1; x += 4, i++) {
          ctx.fillStyle = colors[(i + step) % colors.length];
          ctx.fillRect(x, ey, 2, 2);
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

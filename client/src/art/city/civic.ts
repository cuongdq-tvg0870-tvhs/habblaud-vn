// Pixel art dos serviços, equipamentos e detalhes de rua da cidade (core.city): decoração por tipo de prédio,
// estádio, piscina, feira, posto, trilhos, jardins, árvores de várias espécies, postes e fios.
// Tudo é desenhado UMA vez na camada base (fillRect nítido); os efeitos animados ficam em town/render.ts.
import { mulberry32 } from '../../../../shared/hash';
import type { Facility, ParkedVehicle, TownBuilding, TownDetail } from '../../world/town/layout';
import { pixelText } from '../pixelfont';
import { sideVehicle } from './actors';
import { OUTLINE, paintBusStop, shade } from './town';

type Ctx = CanvasRenderingContext2D;
const rect = (ctx: Ctx, x: number, y: number, w: number, h: number, c: string) => {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
/** Elipse preenchida (px). */
function ell(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, c: string): void {
  ctx.fillStyle = c;
  for (let yy = -ry; yy <= ry; yy++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (yy * yy) / (ry * ry || 1))));
    ctx.fillRect(Math.round(cx - half), Math.round(cy + yy), half * 2, 1);
  }
}

// ----------------------------------------------------------------------------- extras por prédio

/** Decoração própria de cada tipo de prédio (depois do desenho genérico de paintBuilding). */
export function paintExtras(ctx: Ctx, b: TownBuilding, christmas: boolean): void {
  const { x, w, base } = b;
  const fy = b.y + b.roofH;
  const cx = Math.round(x + w / 2);
  const d = b.door;
  const rng = mulberry32(b.seed ^ 0x9e37);
  switch (b.kind) {
    case 'hospital': {
      rect(ctx, cx - 11, b.y - 13, 22, 15, OUTLINE);
      rect(ctx, cx - 10, b.y - 12, 20, 13, '#f8f8f8');
      rect(ctx, cx - 2, b.y - 11, 4, 11, '#d63a3a');
      rect(ctx, cx - 5, b.y - 8, 10, 4, '#d63a3a');
      rect(ctx, x + 1, fy + 1, w - 2, 3, '#d9534a');
      rect(ctx, x + 1, base - b.groundH - 22 * 0 - 1, w - 2, 1, '#d9534a');
      break;
    }
    case 'school': {
      rect(ctx, x + 8, b.y - 27, 3, 29, OUTLINE);
      rect(ctx, x + 9, b.y - 26, 1, 28, '#c9ccd2');
      const cols = ['#e04a3a', '#f2b33d', '#4a8a4a', '#3f7fd8'];
      for (let i = 0; i < Math.floor((w - 8) / 8); i++) rect(ctx, x + 5 + i * 8, fy + 3, 6, 4, cols[i % 4]);
      break;
    }
    case 'fire': {
      const doorsL = d.x - 6 - (x + 6);
      for (const gx of [x + 6, d.x + d.w + 6]) {
        const gw = gx === x + 6 ? doorsL : x + w - 6 - gx;
        if (gw < 10) continue;
        rect(ctx, gx - 1, base - 23, gw + 2, 23, OUTLINE);
        rect(ctx, gx, base - 22, gw, 22, '#b8c0cc');
        ctx.fillStyle = '#8a94a4';
        for (let yy = base - 21; yy < base - 2; yy += 3) ctx.fillRect(gx, yy, gw, 1);
        rect(ctx, gx, base - 22, gw, 2, '#d03a30');
      }
      rect(ctx, x + 1, fy + 1, w - 2, 3, '#d03a30');
      rect(ctx, cx - 6, b.y - 3, 12, 4, '#596273');
      break;
    }
    case 'police': {
      rect(ctx, x + 1, fy + 1, w - 2, 4, '#1f3f8f');
      rect(ctx, x + 1, fy + 5, w - 2, 1, '#f4f4ee');
      rect(ctx, cx - 1, fy + 12, 3, 9, '#e8c030');
      rect(ctx, cx - 4, fy + 15, 9, 3, '#e8c030');
      rect(ctx, cx - 8, b.y - 3, 16, 4, '#596273');
      break;
    }
    case 'post': {
      rect(ctx, x + 1, fy + 1, w - 2, 3, '#c03a3a');
      rect(ctx, d.x + d.w + 9, base - 16, 9, 16, OUTLINE);
      rect(ctx, d.x + d.w + 10, base - 15, 7, 14, '#c03a3a');
      rect(ctx, d.x + d.w + 11, base - 13, 5, 1, '#1f1f24');
      rect(ctx, d.x + d.w + 11, base - 9, 5, 3, '#f4f4ee');
      rect(ctx, x + 8, base - 28, 3, 1, '#e8c030');
      break;
    }
    case 'bank': {
      for (const px of [x + 4, d.x - 7, d.x + d.w + 4, x + w - 7]) {
        rect(ctx, px, base - b.groundH + 10, 3, b.groundH - 12, '#f4f0e4');
        rect(ctx, px - 1, base - 4, 5, 2, '#bdb4a0');
      }
      const ax = x + w - 17;
      rect(ctx, ax, base - 19, 11, 18, OUTLINE);
      rect(ctx, ax + 1, base - 18, 9, 16, '#3a7a5a');
      rect(ctx, ax + 2, base - 16, 7, 5, '#9ee0b0');
      rect(ctx, ax + 3, base - 9, 5, 2, '#d9dde4');
      pixelText(ctx, 'atm', ax - 1, base - 25, '#2f8f4a');
      break;
    }
    case 'supermarket': {
      for (const ax of [x + 14, x + w - 34]) {
        rect(ctx, ax, b.y - 7, 20, 8, OUTLINE);
        rect(ctx, ax + 1, b.y - 6, 18, 6, '#9aa3b5');
        rect(ctx, ax + 3, b.y - 4, 5, 2, '#596273');
      }
      for (let i = 0; i < 5; i++) {
        rect(ctx, x + 8 + i * 5, base - 6, 4, 5, ['#d9534a', '#f2b33d', '#4a8a4a', '#3f7fd8', '#d9534a'][i]);
      }
      // carrinhos
      for (const cx2 of [d.x - 20, d.x + d.w + 12]) {
        rect(ctx, cx2, base - 7, 9, 5, OUTLINE);
        rect(ctx, cx2 + 1, base - 6, 7, 3, '#c9ccd2');
        rect(ctx, cx2 + 1, base - 2, 2, 2, OUTLINE);
        rect(ctx, cx2 + 6, base - 2, 2, 2, OUTLINE);
      }
      break;
    }
    case 'restaurant': {
      const dim = shade(b.neon ?? '#ff4fb0', -0.45);
      if (b.sign) {
        const s = b.sign;
        rect(ctx, s.x - 3, s.y - 3, s.w + 6, 1, dim);
        rect(ctx, s.x - 3, s.y + s.h + 2, s.w + 6, 1, dim);
        rect(ctx, s.x - 3, s.y - 3, 1, s.h + 6, dim);
        rect(ctx, s.x + s.w + 2, s.y - 3, 1, s.h + 6, dim);
      }
      rect(ctx, x + 4, base - 30, 2, 24, dim);
      rect(ctx, x + w - 6, base - 30, 2, 24, dim);
      break;
    }
    case 'cinema': {
      const cols = ['#c0392b', '#2f6f8f', '#8a5ac8', '#d9a64a', '#3a8a5a'];
      for (const px of [x + 7, x + 25, x + w - 23, x + w - 41]) {
        if (px + 14 > d.x - 2 && px < d.x + d.w + 2) continue;
        const c = cols[Math.floor(rng() * cols.length)];
        rect(ctx, px - 1, base - 26, 16, 22, OUTLINE);
        rect(ctx, px, base - 25, 14, 20, c);
        rect(ctx, px + 3, base - 22, 8, 7, shade(c, 0.35));
        rect(ctx, px + 5, base - 20, 4, 4, shade(c, -0.4));
        rect(ctx, px + 2, base - 10, 10, 2, '#f4f4ee');
        rect(ctx, px + 4, base - 7, 6, 1, '#f4f4ee');
      }
      ctx.fillStyle = '#ffe08a';
      for (let xx = x + 3; xx < x + w - 3; xx += 5) ctx.fillRect(xx, base - b.groundH - 4, 2, 2);
      break;
    }
    case 'library': {
      for (const dx of [-15, -10, d.w + 7, d.w + 12]) {
        rect(ctx, d.x + dx, base - b.groundH + 10, 3, b.groundH - 12, '#f0e8d4');
      }
      rect(ctx, d.x - 18, base - 3, d.w + 36, 3, '#bdb4a0');
      rect(ctx, cx - 5, b.y + 6, 4, 5, '#3f7fd8');
      rect(ctx, cx + 1, b.y + 6, 4, 5, '#d9534a');
      break;
    }
    case 'station': {
      rect(ctx, cx - 5, b.y + 1, 11, 11, OUTLINE);
      rect(ctx, cx - 4, b.y + 2, 9, 9, '#fbf6e6');
      rect(ctx, cx, b.y + 3, 1, 4, '#2e3648');
      rect(ctx, cx, b.y + 6, 3, 1, '#2e3648');
      rect(ctx, x - 4, base - b.groundH - 2, w + 8, 3, OUTLINE);
      rect(ctx, x - 3, base - b.groundH - 1, w + 6, 1, '#3a5f86');
      break;
    }
    case 'florist': {
      const cols = ['#e86aa6', '#f2c230', '#d9534a', '#8a5ac8', '#f2f2ee'];
      for (let i = 0; i < 3; i++) {
        for (const bx of [x + 4 + i * 7, x + w - 25 + i * 7]) {
          if (bx + 6 > d.x - 2 && bx < d.x + d.w + 2) continue;
          rect(ctx, bx, base - 5, 6, 5, '#8a6a4a');
          rect(ctx, bx, base - 9, 6, 4, cols[(i + bx) % cols.length]);
          rect(ctx, bx + 2, base - 10, 2, 2, '#4f9a4a');
        }
      }
      break;
    }
    case 'barber': {
      const px = d.x - 9;
      rect(ctx, px - 1, base - 21, 6, 2, OUTLINE);
      rect(ctx, px, base - 19, 4, 19, '#f4f4ee');
      rect(ctx, px - 1, base - 1, 6, 1, OUTLINE);
      break;
    }
    case 'villa': {
      if (b.yard && b.garage) paintVillaYard(ctx, b);
      break;
    }
    case 'townhouse': {
      const cols = ['#e86aa6', '#f2c230', '#d9534a', '#8a5ac8'];
      for (const wn of b.windows) {
        if (wn.w > 10 || wn.y > base - 30) continue;
        rect(ctx, wn.x - 1, wn.y + wn.h + 1, wn.w + 2, 2, '#8a5a3c');
        for (let i = 0; i < wn.w; i += 2) rect(ctx, wn.x + i, wn.y + wn.h, 1, 1, cols[(i + b.style) % cols.length]);
      }
      break;
    }
    case 'apartment': {
      for (const wn of b.windows) if (wn.y < base - 30 && rng() < 0.22) rect(ctx, wn.x - 3, wn.y + wn.h - 3, 5, 3, '#e8ecf0');
      rect(ctx, x + 6, b.y - 9, 11, 10, OUTLINE);
      rect(ctx, x + 7, b.y - 8, 9, 8, '#8c96a8');
      rect(ctx, x + w - 14, b.y - 4, 9, 5, '#9aa3b5');
      rect(ctx, d.x - 5, d.y - 6, d.w + 10, 3, '#c9503a');
      rect(ctx, d.x - 5, d.y - 6, d.w + 10, 1, shade('#c9503a', 0.3));
      break;
    }
    case 'tilehouse':
    case 'house':
      break;
    default:
      break;
  }
  if (christmas && b.kind === 'villa' && b.yard) rect(ctx, b.yard.x + 4, b.yard.y + 4, 3, 3, '#d63a3a');
}

function paintVillaYard(ctx: Ctx, b: TownBuilding): void {
  const y = b.yard!;
  const g = b.garage!;
  const d = b.door;
  rect(ctx, y.x, y.y, y.w, y.h, '#6fb85a');
  for (let yy = y.y + 3; yy < y.y + y.h - 2; yy += 6) rect(ctx, y.x + 2, yy, y.w - 4, 2, '#7fc86a');
  // calçada até a porta e entrada de carro
  rect(ctx, d.x - 1, b.base, d.w + 2, y.h, '#d9cfb8');
  rect(ctx, g.x, b.base, g.w, y.h, '#a9a9a0');
  // garagem aberta com carro
  rect(ctx, g.x - 1, g.y - 1, g.w + 2, g.h + 1, OUTLINE);
  rect(ctx, g.x, g.y, g.w, g.h, '#2a2f3a');
  const car = ['#d9534a', '#3f7fd8', '#f2f2ee', '#2fb3a3'][b.style % 4];
  rect(ctx, g.x + 5, g.y + 9, g.w - 10, 8, OUTLINE);
  rect(ctx, g.x + 6, g.y + 10, g.w - 12, 6, car);
  rect(ctx, g.x + 10, g.y + 6, g.w - 20, 5, OUTLINE);
  rect(ctx, g.x + 11, g.y + 7, g.w - 22, 3, '#3a5f86');
  rect(ctx, g.x + 6, g.y + 17, 4, 3, OUTLINE);
  rect(ctx, g.x + g.w - 10, g.y + 17, 4, 3, OUTLINE);
  rect(ctx, g.x, g.y, g.w, 4, '#c9ccd2'); // porta enrolada
  ctx.fillStyle = '#9aa3b5';
  ctx.fillRect(g.x, g.y + 1, g.w, 1);
  ctx.fillRect(g.x, g.y + 3, g.w, 1);
  // cerca branca (com vão para o portão da porta e da garagem)
  const fy = y.y + y.h - 9;
  const gap = (xx: number) => (xx >= d.x - 2 && xx <= d.x + d.w + 2) || (xx >= g.x && xx <= g.x + g.w);
  for (let xx = y.x; xx < y.x + y.w; xx += 3) if (!gap(xx)) rect(ctx, xx, fy, 1, 9, '#f4f4ee');
  for (let xx = y.x; xx < y.x + y.w; xx++) if (!gap(xx)) rect(ctx, xx, fy + 2, 1, 1, '#d9d9d0');
  for (const sx of [y.x, y.x + y.w - 1]) rect(ctx, sx, y.y + 6, 1, y.h - 6, '#f4f4ee');
  rect(ctx, y.x, y.y + 6, 1, 1, OUTLINE);
  // arbustinho
  ell(ctx, y.x + 8, y.y + 14, 5, 3, '#4f9a4a');
  ell(ctx, y.x + 8, y.y + 13, 3, 2, '#6fba5c');
}

// ----------------------------------------------------------------------------- veículos estacionados

export function paintParked(ctx: Ctx, v: ParkedVehicle): void {
  const kind = v.kind === 'firetruck' ? 'fire' : v.kind;
  const s = sideVehicle(kind, v.variant, v.flip);
  ctx.drawImage(s.canvas, Math.round(v.x - s.ax), Math.round(v.y - s.ay));
}

// ----------------------------------------------------------------------------- equipamentos

export function paintFacility(ctx: Ctx, f: Facility): void {
  const { x, y, w, h } = f;
  const rng = mulberry32(f.seed);
  switch (f.kind) {
    case 'stadium': {
      rect(ctx, x, y, w, h, OUTLINE);
      rect(ctx, x + 1, y + 1, w - 2, h - 2, '#aeb4c0');
      // arquibancadas: fileiras com cadeiras coloridas
      const seat = ['#d9534a', '#3f7fd8', '#f2b33d', '#f2f2ee'];
      for (let i = 0; i < 6; i++) {
        const yy = y + 2 + i * 3;
        rect(ctx, x + 2, yy, w - 4, 1, '#8c93a1');
        if (i % 2 === 0) for (let xx = x + 4; xx < x + w - 6; xx += 3) if (rng() < 0.55) rect(ctx, xx, yy + 1, 2, 1, seat[Math.floor(rng() * 4)]);
        const yb = y + h - 3 - i * 3;
        rect(ctx, x + 2, yb, w - 4, 1, '#8c93a1');
        if (i % 2 === 0) for (let xx = x + 4; xx < x + w - 6; xx += 3) if (rng() < 0.55) rect(ctx, xx, yb - 1, 2, 1, seat[Math.floor(rng() * 4)]);
      }
      rect(ctx, x + 12, y + 20, w - 24, h - 40, '#b4553f'); // pista
      rect(ctx, x + 16, y + 24, w - 32, h - 48, '#4f9a4a');
      for (let xx = x + 16, i = 0; xx < x + w - 16; xx += 16, i++) if (i % 2) rect(ctx, xx, y + 24, 16, h - 48, '#5aa855');
      rect(ctx, x + 16, y + 24, w - 32, 1, '#f4f4ee');
      rect(ctx, x + 16, y + h - 25, w - 32, 1, '#f4f4ee');
      rect(ctx, x + 16, y + 24, 1, h - 48, '#f4f4ee');
      rect(ctx, x + w - 17, y + 24, 1, h - 48, '#f4f4ee');
      rect(ctx, x + w / 2, y + 24, 1, h - 48, '#f4f4ee');
      ell(ctx, x + w / 2, y + h / 2, 12, 9, '#f4f4ee');
      ell(ctx, x + w / 2, y + h / 2, 11, 8, '#5aa855');
      rect(ctx, x + 16, y + h / 2 - 10, 10, 20, '#f4f4ee');
      rect(ctx, x + 17, y + h / 2 - 9, 8, 18, '#4f9a4a');
      rect(ctx, x + w - 26, y + h / 2 - 10, 10, 20, '#f4f4ee');
      rect(ctx, x + w - 25, y + h / 2 - 9, 8, 18, '#4f9a4a');
      for (const [dx, dy] of [[8, -10], [w - 10, -10], [8, h - 24], [w - 10, h - 24]] as const) {
        rect(ctx, x + dx, y + dy, 2, 26, '#596273');
        rect(ctx, x + dx - 3, y + dy - 4, 8, 5, OUTLINE);
        rect(ctx, x + dx - 2, y + dy - 3, 6, 3, '#fff7c2');
      }
      break;
    }
    case 'pitch': {
      rect(ctx, x, y, w, h, '#e8e8e0');
      rect(ctx, x + 2, y + 2, w - 4, h - 4, '#4f9a4a');
      for (let xx = x + 2, i = 0; xx < x + w - 2; xx += 16, i++) if (i % 2) rect(ctx, xx, y + 2, 16, h - 4, '#5aa855');
      const line = '#f4f4ee';
      rect(ctx, x + 6, y + 6, w - 12, 1, line);
      rect(ctx, x + 6, y + h - 7, w - 12, 1, line);
      rect(ctx, x + 6, y + 6, 1, h - 12, line);
      rect(ctx, x + w - 7, y + 6, 1, h - 12, line);
      rect(ctx, x + w / 2, y + 6, 1, h - 12, line);
      ell(ctx, x + w / 2, y + h / 2, 9, 7, line);
      ell(ctx, x + w / 2, y + h / 2, 8, 6, '#52a04d');
      for (const gx of [x + 6, x + w - 18]) {
        rect(ctx, gx, y + h / 2 - 9, 12, 18, line);
        rect(ctx, gx + 1, y + h / 2 - 8, 10, 16, '#4f9a4a');
      }
      for (const gx of [x + 2, x + w - 5]) {
        rect(ctx, gx, y + h / 2 - 5, 3, 10, OUTLINE);
        rect(ctx, gx + 1, y + h / 2 - 4, 1, 8, '#f4f4ee');
      }
      break;
    }
    case 'tennis': {
      rect(ctx, x, y, w, h, '#8a8f98');
      for (let i = 0; i < 2; i++) {
        const cx = x + 6 + i * (w / 2 - 2);
        const cw = w / 2 - 10;
        rect(ctx, cx, y + 6, cw, h - 12, i ? '#b4553f' : '#3f7fb8');
        rect(ctx, cx + 3, y + 9, cw - 6, h - 18, i ? '#c4654f' : '#4f8fc8');
        rect(ctx, cx + 3, y + 9, cw - 6, 1, '#f4f4ee');
        rect(ctx, cx + 3, y + h - 10, cw - 6, 1, '#f4f4ee');
        rect(ctx, cx + 3, y + 9, 1, h - 18, '#f4f4ee');
        rect(ctx, cx + cw - 4, y + 9, 1, h - 18, '#f4f4ee');
        rect(ctx, cx + cw / 2, y + 7, 1, h - 14, '#f4f4ee'); // rede
        rect(ctx, cx + cw / 2 - 1, y + 7, 3, 1, OUTLINE);
        rect(ctx, cx + cw / 2 - 1, y + h - 8, 3, 1, OUTLINE);
      }
      // alambrado
      ctx.fillStyle = 'rgba(210,214,222,0.9)';
      for (let xx = x; xx < x + w; xx += 4) {
        ctx.fillRect(xx, y, 1, 3);
        ctx.fillRect(xx, y + h - 3, 1, 3);
      }
      rect(ctx, x, y, w, 1, '#d2d6de');
      rect(ctx, x, y + h - 1, w, 1, '#d2d6de');
      break;
    }
    case 'pool': {
      rect(ctx, x, y, w, h, '#d9d2c0');
      rect(ctx, x + 10, y + 10, w - 20, h - 20, OUTLINE);
      rect(ctx, x + 11, y + 11, w - 22, h - 22, '#bfe6f6');
      rect(ctx, x + 13, y + 13, w - 26, h - 26, '#3fa8dc');
      rect(ctx, x + 13, y + 13, w - 26, 3, '#5fbce8');
      for (let yy = y + 20; yy < y + h - 14; yy += 12) {
        ctx.fillStyle = '#e8f6ff';
        for (let xx = x + 16; xx < x + w - 16; xx += 4) ctx.fillRect(xx, yy, 2, 1);
      }
      for (const ly of [x + 18, x + w - 24]) {
        rect(ctx, ly, y + 6, 1, 6, '#c9ccd2');
        rect(ctx, ly + 3, y + 6, 1, 6, '#c9ccd2');
      }
      const cols = ['#d9534a', '#f2b33d', '#3f7fd8'];
      for (let i = 0; i < 3; i++) {
        rect(ctx, x + 18 + i * 22, y + h - 9, 12, 4, OUTLINE);
        rect(ctx, x + 19 + i * 22, y + h - 8, 10, 2, cols[i]);
      }
      rect(ctx, x + 6, y + h / 2 - 3, 3, 8, '#e8ecf0'); // escada
      ctx.fillStyle = '#9aa3b5';
      for (let xx = x; xx < x + w; xx += 4) ctx.fillRect(xx, y, 1, 2);
      break;
    }
    case 'playground': {
      rect(ctx, x, y, w, h, '#7a5a3a');
      rect(ctx, x + 1, y + 1, w - 2, h - 2, '#e8d6a8');
      for (let i = 0; i < 18; i++) rect(ctx, x + 3 + Math.floor(rng() * (w - 8)), y + 3 + Math.floor(rng() * (h - 8)), 2, 1, '#d6c28f');
      // escorregador
      rect(ctx, x + 8, y + 12, 2, 24, OUTLINE);
      rect(ctx, x + 6, y + 10, 12, 3, '#3f7fd8');
      for (let i = 0; i < 18; i++) rect(ctx, x + 14 + Math.floor(i * 0.9), y + 12 + i, 4, 2, i % 6 < 3 ? '#e04a3a' : '#f26a50');
      rect(ctx, x + 6, y + 36, 14, 2, '#596273');
      // balanços
      const sx = x + w - 44;
      rect(ctx, sx, y + 10, 2, 28, '#596273');
      rect(ctx, sx + 32, y + 10, 2, 28, '#596273');
      rect(ctx, sx - 1, y + 9, 36, 3, '#c0392b');
      for (const bx of [sx + 7, sx + 22]) {
        rect(ctx, bx, y + 12, 1, 18, '#596273');
        rect(ctx, bx + 5, y + 12, 1, 18, '#596273');
        rect(ctx, bx - 1, y + 30, 8, 3, OUTLINE);
        rect(ctx, bx, y + 31, 6, 1, '#f2b33d');
      }
      // caixa de areia + gangorra
      rect(ctx, x + 36, y + h - 24, 24, 14, OUTLINE);
      rect(ctx, x + 37, y + h - 23, 22, 12, '#f0e2b0');
      rect(ctx, x + w - 36, y + h - 16, 26, 2, '#8a5a3c');
      rect(ctx, x + w - 24, y + h - 14, 2, 5, '#596273');
      rect(ctx, x + w - 36, y + h - 18, 3, 3, '#e04a3a');
      break;
    }
    case 'market': {
      rect(ctx, x, y, w, h, '#cfc7b3');
      ctx.fillStyle = '#bfb6a0';
      for (let xx = x; xx < x + w; xx += 12) ctx.fillRect(xx, y, 1, h);
      for (let yy = y; yy < y + h; yy += 12) ctx.fillRect(x, yy, w, 1);
      const cols = ['#d9534a', '#3f7fd8', '#f2b33d', '#4a8a4a', '#8a5ac8', '#e0703a'];
      const per = Math.max(3, Math.floor((w - 8) / 48));
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < per; i++) {
          const sx = x + 6 + i * 48;
          const sy = y + 6 + row * 48;
          const c = cols[(i * 2 + row + (f.seed % 3)) % cols.length];
          rect(ctx, sx + 1, sy + 14, 2, 22, '#7a5a40');
          rect(ctx, sx + 41, sy + 14, 2, 22, '#7a5a40');
          rect(ctx, sx, sy, 44, 4, OUTLINE);
          for (let xx = sx + 1; xx < sx + 43; xx += 6) {
            rect(ctx, xx, sy + 1, 3, 12, c);
            rect(ctx, xx + 3, sy + 1, 3, 12, '#f6f3ea');
          }
          rect(ctx, sx, sy + 13, 44, 2, shade(c, -0.35));
          rect(ctx, sx + 2, sy + 24, 40, 10, OUTLINE);
          rect(ctx, sx + 3, sy + 25, 38, 8, '#a8744f');
          const prod = ['#d9534a', '#f2b33d', '#4a8a4a', '#e0703a', '#8a5ac8'];
          for (let k = 0; k < 8; k++) rect(ctx, sx + 4 + k * 4, sy + 22, 3, 3, prod[(k + i + row) % prod.length]);
        }
      }
      pixelText(ctx, 'market', x + w - 28, y + h - 8, '#7a5a40');
      break;
    }
    case 'gas': {
      rect(ctx, x, y, w, h, '#7f8692');
      ctx.fillStyle = '#6f7682';
      for (let xx = x + 6; xx < x + w; xx += 24) ctx.fillRect(xx, y + h - 6, 12, 1);
      // loja da bomba
      rect(ctx, x + 6, y + 34, 38, 42, OUTLINE);
      rect(ctx, x + 7, y + 35, 36, 40, '#f2f2ec');
      rect(ctx, x + 5, y + 30, 40, 6, '#d03a30');
      rect(ctx, x + 12, y + 46, 22, 12, '#41607e');
      rect(ctx, x + 12, y + 46, 22, 2, '#7ea7c9');
      rect(ctx, x + 36, y + 56, 6, 20, '#5d86a8');
      // cobertura
      const cx0 = x + 54;
      const cw = w - 62;
      rect(ctx, cx0, y + 12, cw, 14, OUTLINE);
      rect(ctx, cx0 + 1, y + 13, cw - 2, 12, '#f4f4ee');
      rect(ctx, cx0 + 1, y + 13, cw - 2, 3, '#d03a30');
      rect(ctx, cx0 + 1, y + 22, cw - 2, 3, '#d03a30');
      for (const px of [cx0 + 6, cx0 + cw - 9]) rect(ctx, px, y + 26, 3, 36, '#596273');
      const n = 3;
      for (let i = 0; i < n; i++) {
        const px = cx0 + 14 + i * Math.floor((cw - 36) / (n - 1));
        rect(ctx, px, y + 44, 9, 18, OUTLINE);
        rect(ctx, px + 1, y + 45, 7, 16, '#d03a30');
        rect(ctx, px + 2, y + 47, 5, 5, '#9ee0b0');
        rect(ctx, px + 9, y + 50, 2, 2, '#1f1f24');
        rect(ctx, px, y + 61, 9, 2, '#596273');
      }
      // placa de preços
      rect(ctx, x + w - 8, y + 4, 2, 44, '#596273');
      rect(ctx, x + w - 17, y - 2, 18, 14, OUTLINE);
      rect(ctx, x + w - 16, y - 1, 16, 12, '#1f5f4a');
      pixelText(ctx, '9.9', x + w - 14, y + 3, '#ffe45c');
      break;
    }
    case 'schoolyard': {
      rect(ctx, x, y, w, h, '#7f8896');
      rect(ctx, x + 6, y + 6, w - 12, h - 12, '#d1664a');
      rect(ctx, x + 8, y + 8, w - 16, h - 16, '#e4785c');
      const line = '#f4f4ee';
      rect(ctx, x + 8, y + 8, w - 16, 1, line);
      rect(ctx, x + 8, y + h - 9, w - 16, 1, line);
      rect(ctx, x + 8, y + 8, 1, h - 16, line);
      rect(ctx, x + w - 9, y + 8, 1, h - 16, line);
      rect(ctx, x + w / 2, y + 8, 1, h - 16, line);
      ell(ctx, x + w / 2, y + h / 2, 8, 6, line);
      ell(ctx, x + w / 2, y + h / 2, 7, 5, '#e4785c');
      for (const hx of [x + 4, x + w - 7]) {
        rect(ctx, hx, y + h / 2 - 12, 2, 14, '#596273');
        rect(ctx, hx - 2, y + h / 2 - 12, 6, 4, OUTLINE);
        rect(ctx, hx - 1, y + h / 2 - 11, 4, 2, '#f4f4ee');
      }
      ctx.fillStyle = '#c9ccd2';
      for (let xx = x; xx < x + w; xx += 4) {
        ctx.fillRect(xx, y, 1, 3);
        ctx.fillRect(xx, y + h - 3, 1, 3);
      }
      break;
    }
    case 'rails': {
      rect(ctx, x, y, w, h, '#8f8a80');
      for (let i = 0; i < 160; i++) rect(ctx, x + Math.floor(rng() * w), y + Math.floor(rng() * h), 1, 1, '#a39e92');
      rect(ctx, x, y, w, 14, '#cfc9bc');
      rect(ctx, x, y + 13, w, 1, '#e8c030');
      rect(ctx, x, y, w, 1, '#b4ae9e');
      for (const ty of [y + 28, y + 48]) {
        ctx.fillStyle = '#6a4f3a';
        for (let xx = x + 2; xx < x + w - 2; xx += 6) ctx.fillRect(xx, ty - 3, 3, 9);
        rect(ctx, x, ty - 1, w, 2, '#c9ccd2');
        rect(ctx, x, ty + 4, w, 2, '#9aa3b5');
        rect(ctx, x, ty - 2, w, 1, '#e8ecf0');
        for (const bx of [x + 2, x + w - 8]) {
          rect(ctx, bx, ty - 3, 6, 10, OUTLINE);
          rect(ctx, bx + 1, ty - 2, 4, 8, '#d03a30');
        }
      }
      // bancos na plataforma
      for (let xx = x + 60; xx < x + w - 60; xx += 90) {
        rect(ctx, xx, y + 4, 14, 3, '#7a5a40');
        rect(ctx, xx, y + 8, 14, 1, OUTLINE);
      }
      break;
    }
    case 'watertower': {
      const cx = x + w / 2;
      for (const dx of [-14, -6, 6, 14]) rect(ctx, cx + dx, y + 26, 2, 38, '#596273');
      rect(ctx, cx - 14, y + 44, 29, 2, '#596273');
      ctx.fillStyle = '#596273';
      for (let i = 0; i < 14; i++) ctx.fillRect(cx - 14 + i * 2, y + 28 + i * 1, 2, 1);
      rect(ctx, cx - 17, y + 6, 35, 24, OUTLINE);
      rect(ctx, cx - 16, y + 7, 33, 22, '#c9d6e4');
      rect(ctx, cx - 16, y + 7, 5, 22, '#e8f0f8');
      rect(ctx, cx + 11, y + 7, 6, 22, '#9fb3c8');
      rect(ctx, cx - 16, y + 15, 33, 2, '#7d94ad');
      rect(ctx, cx - 16, y + 23, 33, 2, '#7d94ad');
      for (let i = 0; i < 8; i++) rect(ctx, cx - 14 + i * 2, y - i + 5, 28 - i * 4, 1, i === 0 ? OUTLINE : '#9aa3b5');
      pixelText(ctx, 'hb', cx - 3, y + 13, '#3f7fd8');
      break;
    }
    case 'garden': {
      rect(ctx, x, y, w, h, '#5f9f4f');
      const post = '#8a5a3c';
      for (let xx = x; xx < x + w; xx += 6) {
        rect(ctx, xx, y, 1, 5, post);
        rect(ctx, xx, y + h - 5, 1, 5, post);
      }
      rect(ctx, x, y + 2, w, 1, post);
      rect(ctx, x, y + h - 3, w, 1, post);
      const veg = ['#4a8a3a', '#d9534a', '#f2b33d', '#8a5ac8'];
      for (let i = 0; i < 3; i++) {
        const by = y + 8 + i * 14;
        rect(ctx, x + 6, by, w - 12, 8, '#7a5a40');
        rect(ctx, x + 6, by, w - 12, 1, '#8a6a4a');
        for (let xx = x + 8; xx < x + w - 10; xx += 5) {
          rect(ctx, xx, by - 2, 3, 4, veg[(i + xx) % 2 ? 0 : (i + 1) % veg.length]);
          rect(ctx, xx, by + 3, 3, 3, veg[0]);
        }
      }
      break;
    }
    case 'orchard': {
      rect(ctx, x, y, w, h, '#62a852');
      for (let i = 0; i < 40; i++) rect(ctx, x + Math.floor(rng() * w), y + Math.floor(rng() * h), 2, 1, '#74bd62');
      const cols = 4;
      const rows = 2;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const tx = x + w / (cols * 2) + (c * w) / cols;
          const ty = y + 36 + r * 36;
          ctx.drawImage(treeSprite(r % 2 ? 'cherry' : 'fruit', (c + r) % 3), Math.round(tx) - 14, ty - 38);
        }
      break;
    }
  }
}

// ----------------------------------------------------------------------------- árvores

const cache = new Map<string, HTMLCanvasElement>();
/** Árvore 28x40; âncora: centro-base (14, 38). */
export function treeSprite(kind: string, variant: number): HTMLCanvasElement {
  const key = `tree:${kind}:${variant % 4}`;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 28;
  c.height = 40;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.imageSmoothingEnabled = false;
  const v = variant % 4;
  ctx.fillStyle = 'rgba(20,30,40,0.22)';
  ctx.fillRect(6, 36, 16, 3);
  const blob = (cx: number, cy: number, rx: number, ry: number, base: string) => {
    ell(ctx, cx, cy + 1, rx + 1, ry + 1, OUTLINE);
    ell(ctx, cx, cy, rx, ry, base);
    ell(ctx, cx - 2, cy - 2, Math.max(2, rx - 4), Math.max(2, ry - 4), shade(base, 0.22));
  };
  switch (kind) {
    case 'oak': {
      const g = ['#4f9a4a', '#5aa04a', '#3f8a46', '#6aa84a'][v];
      rect(ctx, 12, 24, 4, 13, OUTLINE);
      rect(ctx, 13, 24, 2, 13, '#7a5a40');
      blob(8, 20, 7, 7, g);
      blob(20, 20, 7, 7, shade(g, -0.08));
      blob(14, 12, 9, 9, g);
      break;
    }
    case 'birch': {
      const g = ['#8fc268', '#7fb85a', '#9acb70', '#86c060'][v];
      rect(ctx, 13, 18, 3, 19, OUTLINE);
      rect(ctx, 13, 18, 2, 19, '#efece4');
      for (let y = 20; y < 36; y += 4) rect(ctx, 13, y, 2, 1, '#4a4038');
      blob(14, 12, 8, 11, g);
      break;
    }
    case 'cherry': {
      const g = ['#f2a6c2', '#f6b8d0', '#e890b4', '#f8c8dc'][v];
      rect(ctx, 12, 22, 4, 15, OUTLINE);
      rect(ctx, 13, 22, 2, 15, '#6a4a3a');
      blob(9, 18, 7, 6, g);
      blob(19, 18, 7, 6, shade(g, -0.06));
      blob(14, 11, 9, 8, g);
      for (let i = 0; i < 6; i++) rect(ctx, 6 + ((i * 7 + v * 3) % 16), 8 + ((i * 5) % 12), 1, 1, '#ffffff');
      break;
    }
    case 'palm': {
      rect(ctx, 13, 15, 3, 22, OUTLINE);
      rect(ctx, 14, 15, 1, 22, '#a8744f');
      for (let y = 18; y < 36; y += 4) rect(ctx, 13, y, 3, 1, '#7a5a40');
      const fr = ['#4f9a4a', '#5fa84f', '#3f8a46', '#6aae50'][v];
      // copa: folhas caindo para os lados
      const leaf = (dx: number, len: number, up: number) => {
        for (let i = 0; i < len; i++) {
          const x = 14 + dx * i;
          const y = 12 - up + Math.round((i * i) / 9);
          rect(ctx, dx < 0 ? x - 1 : x, y - 1, 3, 3, OUTLINE);
        }
        for (let i = 0; i < len; i++) {
          const x = 14 + dx * i;
          const y = 12 - up + Math.round((i * i) / 9);
          rect(ctx, dx < 0 ? x - 1 : x, y, 2, 2, i % 3 === 0 ? shade(fr, 0.2) : fr);
        }
      };
      leaf(-1, 12, 1);
      leaf(1, 12, 1);
      leaf(-1, 8, 4);
      leaf(1, 8, 4);
      rect(ctx, 12, 4, 5, 6, OUTLINE);
      rect(ctx, 13, 5, 3, 5, fr);
      rect(ctx, 13, 11, 3, 3, '#8a5a3c');
      break;
    }
    case 'fruit': {
      const g = ['#4f9a4a', '#5aa04a', '#4a9040', '#5fa84f'][v];
      rect(ctx, 12, 24, 4, 13, OUTLINE);
      rect(ctx, 13, 24, 2, 13, '#7a5a40');
      blob(8, 20, 7, 7, g);
      blob(20, 20, 7, 7, g);
      blob(14, 12, 9, 9, g);
      const fr = ['#d9534a', '#f2b33d', '#e0703a'][v % 3];
      for (const [x, y] of [[8, 16], [18, 14], [12, 22], [21, 22], [14, 9], [5, 22]] as const) rect(ctx, x, y, 2, 2, fr);
      break;
    }
    case 'pine': {
      rect(ctx, 13, 30, 3, 7, OUTLINE);
      rect(ctx, 13, 30, 2, 7, '#6a4a3a');
      const g = ['#2f7d46', '#2a7040', '#357f4a', '#2c6e44'][v];
      for (let i = 0; i < 4; i++) {
        const w = 7 + i * 3;
        const y = 4 + i * 8;
        for (let r = 0; r < 9; r++) {
          const half = Math.round((w * (r + 1)) / 9);
          rect(ctx, 14 - half - 1, y + r, half * 2 + 2, 1, r === 8 ? OUTLINE : OUTLINE);
          rect(ctx, 14 - half, y + r, half * 2, 1, r % 3 === 0 ? shade(g, 0.2) : g);
        }
      }
      break;
    }
    case 'shrub':
    default: {
      const g = ['#4f9a4a', '#5fa84f', '#3f8a46', '#6aae50'][v];
      blob(9, 31, 6, 5, g);
      blob(18, 31, 6, 5, shade(g, -0.08));
      blob(14, 27, 7, 6, g);
      if (v === 1) for (const [x, y] of [[8, 28], [16, 25], [20, 31]] as const) rect(ctx, x, y, 2, 2, '#f2a6c2');
      break;
    }
  }
  cache.set(key, c);
  return c;
}

// ----------------------------------------------------------------------------- detalhes de rua

export function paintDetail(ctx: Ctx, d: TownDetail): void {
  const { x, y } = d;
  switch (d.kind) {
    case 'oak':
    case 'birch':
    case 'cherry':
    case 'palm':
    case 'fruit':
    case 'pine':
    case 'shrub':
      ctx.drawImage(treeSprite(d.kind, d.seed), x - 14, y - 38);
      break;
    case 'mailbox':
      rect(ctx, x, y - 6, 2, 6, '#596273');
      rect(ctx, x - 2, y - 11, 7, 5, OUTLINE);
      rect(ctx, x - 1, y - 10, 5, 3, d.seed % 2 ? '#3f7fd8' : '#d9534a');
      rect(ctx, x + 4, y - 12, 1, 3, '#e8c030');
      break;
    case 'bin':
      rect(ctx, x - 3, y - 8, 7, 9, OUTLINE);
      rect(ctx, x - 2, y - 7, 5, 7, '#4a8a5a');
      rect(ctx, x - 3, y - 9, 7, 2, '#3a6f48');
      rect(ctx, x - 1, y - 5, 1, 3, '#8fcea0');
      break;
    case 'signpost': {
      rect(ctx, x - 1, y - 24, 2, 24, '#596273');
      const a = d.seed % 2;
      rect(ctx, x - 9, y - 26, 18, 6, OUTLINE);
      rect(ctx, x - 8, y - 25, 16, 4, '#1f6f4a');
      pixelText(ctx, a ? 'centro' : 'praca', x - 8, y - 25, '#ffffff');
      rect(ctx, x - 7, y - 19, 14, 5, OUTLINE);
      rect(ctx, x - 6, y - 18, 12, 3, '#2f6fd0');
      rect(ctx, x - 5, y - 17, 6, 1, '#ffffff');
      rect(ctx, x + 1, y - 18, 1, 3, '#ffffff');
      break;
    }
    case 'planter': {
      rect(ctx, x - 6, y - 5, 13, 6, OUTLINE);
      rect(ctx, x - 5, y - 4, 11, 4, '#a8744f');
      const cols = ['#e86aa6', '#f2c230', '#d9534a', '#f2f2ee', '#8a5ac8'];
      for (let i = 0; i < 6; i++) {
        rect(ctx, x - 5 + i * 2, y - 8 - (i % 2), 2, 4, '#4f9a4a');
        rect(ctx, x - 5 + i * 2, y - 9 - (i % 2), 2, 2, cols[(i + d.seed) % cols.length]);
      }
      break;
    }
    case 'shelter':
      paintBusStop(ctx, x, y);
      break;
    case 'pole': {
      rect(ctx, x - 1, y - 42, 3, 43, OUTLINE);
      rect(ctx, x, y - 41, 1, 41, '#7a6a58');
      rect(ctx, x - 8, y - 41, 17, 3, OUTLINE);
      rect(ctx, x - 7, y - 40, 15, 1, '#8a7a68');
      for (const dx of [-7, 0, 7]) rect(ctx, x + dx, y - 44, 2, 3, '#7ea7c9');
      rect(ctx, x - 4, y - 33, 9, 2, '#6a5a48');
      break;
    }
    case 'statue': {
      rect(ctx, x - 7, y - 8, 15, 9, OUTLINE);
      rect(ctx, x - 6, y - 7, 13, 7, '#c9c4b6');
      rect(ctx, x - 6, y - 7, 13, 2, '#e0dccf');
      rect(ctx, x - 3, y - 12, 7, 5, '#b3ae9f');
      // figura de bronze/esverdeada
      rect(ctx, x - 3, y - 26, 7, 14, OUTLINE);
      rect(ctx, x - 2, y - 25, 5, 12, '#5f9f8a');
      rect(ctx, x - 2, y - 33, 5, 7, OUTLINE);
      rect(ctx, x - 1, y - 32, 3, 5, '#7fbfaa');
      rect(ctx, x + 3, y - 30, 2, 7, '#5f9f8a');
      rect(ctx, x + 4, y - 36, 2, 7, '#e8c030');
      break;
    }
    case 'pergola': {
      for (const dx of [-13, 12]) {
        rect(ctx, x + dx, y - 26, 3, 27, OUTLINE);
        rect(ctx, x + dx + 1, y - 26, 1, 27, '#d9c8a8');
      }
      rect(ctx, x - 16, y - 29, 34, 4, OUTLINE);
      rect(ctx, x - 15, y - 28, 32, 2, '#d9c8a8');
      const cols = ['#e86aa6', '#8a5ac8', '#f2f2ee'];
      for (let i = 0; i < 12; i++) {
        rect(ctx, x - 14 + i * 3, y - 31 + (i % 3), 2, 3, '#4f9a4a');
        rect(ctx, x - 14 + i * 3, y - 31 + (i % 3), 2, 1, cols[i % 3]);
      }
      for (let i = 0; i < 9; i++) rect(ctx, x - 13, y - 25 + i * 2, 2, 1, '#4f9a4a');
      rect(ctx, x - 6, y - 5, 13, 3, '#7a5a40');
      break;
    }
    case 'bridge': {
      const w = Math.max(24, d.seed - 6);
      const x0 = x - w / 2;
      rect(ctx, x0, y - 9, w, 12, OUTLINE);
      rect(ctx, x0 + 1, y - 8, w - 2, 10, '#a8744f');
      for (let xx = x0 + 3; xx < x0 + w - 2; xx += 4) rect(ctx, xx, y - 8, 1, 10, '#8a5a3c');
      rect(ctx, x0 - 2, y - 12, w + 4, 3, '#d9c8a8');
      rect(ctx, x0 - 2, y + 2, w + 4, 2, '#7a5a40');
      for (const xx of [x0, x0 + w / 2, x0 + w - 2]) rect(ctx, xx, y - 12, 2, 6, OUTLINE);
      break;
    }
    case 'adboard': {
      rect(ctx, x - 30, y - 22, 3, 22, '#596273');
      rect(ctx, x + 28, y - 22, 3, 22, '#596273');
      const cols: [string, string, string][] = [['#d9534a', '#ffe45c', 'sale'], ['#2f6fd0', '#ffffff', 'wifi'], ['#2f8f3a', '#ffe9b0', 'tour'], ['#8a5ac8', '#ffffff', 'cafe']];
      const [bg, fg, t] = cols[d.seed % cols.length];
      rect(ctx, x - 34, y - 62, 69, 42, OUTLINE);
      rect(ctx, x - 32, y - 60, 65, 38, bg);
      rect(ctx, x - 32, y - 60, 65, 3, shade(bg, 0.3));
      const tmp = document.createElement('canvas');
      tmp.width = 15;
      tmp.height = 5;
      const tc = tmp.getContext('2d');
      if (tc) {
        pixelText(tc, t, 0, 0, fg);
        ctx.drawImage(tmp, x - 22, y - 50, 45, 15);
      }
      break;
    }
  }
}

/** Fios entre postes (curva suave caindo no meio). */
export function paintWire(ctx: Ctx, w: { x0: number; y0: number; x1: number; y1: number }): void {
  const len = Math.hypot(w.x1 - w.x0, w.y1 - w.y0);
  const n = Math.max(4, Math.ceil(len / 3));
  const sag = Math.min(10, len / 14);
  ctx.fillStyle = 'rgba(38,44,58,0.75)';
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ctx.fillRect(Math.round(w.x0 + (w.x1 - w.x0) * t), Math.round(w.y0 + (w.y1 - w.y0) * t + Math.sin(t * Math.PI) * sag), 1, 1);
  }
}

// ----------------------------------------------------------------------------- trem

/** Trem de 3 vagões (96x22), virado para a direita. */
export function trainSprite(): HTMLCanvasElement {
  const key = 'train';
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 100;
  c.height = 22;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < 3; i++) {
    const x = i * 32;
    rect(ctx, x, 1, 31, 18, OUTLINE);
    rect(ctx, x + 1, 2, 29, 16, i === 2 ? '#d9534a' : '#f2f2ee');
    rect(ctx, x + 1, 2, 29, 2, i === 2 ? '#f08a80' : '#ffffff');
    rect(ctx, x + 1, 13, 29, 3, '#2f6fd0');
    for (let k = 0; k < 4; k++) {
      rect(ctx, x + 3 + k * 7, 5, 5, 6, '#3a5f86');
      rect(ctx, x + 3 + k * 7, 5, 5, 1, '#9cc7ec');
    }
    for (const wx of [x + 4, x + 21]) {
      rect(ctx, wx, 18, 7, 4, OUTLINE);
      rect(ctx, wx + 2, 19, 3, 2, '#9aa3b5');
    }
    if (i < 2) rect(ctx, x + 30, 14, 3, 2, '#596273');
  }
  rect(ctx, 96, 6, 4, 10, OUTLINE);
  rect(ctx, 96, 7, 3, 8, '#3a5f86');
  rect(ctx, 95, 15, 3, 2, '#fff3c4');
  cache.set(key, c);
  return c;
}

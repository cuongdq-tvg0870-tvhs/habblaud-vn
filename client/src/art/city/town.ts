// Pixel art da cidade em volta do escritório (office.json core.city): prédios, rua, parque, estacionamento e os
// sprites animados (carros na vertical, ônibus, pedestres, patos, semáforo). Mesma direção de arte dos props
// externos: contorno cinza-azulado escuro, 3–4 tons, luz vinda de cima/esquerda. Tudo com fillRect (nítido).
import { mulberry32 } from '../../../../shared/hash';
import { pixelText } from '../pixelfont';
import type { TownBuilding } from '../../world/town/layout';

export const OUTLINE = '#2e3648';

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Clareia (k > 0) ou escurece (k < 0) uma cor hex. */
export function shade(c: string, k: number): string {
  const [r, g, b] = hex(c);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}

/** Prédio inteiro (telhado + fachada + janelas apagadas + letreiro) na camada base. */
export function paintBuilding(ctx: CanvasRenderingContext2D, b: TownBuilding, christmas: boolean): void {
  const rng = mulberry32(b.seed);
  const { x, w, base } = b;
  const fy = b.y + b.roofH;
  const fh = base - fy;
  // sombra no chão
  ctx.fillStyle = 'rgba(20,30,40,0.22)';
  ctx.fillRect(x + 2, base, w, 4);
  // fachada
  rect(ctx, x, fy, w, fh, OUTLINE);
  rect(ctx, x + 1, fy, w - 2, fh - 1, b.wall);
  rect(ctx, x + 1, fy, 2, fh - 1, shade(b.wall, 0.25));
  rect(ctx, x + w - 3, fy, 2, fh - 1, shade(b.wall, -0.12));
  // textura leve (tijolinho/reboco)
  ctx.fillStyle = shade(b.wall, -0.06);
  for (let yy = fy + 4; yy < base - 2; yy += 6) for (let xx = x + 3 + ((yy >> 1) % 5); xx < x + w - 3; xx += 9 + Math.floor(rng() * 6)) ctx.fillRect(xx, yy, 3, 1);
  // faixa entre andares
  for (let k = 1; k < b.floors; k++) rect(ctx, x + 1, base - b.groundH - (k - 1) * 22, w - 2, 1, shade(b.wall, -0.2));
  rect(ctx, x + 1, base - 3, w - 2, 2, shade(b.wall, -0.3)); // rodapé
  // telhado
  if (b.roofStyle === 'pitched' || b.roofStyle === 'hip') {
    for (let i = 0; i < b.roofH; i++) {
      const inset = Math.max(0, 4 - Math.floor(i / 3));
      rect(ctx, x - 2 + inset, b.y + i, w + 4 - inset * 2, 1, i === 0 ? OUTLINE : i % 4 === 0 ? shade(b.roof, -0.25) : i < 6 ? shade(b.roof, 0.18) : b.roof);
    }
    rect(ctx, x - 2, fy - 1, w + 4, 2, shade(b.roof, -0.4)); // beiral
    if (b.roofStyle === 'hip' || b.kind === 'tilehouse') {
      // telhas: fiadas de meia-lua
      ctx.fillStyle = shade(b.roof, -0.3);
      for (let i = 4; i < b.roofH - 1; i += 3) for (let xx = x + 2 + ((i >> 1) % 2) * 2; xx < x + w - 2; xx += 4) ctx.fillRect(xx, b.y + i, 3, 1);
    }
    // chaminé
    if (b.chimney !== undefined) {
      const cx = x + b.chimney;
      rect(ctx, cx, b.y - 6, 6, 10, OUTLINE);
      rect(ctx, cx + 1, b.y - 5, 4, 9, '#a5644a');
      if (christmas) rect(ctx, cx, b.y - 7, 6, 2, '#f4f8ff');
    }
    if (christmas) rect(ctx, x, b.y + 1, w, 3, '#f4f8ff');
  } else if (b.roofStyle === 'pediment') {
    rect(ctx, x - 1, b.y + 6, w + 2, b.roofH - 6, OUTLINE);
    rect(ctx, x, b.y + 7, w, b.roofH - 8, shade(b.wall, 0.1));
    const cx = x + w / 2;
    for (let i = 0; i < 7; i++) {
      const half = Math.round(((i + 1) / 7) * (w * 0.36));
      rect(ctx, Math.round(cx - half), b.y + i, half * 2, 1, i === 0 ? OUTLINE : i < 2 ? shade(b.roof, 0.2) : b.roof);
    }
    if (christmas) rect(ctx, x, b.y + 5, w, 2, '#f4f8ff');
  } else if (b.roofStyle === 'spire') {
    const cx = x + w / 2;
    for (let i = 0; i < b.roofH; i++) {
      const half = Math.round(((i + 2) / (b.roofH + 2)) * (w / 2 + 2));
      rect(ctx, Math.round(cx - half), b.y + i, half * 2, 1, i === 0 ? OUTLINE : i % 3 === 0 ? shade(b.roof, -0.2) : b.roof);
    }
    rect(ctx, Math.round(cx) - 1, b.y - 8, 2, 8, '#d9b44a');
  } else {
    rect(ctx, x - 1, b.y, w + 2, b.roofH, OUTLINE);
    rect(ctx, x, b.y + 1, w, b.roofH - 2, shade(b.roof, -0.1));
    rect(ctx, x, b.y + 1, w, 1, shade(b.roof, 0.3));
    if (b.kind === 'tower') {
      // caixa d'água e antena (a luz de aviso pisca no render)
      rect(ctx, x + 4, b.y - 6, 10, 7, OUTLINE);
      rect(ctx, x + 5, b.y - 5, 8, 5, '#8c96a8');
      rect(ctx, x + w - 8, b.y - 18, 2, 19, '#596273');
    }
    if (christmas && b.kind !== 'tower') rect(ctx, x, b.y + 1, w, 2, '#f4f8ff');
  }
  // janelas (vidro apagado; à noite o render acende por cima)
  for (const wn of b.windows) {
    rect(ctx, wn.x - 1, wn.y - 1, wn.w + 2, wn.h + 2, shade(b.trim, 0.1));
    rect(ctx, wn.x, wn.y, wn.w, wn.h, '#41607e');
    rect(ctx, wn.x, wn.y, wn.w, 2, '#7ea7c9');
    rect(ctx, wn.x + 1, wn.y + 2, 1, Math.max(1, wn.h - 4), '#9cc3e2');
    if (wn.w > 30) for (let mx = wn.x + 22; mx < wn.x + wn.w - 4; mx += 22) rect(ctx, mx, wn.y, 1, wn.h, shade(b.trim, 0.2));
    if (wn.w <= 10 && (b.kind === 'house' || b.kind === 'villa' || b.kind === 'tilehouse' || b.kind === 'townhouse')) {
      rect(ctx, wn.x + Math.floor(wn.w / 2), wn.y, 1, wn.h, shade(b.trim, 0.2));
      rect(ctx, wn.x - 2, wn.y + wn.h + 1, wn.w + 4, 2, shade(b.wall, -0.35)); // peitoril
    }
  }
  // varanda (casas)
  if (b.balcony) {
    const by = base - 24 - 1;
    rect(ctx, x + 4, by, w - 8, 3, OUTLINE);
    rect(ctx, x + 5, by, w - 10, 2, '#8d7766');
    ctx.fillStyle = OUTLINE;
    for (let xx = x + 5; xx < x + w - 5; xx += 3) ctx.fillRect(xx, by - 7, 1, 7);
    rect(ctx, x + 4, by - 8, w - 8, 1, OUTLINE);
    // vasinho
    rect(ctx, x + 7, by - 4, 4, 3, '#c0603a');
    rect(ctx, x + 6, by - 7, 6, 3, '#4f9a4a');
  }
  // porta
  const d = b.door;
  rect(ctx, d.x - 1, d.y - 1, d.w + 2, d.h + 1, OUTLINE);
  const wood = b.kind === 'house' || b.kind === 'villa' || b.kind === 'tilehouse' || b.kind === 'townhouse';
  rect(ctx, d.x, d.y, d.w, d.h, wood ? '#8a5a3c' : '#5d86a8');
  rect(ctx, d.x + 1, d.y + 1, d.w - 2, 1, wood ? '#a8744f' : '#a9cde6');
  if (d.w >= 14) rect(ctx, d.x + Math.floor(d.w / 2), d.y + 1, 1, d.h - 1, OUTLINE); // porta dupla
  rect(ctx, d.x + d.w - 3, d.y + 9, 1, 2, '#e8c25a');
  if (christmas && wood) {
    // guirlanda na porta
    rect(ctx, d.x + 3, d.y + 3, 4, 4, '#2f7d3a');
    rect(ctx, d.x + 4, d.y + 4, 2, 2, b.kind === 'house' ? '#8a5a3c' : '#5d86a8');
    rect(ctx, d.x + 4, d.y + 7, 2, 1, '#d63a3a');
  }
  // toldo listrado das lojas
  if (b.awning) {
    const ay = base - 19;
    for (let xx = x + 2; xx < x + w - 2; xx += 4) {
      rect(ctx, xx, ay, 2, 4, b.awning);
      rect(ctx, xx + 2, ay, 2, 4, '#f6f3ea');
    }
    rect(ctx, x + 2, ay + 4, w - 4, 1, shade(b.awning, -0.35));
  }
  if (b.sign) paintSign(ctx, b.sign, false);
  // relógio da torre
  if (b.kind === 'clock') {
    const cx = Math.round(x + w / 2);
    const cy = fy + 14;
    for (let yy = -7; yy <= 7; yy++) {
      const half = Math.round(Math.sqrt(49 - yy * yy));
      rect(ctx, cx - half - 1, cy + yy, half * 2 + 2, 1, OUTLINE);
    }
    for (let yy = -6; yy <= 6; yy++) {
      const half = Math.round(Math.sqrt(36 - yy * yy));
      rect(ctx, cx - half, cy + yy, half * 2, 1, '#fbf6e6');
    }
    // arcos e janelas estreitas da torre
    for (let k = 0; k < 3; k++) rect(ctx, cx - 2, fy + 30 + k * 22, 4, 10, '#41607e');
  }
}

/** Letreiro (fundo + texto); `lit` = versão acesa (pisca no render). */
export function paintSign(ctx: CanvasRenderingContext2D, s: { x: number; y: number; w: number; h: number; text: string; color: string; bg: string }, lit: boolean): void {
  rect(ctx, s.x - 1, s.y - 1, s.w + 2, s.h + 2, OUTLINE);
  rect(ctx, s.x, s.y, s.w, s.h, s.bg);
  pixelText(ctx, s.text, s.x + 4, s.y + 3, lit ? '#fff7c2' : s.color);
  if (lit) {
    ctx.fillStyle = '#fff7c2';
    for (let xx = s.x; xx < s.x + s.w; xx += 3) {
      ctx.fillRect(xx, s.y - 1, 1, 1);
      ctx.fillRect(xx + 1, s.y + s.h, 1, 1);
    }
  }
}

/** Faixas tracejadas de uma rua (px). */
export function paintLaneDashes(ctx: CanvasRenderingContext2D, axis: 'h' | 'v', x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = 'rgba(255,236,170,0.75)';
  if (axis === 'h') for (let xx = x + 4; xx < x + w - 8; xx += 24) ctx.fillRect(xx, y + Math.round(h / 2) - 1, 12, 2);
  else for (let yy = y + 4; yy < y + h - 8; yy += 24) ctx.fillRect(x + Math.round(w / 2) - 1, yy, 2, 12);
}

/** Zebra (px) — listras perpendiculares ao sentido dos carros. */
export function paintZebra(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, carsAxis: 'h' | 'v'): void {
  ctx.fillStyle = 'rgba(244,244,238,0.92)';
  if (carsAxis === 'h') for (let yy = y + 3; yy < y + h - 2; yy += 8) ctx.fillRect(x + 2, yy, w - 4, 4);
  else for (let xx = x + 3; xx < x + w - 2; xx += 8) ctx.fillRect(xx, y + 2, 4, h - 4);
}

/** Lago (elipse) com borda de pedra; a água se mexe no render (brilhos). */
export function paintPond(ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }): void {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const ell = (rx: number, ry: number, c: string) => {
    for (let yy = -ry; yy <= ry; yy++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (yy * yy) / (ry * ry))));
      rect(ctx, Math.round(cx - half), Math.round(cy + yy), half * 2, 1, c);
    }
  };
  ell(r.w / 2, r.h / 2, '#9a9a8c');
  ell(r.w / 2 - 3, r.h / 2 - 3, '#3f86b8');
  ell(r.w / 2 - 7, r.h / 2 - 6, '#4f9ccc');
  // vitórias-régias
  const rng = mulberry32(r.x * 7 + r.y);
  for (let i = 0; i < 4; i++) {
    const px = Math.round(cx + (rng() - 0.5) * (r.w - 24));
    const py = Math.round(cy + (rng() - 0.5) * (r.h - 16));
    rect(ctx, px, py, 5, 3, '#4f9a4a');
    if (i % 2 === 0) rect(ctx, px + 2, py, 1, 1, '#f2a6c2');
  }
}

/** Chafariz (base fixa): bacia redonda de pedra. A água anima no render. */
export function paintFountainBase(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  for (let yy = -9; yy <= 9; yy++) {
    const half = Math.round(18 * Math.sqrt(1 - (yy * yy) / 81));
    rect(ctx, x - half, y + yy, half * 2, 1, yy < -7 ? '#c9c4b6' : '#a7a293');
  }
  for (let yy = -6; yy <= 6; yy++) {
    const half = Math.round(14 * Math.sqrt(1 - (yy * yy) / 36));
    rect(ctx, x - half, y + yy - 1, half * 2, 1, '#5aa6d6');
  }
  rect(ctx, x - 2, y - 10, 4, 10, '#c9c4b6');
  rect(ctx, x - 5, y - 12, 10, 3, '#b3ae9f');
}

/** Ponto de ônibus (abrigo) na calçada. */
export function paintBusStop(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x, y - 26, 40, 3, OUTLINE);
  rect(ctx, x + 1, y - 25, 38, 1, '#3f7fd8');
  rect(ctx, x + 1, y - 23, 1, 22, '#596273');
  rect(ctx, x + 38, y - 23, 1, 22, '#596273');
  ctx.fillStyle = 'rgba(160,210,240,0.45)';
  ctx.fillRect(x + 2, y - 23, 36, 16);
  // placa "bus"
  rect(ctx, x + 42, y - 30, 1, 30, '#596273');
  rect(ctx, x + 39, y - 34, 14, 9, '#2f6fd0');
  pixelText(ctx, 'bus', x + 41, y - 32, '#ffffff');
}

/** Mesinha com dois banquinhos e guarda-sol diante dos cafés. */
export function paintTable(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
  const colors = ['#2f8f6f', '#d9577a', '#f2b33d'];
  const c = colors[seed % colors.length];
  rect(ctx, x - 10, y - 2, 4, 3, '#7a5a40');
  rect(ctx, x + 6, y - 2, 4, 3, '#7a5a40');
  rect(ctx, x - 5, y - 6, 10, 4, OUTLINE);
  rect(ctx, x - 4, y - 6, 8, 2, '#f2efe6');
  rect(ctx, x, y - 22, 1, 16, '#596273');
  rect(ctx, x - 11, y - 26, 23, 4, c);
  rect(ctx, x - 9, y - 28, 19, 2, shade(c, 0.25));
}

/** Estacionamento: asfalto + vagas pintadas. */
export function paintParkingLines(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = 'rgba(244,244,238,0.8)';
  for (let xx = x + 16; xx <= x + w - 16; xx += 48) {
    ctx.fillRect(xx, y + 4, 2, 34);
    ctx.fillRect(xx, y + h - 38, 2, 34);
  }
  rect(ctx, x + 8, y + 40, w - 16, 1, 'rgba(244,244,238,0.5)');
  rect(ctx, x + 8, y + h - 42, w - 16, 1, 'rgba(244,244,238,0.5)');
  pixelText(ctx, 'p', x + 6, y + Math.round(h / 2) - 2, '#f4f4ee');
}

/** Outdoor "habblaud" em dois postes (a moldura acende à noite no render). */
export function paintBillboard(ctx: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }): void {
  rect(ctx, r.x + 10, r.y + r.h, 3, 38, '#596273');
  rect(ctx, r.x + r.w - 13, r.y + r.h, 3, 38, '#596273');
  rect(ctx, r.x - 2, r.y - 2, r.w + 4, r.h + 4, OUTLINE);
  rect(ctx, r.x, r.y, r.w, r.h, '#ffd84a');
  rect(ctx, r.x, r.y, r.w, 3, '#ffe98c');
  rect(ctx, r.x + 6, r.y + 8, r.w - 12, r.h - 16, '#f25a3c');
  // "HABBLAUD" em escala 2x
  const text = 'habblaud';
  const tw = text.length * 4 - 1;
  const ox = Math.round(r.x + r.w / 2 - tw);
  const oy = Math.round(r.y + r.h / 2 - 5);
  const tmp = document.createElement('canvas');
  tmp.width = tw;
  tmp.height = 5;
  const tctx = tmp.getContext('2d');
  if (tctx) {
    pixelText(tctx, text, 0, 0, '#ffffff');
    ctx.drawImage(tmp, ox, oy, tw * 2, 10);
  }
}

// ----------------------------------------------------------------------------- sprites animados

const cache = new Map<string, HTMLCanvasElement>();
function canvas(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    draw(ctx);
  }
  cache.set(key, c);
  return c;
}

const CAR = ['#d9534a', '#3f7fd8', '#f2f2ee', '#f2b33d', '#2fb3a3', '#4a5468'];

/** Carro na vertical (visto de cima, 18x30). `down` = indo para o sul. Âncora: centro-base. */
export function verticalCar(variant: number, down: boolean): HTMLCanvasElement {
  return canvas(`vcar:${variant % 6}:${down ? 1 : 0}`, 18, 32, (ctx) => {
    const body = CAR[variant % 6];
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(2, 27, 15, 4);
    rect(ctx, 2, 2, 14, 27, OUTLINE);
    rect(ctx, 3, 3, 12, 25, body);
    rect(ctx, 3, 3, 2, 25, shade(body, 0.3));
    // para-brisa na frente, vidro traseiro atrás
    const fy = down ? 18 : 7;
    const by = down ? 7 : 19;
    rect(ctx, 4, fy, 10, 5, '#3a5f86');
    rect(ctx, 4, fy, 3, 1, '#9cc7ec');
    rect(ctx, 4, by, 10, 3, '#3a5f86');
    rect(ctx, 4, 12, 10, 5, shade(body, -0.12));
    // faróis e lanternas
    rect(ctx, 4, down ? 27 : 2, 3, 1, '#fff3c4');
    rect(ctx, 11, down ? 27 : 2, 3, 1, '#fff3c4');
    rect(ctx, 4, down ? 2 : 27, 3, 1, '#e04a3a');
    rect(ctx, 11, down ? 2 : 27, 3, 1, '#e04a3a');
    // rodas
    for (const [wx, wy] of [
      [1, 6],
      [15, 6],
      [1, 21],
      [15, 21],
    ])
      rect(ctx, wx, wy, 2, 5, OUTLINE);
  });
}

/** Ônibus na horizontal (60x26). Âncora: centro-base. */
export function busSprite(left: boolean): HTMLCanvasElement {
  return canvas(`bus:${left ? 1 : 0}`, 60, 26, (ctx) => {
    if (left) {
      ctx.translate(60, 0);
      ctx.scale(-1, 1);
    }
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(2, 22, 56, 3);
    rect(ctx, 1, 2, 58, 20, OUTLINE);
    rect(ctx, 2, 3, 56, 18, '#f2b33d');
    rect(ctx, 2, 3, 56, 2, '#ffd889');
    rect(ctx, 2, 15, 56, 3, '#2f6fd0');
    for (let xx = 6; xx < 50; xx += 9) rect(ctx, xx, 6, 7, 6, '#3a5f86');
    rect(ctx, 51, 6, 6, 8, '#9cc7ec');
    rect(ctx, 56, 16, 2, 2, '#fff3c4');
    for (const wx of [8, 44]) {
      rect(ctx, wx, 18, 7, 6, OUTLINE);
      rect(ctx, wx + 2, 20, 3, 2, '#9aa3b5');
    }
  });
}

const SHIRTS = ['#d9534a', '#3f7fd8', '#2fb3a3', '#f2b33d', '#8a5ac8', '#e0703a', '#4a8a4a', '#f2f2ee'];
const SKIN = ['#f2cfa8', '#d9a87a', '#a8744f', '#f6dcc0'];
const HAIR = ['#3a2a20', '#1e1e24', '#8a5a2a', '#d9b44a', '#6a6a72'];

/** Pedestre NPC (9x16), 2 quadros de passo. Âncora: centro-pés (4, 15). */
export function walkerSprite(look: number, frame: number, christmas: boolean): HTMLCanvasElement {
  const key = `npc:${look % 160}:${frame & 1}:${christmas ? 1 : 0}`;
  return canvas(key, 9, 17, (ctx) => {
    const shirt = SHIRTS[look % SHIRTS.length];
    const skin = SKIN[Math.floor(look / 8) % SKIN.length];
    const hair = HAIR[Math.floor(look / 32) % HAIR.length];
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(1, 15, 7, 2);
    // pernas
    const f = frame & 1;
    rect(ctx, 2 + f, 11, 2, 4, '#34405a');
    rect(ctx, 5 - f, 11, 2, 4, '#34405a');
    // corpo
    rect(ctx, 1, 6, 7, 6, OUTLINE);
    rect(ctx, 2, 6, 5, 5, shirt);
    // cabeça
    rect(ctx, 2, 1, 5, 5, OUTLINE);
    rect(ctx, 3, 2, 3, 4, skin);
    rect(ctx, 2, 1, 5, 2, hair);
    if (christmas) {
      rect(ctx, 2, 0, 5, 2, '#d63a3a');
      rect(ctx, 6, 0, 2, 1, '#f4f8ff');
    }
  });
}

/** Patinho (8x6), 2 quadros (cabeça mexendo). */
export function duckSprite(frame: number, left: boolean): HTMLCanvasElement {
  return canvas(`duck:${frame & 1}:${left ? 1 : 0}`, 8, 6, (ctx) => {
    if (left) {
      ctx.translate(8, 0);
      ctx.scale(-1, 1);
    }
    rect(ctx, 0, 3, 7, 3, '#f4f4ee');
    rect(ctx, 1, 5, 5, 1, '#c9c9c0');
    const hy = frame & 1 ? 1 : 0;
    rect(ctx, 4, hy, 3, 3, '#4f9a4a');
    rect(ctx, 7, hy + 1, 1, 1, '#f2a03a');
  });
}

/** Poste de semáforo com as três lentes (12x30); `state` acende a lente correspondente. */
export function trafficLightSprite(state: 'g' | 'y' | 'r'): HTMLCanvasElement {
  return canvas(`tl:${state}`, 8, 32, (ctx) => {
    rect(ctx, 3, 12, 2, 20, '#596273');
    rect(ctx, 0, 0, 8, 14, OUTLINE);
    rect(ctx, 1, 1, 6, 12, '#3a404c');
    rect(ctx, 2, 1, 4, 3, state === 'r' ? '#ff4a3a' : '#5a2a26');
    rect(ctx, 2, 5, 4, 3, state === 'y' ? '#ffc23a' : '#5a4a22');
    rect(ctx, 2, 9, 4, 3, state === 'g' ? '#4ae06a' : '#22482a');
  });
}

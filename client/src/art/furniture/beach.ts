// Móveis do Resort de praia (lounge com office.json core.loungeAsResort): espreguiçadeira, toalha, guarda-sol,
// coqueiro, bar tiki, pranchas, rede de vôlei, boia/balde/bola e tocha. Mesma convenção de coordenadas de office.ts.
import { ramp, shade } from '../core/color';
import { floorSheet, rectAt, type BufFurniture } from '../core/sprite';
import { contact, frontFace, rngOf, topFace } from './kit';

const FABRIC: Record<string, string> = {
  blue: '#3f7fd8', red: '#e05a5a', yellow: '#f2c14e', teal: '#36b0b0', green: '#4cae6a',
};
const WHITE = '#f6f3ea';
const BAMBOO = ramp('#c9a45c', 0.07);
const WOOD = ramp('#8a5f3c', 0.07);
const STRAW = ramp('#cfa853', 0.07);

/** Espreguiçadeira 1x1 (encosto ao norte, apoio de pés ao sul): quem senta fica na almofada. */
export function sunLounger(variant: string | undefined): BufFurniture {
  const s = floorSheet(1, 1, 14, 4, 6);
  const b = s.buf;
  const c = ramp(FABRIC[variant ?? 'blue'] ?? FABRIC.blue, 0.08);
  for (const x of [2, 12]) b.rect(x, 12, 2, 3, WOOD.dk);
  // apoio de pés (sai um pouco do tile)
  b.rect(3, 13, 10, 4, c.base);
  b.hline(3, 12, 13, c.lt);
  b.hline(3, 12, 16, c.dk);
  for (let x = 3; x < 13; x += 4) b.vline(x, 14, 15, WHITE);
  // almofada do assento
  b.rect(2, 4, 12, 10, c.lt);
  b.hline(2, 13, 4, c.hi);
  for (let y = 6; y < 13; y += 3) b.hline(2, 13, y, WHITE);
  b.hline(2, 13, 13, c.dk);
  b.vline(13, 4, 13, c.dk);
  // encosto inclinado + travesseiro
  b.rect(3, -9, 10, 13, c.base);
  b.hline(4, 11, -10, c.lt);
  for (let y = -7; y < 3; y += 3) b.hline(3, 12, y, WHITE);
  b.vline(12, -9, 3, c.dk);
  b.rect(4, -8, 8, 3, '#fbf8ef');
  b.hline(4, 11, -6, '#d9d3c2');
  b.outline();
  contact(b, 1, 14, 14, 4, 0.22);
  return { base: s };
}

/** Toalha de praia 1x1 (listras), estendida na areia. */
export function beachTowel(variant: string | undefined): BufFurniture {
  const s = floorSheet(1, 1, 2, 2, 2);
  const b = s.buf;
  const c = ramp(FABRIC[variant ?? 'red'] ?? FABRIC.red, 0.08);
  b.rect(1, 1, 14, 13, c.base);
  b.hline(1, 14, 1, c.lt);
  for (let y = 3; y < 13; y += 4) {
    b.hline(1, 14, y, WHITE);
    b.hline(1, 14, y + 1, WHITE);
  }
  b.hline(1, 14, 13, c.dk);
  b.vline(14, 1, 13, c.dk);
  for (let x = 1; x < 15; x += 2) {
    b.set(x, 0, c.lt);
    b.set(x, 14, c.dk);
  }
  b.outline();
  contact(b, 0, 12, 16, 3, 0.18);
  return { base: s };
}

/** Guarda-sol listrado: haste no tile, copa larga. */
export function beachUmbrella(variant: string | undefined): BufFurniture {
  const s = floorSheet(1, 1, 36, 14, 4);
  const b = s.buf;
  const c = ramp(FABRIC[variant ?? 'red'] ?? FABRIC.red, 0.08);
  b.vline(8, -18, 13, '#d8d2c4');
  b.vline(9, -18, 13, '#a9a396');
  b.ellipse(8, 14, 4, 1.5, '#8a5f3c');
  const cx = 8.5;
  const x0 = Math.round(cx - 22);
  for (let y = -30; y <= -16; y++) {
    const ny = (y + 16) / 14;
    const half = 22 * Math.sqrt(Math.max(0, 1 - ny * ny));
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) {
      const stripe = Math.floor((x - x0) / 5) % 2 === 0;
      b.set(x, y, stripe ? (y < -26 ? c.lt : c.base) : WHITE);
    }
  }
  for (let x = x0; x <= Math.round(cx + 22); x++) {
    const stripe = Math.floor((x - x0) / 5) % 2 === 0;
    const k = (x - x0) % 5;
    b.set(x, -15, stripe ? c.dk : '#d9d3c2');
    if (k > 0 && k < 4) b.set(x, -14, stripe ? c.dk : '#d9d3c2');
  }
  b.rect(8, -32, 2, 1, '#e8c066');
  b.outline();
  b.shadow(10, 14, 13, 3.5, '#5a4a2e', 0.18);
  return { base: s };
}

/** Coqueiro: tronco curvo com anéis, copa de folhas e cocos. A semente muda a inclinação. */
export function palmTree(seed: number): BufFurniture {
  const s = floorSheet(1, 1, 62, 16, 3);
  const b = s.buf;
  const lean = [-5, 4, 0][seed % 3];
  const topX = 8 + lean;
  const topY = -44;
  b.shadow(9, 14, 8, 2.5, '#5a4a2e', 0.2);
  const bark = ramp('#9a6e43', 0.07);
  for (let y = 14; y >= topY; y--) {
    const t = (14 - y) / (14 - topY);
    const x = Math.round(8 + lean * t * t);
    b.rect(x - 1, y, 3, 1, y % 4 === 0 ? bark.dk : bark.base);
    b.set(x - 1, y, bark.lt);
  }
  const g = ramp('#3f9a4f', 0.08);
  const dark = ramp('#2a7a40', 0.08);
  // [dx final, dy do arco, atrás?]
  const fronds: [number, number, number][] = [
    [-22, 4, 1], [22, 4, 1], [-16, -8, 1], [16, -8, 1], [-18, 8, 0], [18, 8, 0], [0, -14, 0], [-8, 12, 0], [9, 12, 0],
  ];
  for (const [dx, dy, back] of fronds) {
    const m = back ? dark : g;
    let px = topX;
    let py = topY;
    for (let j = 1; j <= 12; j++) {
      const t = j / 12;
      const x = Math.round(topX + dx * t);
      const y = Math.round(topY + dy * t * (1 - t * 0.2) - 8 * t * (1 - t) * 1 + 14 * t * t);
      b.line(px, py, x, y, m.base, 2);
      if (j % 2 === 0) {
        b.set(x, y + 2, m.dk);
        b.set(x + (dx < 0 ? -1 : 1), y + 1, m.lt);
      }
      px = x;
      py = y;
    }
  }
  b.rect(topX - 2, topY - 1, 5, 3, g.lt);
  for (const [x, y] of [[-2, 2], [1, 3], [3, 1]] as const) b.rect(topX + x, topY + y, 2, 2, '#6b4226');
  b.outline();
  return { base: s };
}

/** Bar tiki 3x1: balcão de bambu, teto de palha, drinks, cocos e garrafas. */
export function tikiBar(seed: number): BufFurniture {
  const s = floorSheet(3, 1, 46, 6, 4);
  const b = s.buf;
  const W = 48;
  const r = rngOf(seed, 3);
  for (const x of [1, W - 4]) {
    b.rect(x, -30, 3, 44, BAMBOO.base);
    b.vline(x, -30, 13, BAMBOO.lt);
    for (let y = -22; y < 12; y += 10) b.hline(x, x + 2, y, BAMBOO.dk);
  }
  b.rect(4, -12, W - 8, 2, WOOD.base);
  const bottle = ['#3b8a5a', '#a8543a', '#d8b04a', '#4f93e0', '#e05a8a'];
  for (let i = 0; i < 9; i++) {
    const x = 6 + i * 4;
    const col = bottle[Math.floor(r() * bottle.length)];
    b.rect(x, -19, 2, 7, col);
    b.set(x, -20, col);
    b.set(x, -19, shade(col, 0.2));
  }
  frontFace(b, 1, 5, W - 2, 10, BAMBOO);
  for (let x = 4; x < W - 2; x += 4) b.vline(x, 6, 13, BAMBOO.dk);
  b.hline(1, W - 2, 8, BAMBOO.lt);
  topFace(b, 0, -2, W, 7, WOOD);
  b.hline(0, W - 1, 4, WOOD.hi);
  const drinks = ['#ff7a45', '#ff4d8d', '#ffd04a', '#5fd0e0'];
  [7, 19, 33].forEach((x, i) => {
    const col = drinks[(i + Math.floor(r() * 4)) % drinks.length];
    b.rect(x, -8, 5, 3, col);
    b.hline(x + 1, x + 3, -5, col);
    b.hline(x, x + 4, -9, '#e9f6fb');
    b.vline(x + 2, -5, -3, '#e9f6fb');
    b.line(x + 1, -9, x + 3, -13, '#ffffff');
    b.set(x + 3, -13, '#e05a5a');
    b.set(x + 4, -10, '#ffd04a');
  });
  b.ellipse(27, -5, 3, 2.5, '#6b4226');
  b.set(26, -6, '#8a5f3c');
  b.line(28, -7, 30, -11, '#e05a5a');
  b.ellipse(41, -5, 3, 3, '#f2b83c');
  b.rect(40, -11, 2, 3, '#3f9a4f');
  b.set(39, -10, '#3f9a4f');
  b.set(42, -10, '#3f9a4f');
  // teto de palha com franja
  b.rect(-3, -38, W + 6, 9, STRAW.base);
  b.hline(-3, W + 2, -38, STRAW.lt);
  b.rect(-5, -30, W + 10, 4, STRAW.dk);
  for (let x = -5; x < W + 5; x += 3) {
    const h = 2 + Math.floor(r() * 4);
    b.rect(x, -26, 2, h, STRAW.dk);
    b.set(x, -26 + h, STRAW.dd);
  }
  for (let y = -36; y < -29; y += 3) for (let x = -2; x < W + 2; x += 5) b.hline(x, x + 2, y, STRAW.lt);
  b.rect(16, -27, 16, 5, WOOD.dk);
  b.hline(16, 31, -27, WOOD.base);
  for (const x of [19, 22, 25, 28]) b.rect(x, -25, 2, 2, '#f4efe2');
  b.outline();
  contact(b, 0, 13, W, 4, 0.22);
  return { base: s };
}

/** Pranchas de surf em pé num suporte de madeira. */
export function surfboardRack(seed: number): BufFurniture {
  const s = floorSheet(1, 1, 36, 4, 3);
  const b = s.buf;
  const r = rngOf(seed, 9);
  const cols = ['#ff7a45', '#36b0b0', '#f2c14e', '#e05a8a', '#4f93e0', '#8d66cf'];
  b.rect(1, 9, 14, 2, WOOD.base);
  b.rect(2, 6, 2, 8, WOOD.dk);
  b.rect(12, 6, 2, 8, WOOD.dk);
  [3, 7, 11].forEach((x, i) => {
    const col = cols[Math.floor(r() * cols.length)];
    const h = 26 - i * 2 + (i === 1 ? 4 : 0);
    const top = 12 - h;
    for (let y = top; y < 12; y++) {
      const t = (y - top) / h;
      b.rect(x + (t < 0.12 ? 1 : 0), y, t < 0.12 ? 1 : t < 0.2 ? 2 : 3, 1, col);
    }
    b.vline(x + 1, top + 3, 11, '#ffffff');
    b.set(x + 1, top + 1, shade(col, 0.2));
  });
  b.outline();
  contact(b, 1, 12, 14, 3, 0.22);
  return { base: s };
}

/** Rede de vôlei de praia 3x1: dois postes, rede quadriculada e faixa branca no topo. */
export function volleyballNet(): BufFurniture {
  const s = floorSheet(3, 1, 30, 6, 4);
  const b = s.buf;
  const W = 48;
  for (const x of [2, W - 4]) {
    b.rect(x, -18, 3, 31, '#c9ced6');
    b.vline(x, -18, 13, '#eef0f4');
    b.vline(x + 2, -18, 13, '#8a919e');
    b.rect(x - 1, 11, 5, 3, '#6d7583');
  }
  b.rect(5, -16, W - 9, 11, 'rgba(240,244,250,0.22)');
  for (let x = 5; x < W - 4; x += 2) b.vline(x, -15, -6, 'rgba(250,250,250,0.7)');
  for (let y = -14; y < -5; y += 2) b.hline(5, W - 5, y, 'rgba(250,250,250,0.7)');
  b.rect(5, -17, W - 9, 2, WHITE);
  b.hline(5, W - 5, -5, '#d9d3c2');
  b.outline();
  contact(b, 1, 12, W - 2, 3, 0.2);
  return { base: s };
}

/** Boia, balde com pá ou bola de praia. */
export function beachProps(variant: string | undefined): BufFurniture {
  const s = floorSheet(1, 1, 8, 4, 3);
  const b = s.buf;
  const v = variant ?? 'ring';
  if (v === 'ring') {
    b.ellipse(8, 9, 7, 4.5, '#e05a5a');
    for (let x = 2; x < 15; x += 4) b.rect(x, 5, 2, 9, WHITE);
    b.ellipse(8, 9, 3.5, 2, '#e9d8a8');
    b.hline(3, 12, 5, '#ff8b8b');
  } else if (v === 'bucket') {
    b.rect(2, 8, 6, 5, '#d9b878');
    b.rect(3, 6, 4, 2, '#d9b878');
    b.set(4, 5, '#e05a5a');
    b.hline(4, 6, 8, '#b8965a');
    b.rect(9, 6, 5, 7, '#f2c14e');
    b.hline(9, 13, 6, '#ffe07a');
    b.hline(9, 13, 12, '#c9962f');
    b.line(12, 4, 14, 0, '#4f93e0');
    b.rect(13, -1, 2, 3, '#4f93e0');
  } else {
    b.ellipse(8, 8, 5.5, 5.5, WHITE);
    for (const [x0, col] of [[3, '#e05a5a'], [7, '#4f93e0'], [11, '#f2c14e']] as const) {
      for (let y = 3; y < 14; y++) {
        const ny = (y + 0.5 - 8) / 5.5;
        const lim = Math.sqrt(Math.max(0, 1 - ny * ny));
        for (let x = x0 - 1; x <= x0 + 2; x++) if (Math.abs(x + 0.5 - 8) / 5.5 < lim) b.set(x, y, col);
      }
    }
    b.set(6, 5, '#ffffff');
  }
  b.outline();
  contact(b, 1, 11, 14, 3, 0.2);
  return { base: s };
}

/** Tocha tiki de bambu com chama (rects.glow marca a chama para a luz noturna). */
export function tikiTorch(): BufFurniture {
  const s = floorSheet(1, 1, 36, 4, 3);
  const b = s.buf;
  b.rect(7, -12, 3, 25, BAMBOO.base);
  b.vline(7, -12, 12, BAMBOO.lt);
  for (const y of [-6, 2, 9]) b.hline(7, 9, y, BAMBOO.dk);
  b.ellipse(8, 14, 4, 1.4, WOOD.dk);
  b.rect(5, -16, 7, 4, '#6b4226');
  b.hline(5, 11, -16, '#8a5f3c');
  b.rect(6, -22, 5, 6, '#ff8a2a');
  b.rect(7, -26, 3, 5, '#ffb52a');
  b.set(8, -28, '#ffd860');
  b.rect(8, -21, 1, 4, '#fff1a8');
  b.outline();
  contact(b, 4, 13, 8, 3, 0.2);
  s.rects = { glow: rectAt(s, 5, -24, 6, 8) };
  return { base: s };
}

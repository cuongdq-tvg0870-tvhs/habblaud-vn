// Móveis das salas temáticas (Đại ca, resort, layoff, pesquisa): mesa de diretor, cadeira de couro, cofre, vitrine de
// troféus, carrinho de chá, globo e caixas de papelão. Mesma convenção de coordenadas de office.ts.
import { ramp, type Ramp } from '../core/color';
import { floorSheet, type BufFurniture } from '../core/sprite';
import type { PixelBuf } from '../core/pixbuf';
import { M, contact, frontFace, mug, monitorBack, papers, pencilCup, photoFrame, topFace, underRect, woodGrain } from './kit';

const GOLD = ramp('#d8b04a', 0.09);
const MAHOGANY = ramp('#5a3a2e', 0.06);
const LEATHER = ramp('#2c2a30', 0.06);

/** Troféu dourado (5x6 px) com o topo em (x, y). */
function cup(b: PixelBuf, x: number, y: number): void {
  b.rect(x, y, 5, 3, GOLD.base);
  b.hline(x, x + 4, y, GOLD.hi);
  b.set(x - 1, y + 1, GOLD.dk);
  b.set(x + 5, y + 1, GOLD.dk);
  b.set(x + 1, y + 1, GOLD.hi);
  b.hline(x + 1, x + 3, y + 3, GOLD.dk);
  b.vline(x + 2, y + 3, y + 4, GOLD.dk);
  b.rect(x + 1, y + 5, 3, 1, '#7a5a2a');
}

/** Mesa de diretor 4x1: madeira escura, painel frontal com frisos dourados, plaquinha "ĐẠI CA" voltada para a sala. */
export function bossDesk(): BufFurniture {
  const s = floorSheet(4, 1, 16);
  const b = s.buf;
  // pernas/painel frontal
  frontFace(b, 1, 6, 62, 9, MAHOGANY);
  b.hline(1, 62, 7, GOLD.base);
  for (const x of [4, 24, 38, 58]) b.vline(x, 8, 13, MAHOGANY.dd);
  for (const x of [8, 28]) {
    b.rect(x, 9, 6, 3, MAHOGANY.lt);
    b.hline(x + 2, x + 3, 10, GOLD.base);
  }
  // tampo
  topFace(b, 0, -4, 64, 11, MAHOGANY);
  woodGrain(b, 1, -3, 62, 8, MAHOGANY, 3);
  b.hline(0, 63, 6, GOLD.dk);
  // couro de apoio no centro
  b.rect(20, -2, 24, 7, LEATHER.base);
  b.hline(20, 43, -2, LEATHER.lt);
  // objetos: verso do monitor, retrato, caneca, papéis, porta-lápis
  monitorBack(b, 24, -14, 16, 10, 'mid');
  photoFrame(b, 6, -6);
  papers(b, 47, -3, 7, 5, 'dark');
  mug(b, 56, -3, '#f4f2ee');
  pencilCup(b, 12, -3);
  // plaquinha dourada na borda frontal
  b.rect(27, 2, 10, 3, GOLD.base);
  b.hline(27, 36, 2, GOLD.hi);
  b.hline(27, 36, 4, GOLD.dk);
  for (const x of [29, 31, 33, 35]) b.set(x, 3, '#6b4a1f');
  b.outline();
  contact(b, -1, 13, 66, 4, 0.22);
  underRect(b, 4, 15, 56, 2, 'rgba(30,34,52,0.2)');
  return { base: s };
}

/** Poltrona de diretor (couro preto com frisos dourados), encosto alto ao norte, de frente para a câmera. */
export function bossChair(): BufFurniture {
  const s = floorSheet(1, 1, 18);
  const b = s.buf;
  const c: Ramp = LEATHER;
  // base
  b.hline(3, 12, 13, '#565d6b');
  b.rect(7, 9, 2, 4, '#a3aab6');
  for (const [x, y] of [[2, 14], [13, 14], [5, 15], [10, 15]] as const) b.set(x, y, '#23262e');
  // encosto alto
  b.rect(2, -13, 12, 17, c.base);
  b.hline(3, 12, -14, c.lt);
  b.hline(2, 13, -13, GOLD.base);
  b.rect(4, -11, 8, 11, c.lt);
  for (const y of [-9, -5, -1]) b.hline(4, 11, y, c.dk);
  b.vline(8, -11, 0, c.dk);
  b.set(5, -11, c.hi);
  b.vline(13, -13, 3, c.dd);
  // braços e assento
  b.rect(2, 5, 12, 5, c.lt);
  b.hline(3, 12, 5, c.hi);
  b.hline(2, 13, 9, c.dk);
  for (const x of [0, 14]) {
    b.rect(x, 2, 2, 7, '#3a342f');
    b.hline(x, x + 1, 2, GOLD.base);
  }
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  return { base: s };
}

export function safe(): BufFurniture {
  const s = floorSheet(1, 1, 16);
  const b = s.buf;
  const m = ramp('#4a5262', 0.06);
  topFace(b, 1, -6, 14, 4, m);
  frontFace(b, 1, -2, 14, 17, m);
  b.vline(1, -2, 14, m.hi);
  // porta com moldura e disco giratório dourado
  b.rect(3, 0, 10, 12, m.dk);
  b.rect(4, 1, 8, 10, m.lt);
  b.ellipse(8, 6, 2.6, 2.6, GOLD.base);
  b.set(7, 5, GOLD.hi);
  b.set(8, 6, '#6b4a1f');
  b.hline(9, 10, 6, GOLD.dk);
  b.rect(11, 4, 1, 4, '#c3c9d2');
  // dobradiças e pés
  for (const y of [2, 9]) b.set(3, y, '#c3c9d2');
  b.rect(2, 15, 2, 1, '#23262e');
  b.rect(12, 15, 2, 1, '#23262e');
  b.outline();
  contact(b, 0, 13, 16, 4, 0.24);
  return { base: s };
}

export function trophyCabinet(): BufFurniture {
  const s = floorSheet(2, 1, 26);
  const b = s.buf;
  topFace(b, 0, -16, 32, 4, MAHOGANY);
  frontFace(b, 0, -12, 32, 28, MAHOGANY);
  // interior escuro com vidro
  b.rect(2, -10, 28, 25, '#2a2530');
  for (const y of [-3, 5, 13]) b.hline(2, 29, y, MAHOGANY.lt);
  // troféus
  [4, 13, 22].forEach((x) => cup(b, x, -9));
  [8, 18].forEach((x) => cup(b, x, -1));
  [5, 14, 23].forEach((x, i) => {
    if (i === 1) {
      b.rect(x, 9, 6, 4, '#f4efe2');
      b.hline(x, x + 5, 9, '#c9ced6');
    } else cup(b, x, 7);
  });
  // reflexo do vidro
  for (let i = 0; i < 6; i++) b.set(4 + i * 2, -10 + i * 2, 'rgba(255,255,255,0.35)');
  b.vline(16, -10, 14, MAHOGANY.base);
  b.outline();
  contact(b, 0, 13, 32, 4, 0.22);
  return { base: s };
}

/** Carrinho de bar/chá: bule, xícaras e garrafas. */
export function barCart(): BufFurniture {
  const s = floorSheet(1, 1, 14);
  const b = s.buf;
  for (const x of [2, 12]) b.rect(x, 2, 2, 13, MAHOGANY.dk);
  topFace(b, 1, -1, 14, 4, MAHOGANY);
  b.rect(2, 8, 12, 2, MAHOGANY.base);
  b.hline(2, 13, 8, MAHOGANY.lt);
  // garrafas na prateleira de baixo
  b.rect(4, 4, 2, 4, '#3b8a5a');
  b.rect(7, 3, 2, 5, '#a8543a');
  b.rect(10, 4, 2, 4, '#e8dfc8');
  // bule de chá em cima
  b.rect(3, -6, 6, 4, '#f4f2ee');
  b.hline(4, 7, -7, '#c9ced6');
  b.rect(9, -5, 2, 1, '#f4f2ee');
  b.set(2, -5, '#c9ced6');
  b.set(2, -4, '#c9ced6');
  b.set(5, -8, GOLD.base);
  // xícara
  b.rect(11, -4, 3, 3, '#f4f2ee');
  b.set(11, -4, '#6b4226');
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  return { base: s };
}

export function globe(): BufFurniture {
  const s = floorSheet(1, 1, 18);
  const b = s.buf;
  b.ellipse(8, 14, 4.5, 1.6, MAHOGANY.dk);
  b.rect(7, 8, 2, 6, MAHOGANY.base);
  b.vline(8, 8, 13, MAHOGANY.dk);
  // esfera: oceano + continentes
  b.ellipse(8, -1, 7, 7, '#3b78c8');
  b.ellipse(8, -1.4, 6, 6, '#4f93e0');
  for (const [x, y, w, h] of [[4, -5, 4, 3], [9, -4, 3, 4], [6, 0, 3, 4], [10, 1, 3, 2], [3, 0, 2, 2]] as const) b.rect(x, y, w, h, '#5fae5a');
  b.set(5, -6, '#bfe0ff');
  b.set(6, -7, '#bfe0ff');
  // aro dourado inclinado
  b.line(2, 4, 13, -6, GOLD.base);
  b.outline();
  contact(b, 3, 13, 10, 3, 0.22);
  return { base: s };
}

/** Caixa de papelão (assento improvisado no Layoff). */
export function cardboardBox(): BufFurniture {
  const s = floorSheet(1, 1, 8);
  const b = s.buf;
  topFace(b, 1, 1, 14, 5, M.cardboard);
  frontFace(b, 1, 6, 14, 9, M.cardboard);
  b.rect(7, 1, 2, 5, '#e9d9b0');
  b.vline(8, 6, 9, '#e9d9b0');
  b.rect(3, 10, 4, 3, '#f4efe2');
  b.hline(4, 6, 11, '#8a8174');
  b.vline(1, 6, 14, M.cardboard.lt);
  b.outline();
  contact(b, 0, 13, 16, 3, 0.22);
  return { base: s };
}

/** Pilha de caixas de papelão (decoração alta, bloqueia). */
export function cardboardStack(): BufFurniture {
  const s = floorSheet(1, 1, 20);
  const b = s.buf;
  const box = (x: number, y: number, w: number, h: number, tape: boolean) => {
    topFace(b, x, y, w, 3, M.cardboard);
    frontFace(b, x, y + 3, w, h - 3, M.cardboard);
    if (tape) {
      b.rect(x + Math.floor(w / 2) - 1, y, 2, 3, '#e9d9b0');
      b.vline(x + Math.floor(w / 2), y + 3, y + h - 3, '#e9d9b0');
    }
  };
  box(1, 6, 14, 10, true);
  box(3, -3, 11, 9, false);
  box(5, -11, 8, 8, true);
  b.rect(4, 10, 4, 3, '#f4efe2');
  b.outline();
  contact(b, 0, 13, 16, 3, 0.24);
  return { base: s };
}

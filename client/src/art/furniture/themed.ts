// Đồ cho các phòng ban theo chủ đề (ops, kanban, thư viện, hacker, studio, lab). Pixel procedural, cùng quy ước toạ độ với office.ts/boss.ts.
import { ramp, shade } from '../core/color';
import type { PixelBuf } from '../core/pixbuf';
import { floorSheet, rectAt, wallSheet, type BufFurniture } from '../core/sprite';
import { M, contact, frontFace, topFace, underRect, woodGrain } from './kit';

/** Sombra suave projetada na parede. */
function wallShadow(b: PixelBuf, x: number, y: number, w: number, h: number): void {
  for (let yy = y + 1; yy <= y + h; yy++) b.under(x + w, yy, 'rgba(30,34,52,0.16)');
  for (let xx = x + 1; xx <= x + w; xx++) b.under(xx, y + h, 'rgba(30,34,52,0.16)');
}

/** Khung bảng treo tường + nền; trả về vùng trong (x, y, w, h). */
function board(b: PixelBuf, x: number, y: number, w: number, h: number, frame: string, bg: string): void {
  b.rect(x, y, w, h, frame);
  b.hline(x, x + w - 1, y, shade(frame, 0.2));
  b.hline(x, x + w - 1, y + h - 1, shade(frame, -0.25));
  b.rect(x + 1, y + 1, w - 2, h - 2, bg);
}

// ------------------------------------------------------------------ tường

/** Dãy màn hình lớn của phòng chỉ huy (4 tile): biểu đồ xanh, bản đồ, đèn trạng thái xanh/vàng/đỏ. */
export function opsScreens(): BufFurniture {
  const s = wallSheet(4);
  const b = s.buf;
  const x = 1;
  const y = -28;
  b.rect(x, y, 62, 22, '#1d2230');
  b.hline(x, x + 61, y, '#3a4256');
  const screens: [number, string][] = [[0, 'graph'], [1, 'map'], [2, 'bars'], [3, 'radar']];
  for (const [i, kind] of screens) {
    const sx = x + 2 + i * 15;
    b.rect(sx, y + 2, 13, 15, '#0b1a26');
    b.hline(sx, sx + 12, y + 2, '#2d4a63');
    if (kind === 'graph') {
      b.line(sx + 1, y + 14, sx + 4, y + 9, '#4cf0a0');
      b.line(sx + 4, y + 9, sx + 7, y + 12, '#4cf0a0');
      b.line(sx + 7, y + 12, sx + 11, y + 5, '#4cf0a0');
    } else if (kind === 'map') {
      b.rect(sx + 2, y + 5, 4, 3, '#2f8f6a');
      b.rect(sx + 7, y + 8, 4, 4, '#2f8f6a');
      b.set(sx + 4, y + 6, '#ffd24a');
      b.set(sx + 9, y + 10, '#ff5a5a');
    } else if (kind === 'bars') {
      for (let k = 0; k < 5; k++) b.rect(sx + 1 + k * 2, y + 15 - (3 + ((k * 5) % 7)), 1, 3 + ((k * 5) % 7), k % 2 ? '#4aa3f0' : '#7fd0ff');
    } else {
      b.ellipse(sx + 6, y + 9, 5, 5, '#0f3a33');
      b.ellipse(sx + 6, y + 9, 2.5, 2.5, '#124c43');
      b.line(sx + 6, y + 9, sx + 10, y + 6, '#4cf0a0');
      b.set(sx + 3, y + 7, '#4cf0a0');
    }
  }
  // đèn trạng thái dưới các màn hình
  const leds = ['#4cf06a', '#4cf06a', '#ffd24a', '#4cf06a', '#ff5a5a', '#4cf06a', '#ffd24a', '#4cf06a'];
  leds.forEach((c, i) => {
    b.set(x + 4 + i * 7, y + 19, c);
    b.set(x + 5 + i * 7, y + 19, c);
  });
  b.outline();
  wallShadow(b, x - 1, y - 1, 64, 24);
  s.rects = { tv: rectAt(s, x + 2, y + 2, 58, 15) };
  return { base: s };
}

/** Bản đồ thế giới (3 tile): nền biển tối, lục địa, chấm vị trí. */
export function worldMap(): BufFurniture {
  const s = wallSheet(3);
  const b = s.buf;
  board(b, 2, -27, 44, 19, '#3a4256', '#12263a');
  const land = '#3d8f5e';
  for (const [x, y, w, h] of [[6, -23, 8, 5], [8, -18, 4, 6], [18, -24, 5, 4], [19, -20, 6, 8], [28, -24, 9, 5], [31, -19, 5, 4], [37, -14, 4, 3]] as const) b.rect(x, y, w, h, land);
  for (const [x, y, c] of [[9, -21, '#ff5a5a'], [21, -22, '#ffd24a'], [32, -22, '#4cf0a0'], [10, -15, '#4cf0a0'], [38, -13, '#ff5a5a']] as const) {
    b.set(x, y, c);
    b.set(x + 1, y, shade(c, 0.3));
  }
  for (let x = 6; x < 44; x += 8) b.vline(x, -26, -10, 'rgba(120,180,230,0.12)');
  b.outline();
  wallShadow(b, 1, -28, 46, 21);
  return { base: s };
}

/** Tường thẻ kanban (3 tile): 3 cột To do / Doing / Done phủ thẻ dán màu. */
export function kanbanWall(): BufFurniture {
  const s = wallSheet(3);
  const b = s.buf;
  board(b, 2, -28, 44, 21, '#8a6a4a', '#f4f1e8');
  const colors = ['#f2c14e', '#e47aa8', '#4aa3f0', '#4cae6a', '#ec8a3c', '#8d66cf'];
  const heads = ['#e05a5a', '#f2c14e', '#4cae6a'];
  for (let c = 0; c < 3; c++) {
    const cx = 4 + c * 14;
    b.rect(cx, -26, 12, 2, heads[c]);
    if (c) b.vline(cx - 1, -26, -9, '#d4cfc0');
    const n = 3 - c + (c === 1 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const col = colors[(c * 2 + k) % colors.length];
      b.rect(cx, -23 + k * 5, 11, 4, col);
      b.hline(cx, cx + 10, -23 + k * 5, shade(col, 0.25));
      b.hline(cx + 2, cx + 7, -21 + k * 5, 'rgba(30,34,52,0.35)');
    }
  }
  b.outline();
  wallShadow(b, 1, -29, 46, 23);
  s.rects = { board: rectAt(s, 4, -26, 40, 17) };
  return { base: s };
}

/** Đồng hồ đếm ngược LED đỏ (2 tile): "00:42:17". */
export function countdown(): BufFurniture {
  const s = wallSheet(2);
  const b = s.buf;
  board(b, 2, -22, 28, 12, '#23262f', '#1a0c0e');
  const seg: Record<string, string> = {
    '0': '111101101101111', '4': '101101111001001', '2': '111001111100111', '1': '010110010010111', '7': '111001001001001', '3': '111001111001111',
  };
  let x = 4;
  for (const ch of '004217') {
    const p = seg[ch];
    for (let i = 0; i < 15; i++) if (p[i] === '1') b.set(x + (i % 3), -20 + Math.floor(i / 3) * 1 + 0, '#ff3b3b');
    x += ch === '1' ? 4 : 4;
    if (x === 12 || x === 20) {
      b.set(x, -17, '#ff3b3b');
      b.set(x, -15, '#ff3b3b');
      x += 2;
    }
  }
  b.outline();
  wallShadow(b, 1, -23, 30, 14);
  return { base: s };
}

/** Lịch treo tường (1 tile) với các ngày đánh dấu đỏ. */
export function calendar(): BufFurniture {
  const s = wallSheet(1);
  const b = s.buf;
  board(b, 3, -25, 11, 15, '#e6e3da', '#fbfaf6');
  b.rect(3, -25, 11, 4, '#e05a5a');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) b.set(5 + c * 2, -19 + r * 3, (r * 4 + c) % 5 === 2 ? '#e05a5a' : '#9aa1ad');
  b.set(5, -12, '#e05a5a');
  b.set(6, -12, '#e05a5a');
  b.outline();
  wallShadow(b, 2, -26, 13, 17);
  return { base: s };
}

/** Bảng "VIRAL" (2 tile): biểu đồ đi lên, mũi tên và ngôi sao. */
export function viralChart(): BufFurniture {
  const s = wallSheet(2);
  const b = s.buf;
  board(b, 2, -27, 28, 19, '#6d3fb0', '#fdf7ff');
  for (let k = 0; k < 6; k++) b.rect(5 + k * 4, -11 - (2 + k * 2), 3, 2 + k * 2, k > 3 ? '#e05a5a' : '#ec8a3c');
  b.line(5, -14, 27, -24, '#4cae6a', 1);
  b.rect(25, -26, 3, 3, '#4cae6a');
  b.set(26, -27, '#4cae6a');
  b.set(24, -23, '#f2c14e');
  b.set(28, -23, '#f2c14e');
  b.rect(5, -25, 9, 1, '#6d3fb0');
  b.outline();
  wallShadow(b, 1, -28, 30, 21);
  return { base: s };
}

/** Mood board (3 tile): nền nút chai, ảnh/mẫu màu ghim lệch nhau. */
export function moodBoard(): BufFurniture {
  const s = wallSheet(3);
  const b = s.buf;
  board(b, 2, -28, 44, 21, '#a0784c', '#d8b588');
  const cards: [number, number, number, number, string][] = [
    [5, -26, 9, 8, '#e47aa8'], [16, -27, 7, 9, '#4aa3f0'], [25, -25, 9, 6, '#f2c14e'], [36, -26, 8, 9, '#4cae6a'],
    [6, -16, 7, 7, '#8d66cf'], [15, -17, 10, 8, '#ec8a3c'], [27, -17, 6, 8, '#36b0b0'], [35, -15, 9, 6, '#e05a5a'],
  ];
  for (const [x, y, w, h, c] of cards) {
    b.rect(x, y, w, h, '#fbfaf6');
    b.rect(x + 1, y + 1, w - 2, h - 3, c);
    b.set(x + 1, y + 1, shade(c, 0.3));
    b.set(x + Math.floor(w / 2), y, '#e05a5a');
  }
  b.line(14, -22, 16, -20, '#7a4a3a');
  b.outline();
  wallShadow(b, 1, -29, 46, 23);
  return { base: s };
}

/** Bảng bug đỏ (3 tile) với con bọ to ở giữa. */
export function bugBoard(): BufFurniture {
  const s = wallSheet(3);
  const b = s.buf;
  board(b, 2, -28, 44, 21, '#7a1f26', '#ffe8e3');
  b.rect(4, -26, 40, 2, '#c0323a');
  const bug = '#2b2f3b';
  b.ellipse(24, -15, 5, 6, '#d63a3a');
  b.ellipse(24, -21, 2.5, 2.5, bug);
  b.vline(24, -20, -10, bug);
  for (const dy of [-18, -15, -12]) {
    b.line(19, dy, 14, dy - 2, bug);
    b.line(29, dy, 34, dy - 2, bug);
  }
  b.line(23, -24, 21, -27, bug);
  b.line(25, -24, 27, -27, bug);
  for (const [x, y] of [[22, -16], [26, -16], [24, -12]] as const) b.set(x, y, bug);
  b.line(6, -12, 12, -12, '#c0323a');
  b.line(36, -12, 42, -12, '#c0323a');
  b.outline();
  wallShadow(b, 1, -29, 46, 23);
  s.rects = { board: rectAt(s, 4, -23, 40, 14) };
  return { base: s };
}

/** Hai lá cờ PASS xanh / FAIL đỏ trên thanh ngang (2 tile). */
export function passFail(): BufFurniture {
  const s = wallSheet(2);
  const b = s.buf;
  b.rect(3, -26, 26, 2, '#6d7583');
  b.hline(3, 28, -26, '#b9c0ca');
  for (const [x, c, ok] of [[5, '#2fae5a', true], [18, '#d63a3a', false]] as const) {
    b.rect(x, -24, 10, 11, c);
    b.hline(x, x + 9, -24, shade(c, 0.3));
    b.hline(x, x + 9, -14, shade(c, -0.3));
    b.set(x + 2, -22, '#ffffff');
    if (ok) {
      b.line(x + 2, -19, x + 4, -17, '#ffffff');
      b.line(x + 4, -17, x + 8, -22, '#ffffff');
    } else {
      b.line(x + 3, -21, x + 7, -16, '#ffffff');
      b.line(x + 7, -21, x + 3, -16, '#ffffff');
    }
  }
  b.outline();
  wallShadow(b, 2, -27, 28, 14);
  return { base: s };
}

// ------------------------------------------------------------------ sàn

/** Bàn điều khiển cong 3x1: mặt bàn đen, dải màn hình + nút bấm + đèn nháy (nhìn từ phía nam). */
export function consoleDesk(): BufFurniture {
  const s = floorSheet(3, 1, 12);
  const b = s.buf;
  const m = ramp('#394155', 0.07);
  frontFace(b, 2, 6, 44, 9, m);
  b.rect(0, 8, 3, 7, m.dk);
  b.rect(45, 8, 3, 7, m.dk);
  topFace(b, 0, -2, 48, 9, m);
  // cánh cong hai đầu (mặt bàn nhô xuống)
  b.rect(0, 6, 3, 3, m.lt);
  b.rect(45, 6, 3, 3, m.lt);
  // dải màn hình nghiêng lên phía sau
  for (let i = 0; i < 3; i++) {
    const x = 3 + i * 14;
    b.rect(x, -10, 12, 8, '#161b26');
    b.rect(x + 1, -9, 10, 6, i === 1 ? '#0f3a33' : '#10283f');
    b.line(x + 2, -5, x + 5, -8, i === 1 ? '#4cf0a0' : '#7fd0ff');
    b.line(x + 5, -8, x + 9, -6, i === 1 ? '#4cf0a0' : '#7fd0ff');
  }
  // nút bấm màu
  const cols = ['#e05a5a', '#f2c14e', '#4cf06a', '#4aa3f0'];
  for (let i = 0; i < 12; i++) b.set(4 + i * 3, 2 + (i % 2), cols[i % 4]);
  b.rect(20, 4, 8, 1, '#6d7583');
  b.outline();
  contact(b, 0, 13, 48, 4, 0.22);
  return { base: s };
}

/** Bàn tròn họp (3x2): mặt tròn gỗ sáng, chân đứng giữa, vài giấy ghi chú. */
export function roundTable(): BufFurniture {
  const s = floorSheet(3, 2, 6);
  const b = s.buf;
  b.shadow(24, 28, 20, 4, '#1c2034', 0.22);
  b.rect(22, 12, 4, 16, '#6d7583');
  b.ellipse(24, 28, 9, 2, '#474d5c');
  b.ellipse(24, 12, 22, 11, M.oakDark.dk);
  b.ellipse(24, 10, 22, 11, M.oak.base);
  b.ellipse(24, 9, 19, 8.5, M.oak.lt);
  b.hline(12, 36, 3, M.oak.hi);
  for (const [x, y, c] of [[12, 6, '#f2c14e'], [30, 8, '#e47aa8'], [22, 12, '#4aa3f0'], [18, 4, '#4cae6a']] as const) {
    b.rect(x, y, 4, 4, c);
    b.hline(x, x + 3, y, shade(c, 0.3));
  }
  b.outline();
  return { base: s };
}

/** Ghế gaming: lưng cao đỏ-đen có sọc, tựa đầu (nền = đệm ngồi, front = lưng che người ngồi). */
export function gamingChair(variant: string | undefined): BufFurniture {
  const c = ramp(variant === 'green' ? '#2fae5a' : variant === 'blue' ? '#3f7fd8' : '#d63a3a', 0.07);
  const base = floorSheet(1, 1, 6);
  const b = base.buf;
  b.rect(7, 10, 2, 4, '#6d7583');
  for (const [x, y] of [[2, 14], [13, 14], [5, 15], [10, 15]] as const) b.set(x, y, '#23262e');
  b.hline(3, 12, 14, '#474d5c');
  b.rect(2, 4, 12, 6, '#23262e');
  b.hline(3, 12, 4, '#3a4256');
  b.hline(2, 13, 9, c.base);
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  const front = floorSheet(1, 1, 18);
  const f = front.buf;
  f.rect(3, -2, 10, 15, '#23262e');
  f.rect(4, -1, 8, 4, c.base);
  f.hline(4, 11, -1, c.hi);
  f.vline(7, 3, 11, c.base);
  f.vline(8, 3, 11, c.lt);
  f.rect(5, 3, 1, 9, c.dk);
  f.rect(10, 3, 1, 9, c.dk);
  f.rect(1, 6, 2, 3, '#3a4256');
  f.rect(13, 6, 2, 3, '#3a4256');
  f.outline();
  return { base, front };
}

/** Máy bán nước tăng lực: thân đen, lon xanh/đỏ/vàng, viền neon. */
export function energyVending(): BufFurniture {
  const s = floorSheet(1, 1, 24);
  const b = s.buf;
  const m = ramp('#23262f', 0.07);
  topFace(b, 0, -23, 16, 3, m);
  frontFace(b, 0, -20, 16, 36, m);
  b.vline(0, -20, 15, m.lt);
  b.rect(2, -18, 9, 22, '#0d1218');
  const cans = ['#38e06a', '#ff4a4a', '#ffd24a', '#39c6ff', '#c94aff'];
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k < 3; k++) {
      const c = cans[(row + k * 2) % cans.length];
      b.rect(3 + k * 3, -17 + row * 4, 2, 3, c);
      b.set(3 + k * 3, -17 + row * 4, '#ffffff');
    }
    b.hline(2, 10, -14 + row * 4, '#2a3340');
  }
  b.rect(2, -18, 9, 1, '#38e06a');
  b.vline(2, -18, 3, '#38e06a');
  b.vline(10, -18, 3, '#c94aff');
  b.rect(12, -16, 3, 12, '#161a22');
  b.rect(13, -15, 1, 2, '#ffd24a');
  b.rect(2, 7, 9, 4, '#0d1218');
  b.outline();
  contact(b, 0, 13, 16, 4, 0.26);
  s.rects = { glow: rectAt(s, 2, -18, 9, 22) };
  return { base: s };
}

/** PC tower có đèn RGB cầu vồng sau kính hông, đặt trên giá. */
export function rgbPc(): BufFurniture {
  const s = floorSheet(1, 1, 14);
  const b = s.buf;
  const m = ramp('#1c2029', 0.07);
  topFace(b, 3, -12, 10, 3, m);
  frontFace(b, 3, -9, 10, 23, m);
  b.vline(3, -9, 13, m.lt);
  b.rect(5, -7, 6, 17, '#0b0e14');
  const rainbow = ['#ff4a4a', '#ff9f3a', '#ffe14a', '#38e06a', '#39c6ff', '#8d66ff', '#ff5ad0'];
  for (let i = 0; i < 7; i++) b.hline(5, 10, -7 + i * 2, rainbow[i]);
  b.rect(6, -4, 4, 4, '#2a3340');
  b.ellipse(8, -2, 1.6, 1.6, '#39c6ff');
  b.rect(5, 12, 6, 1, '#38e06a');
  b.outline();
  contact(b, 2, 13, 12, 3, 0.24);
  return { base: s };
}

/** Kệ sách cao 2x1 có ray thang trượt và nhiều tầng sách. */
export function tallBookshelf(seed: number): BufFurniture {
  const s = floorSheet(2, 1, 30);
  const b = s.buf;
  const w = ramp('#5a3a2e', 0.06);
  topFace(b, 0, -28, 32, 4, w);
  frontFace(b, 0, -24, 32, 40, w);
  b.vline(0, -24, 15, w.lt);
  b.rect(2, -22, 28, 34, w.dd);
  const pal = ['#c0323a', '#2f6fb0', '#2f8f6a', '#d8b04a', '#8d66cf', '#e08a3c', '#e8e2d0', '#36a0a0'];
  for (let shelf = 0; shelf < 4; shelf++) {
    const y0 = -22 + shelf * 9;
    let x = 3;
    let k = (seed * 3 + shelf * 5) | 0;
    while (x < 29) {
      const bw = 2 + ((k * 7) % 3);
      const bh = 6 + ((k * 5) % 3);
      const c = pal[(k * 3 + shelf) % pal.length];
      if (x + bw > 29) break;
      b.rect(x, y0 + 8 - bh, bw, bh, c);
      b.set(x, y0 + 8 - bh, shade(c, 0.3));
      x += bw;
      k++;
    }
    b.hline(2, 29, y0 + 8, w.lt);
  }
  // ray thang bằng đồng
  b.hline(1, 30, -24, '#d8b04a');
  b.hline(1, 30, -23, '#8a6a2a');
  b.outline();
  contact(b, 0, 13, 32, 4, 0.24);
  return { base: s };
}

/** Thang trượt thư viện dựa tường: hai thanh gỗ, bậc ngang, bánh xe đồng. */
export function libraryLadder(): BufFurniture {
  const s = floorSheet(1, 1, 36);
  const b = s.buf;
  const w = ramp('#a06a3a', 0.07);
  b.line(4, -32, 3, 14, w.base, 2);
  b.line(12, -32, 13, 14, w.dk, 2);
  for (let y = -26; y < 14; y += 7) b.rect(4, y, 9, 2, w.lt);
  b.rect(2, -34, 12, 2, '#d8b04a');
  b.rect(2, 14, 3, 2, '#8a6a2a');
  b.rect(12, 14, 3, 2, '#8a6a2a');
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  return { base: s };
}

/** Đèn bàn kiểu thư viện (chụp xanh lá) trên bàn nhỏ. */
export function readingLamp(): BufFurniture {
  const s = floorSheet(1, 1, 10);
  const b = s.buf;
  topFace(b, 1, 6, 14, 4, M.walnut);
  frontFace(b, 1, 9, 14, 6, M.walnut);
  b.rect(7, -1, 2, 8, '#d8b04a');
  b.rect(3, -6, 10, 5, '#1f8f5a');
  b.hline(4, 11, -6, '#4cf0a0');
  b.hline(3, 12, -2, '#14663f');
  b.rect(5, 5, 6, 2, '#d8b04a');
  b.rect(2, 3, 3, 3, '#f4efe2');
  b.outline();
  contact(b, 0, 13, 16, 4, 0.22);
  s.rects = { glow: rectAt(s, 3, -6, 10, 5) };
  return { base: s };
}

/** Quả địa cầu lớn trên giá gỗ có vòng đồng (cao ~2 tile). */
export function bigGlobe(): BufFurniture {
  const s = floorSheet(1, 1, 30);
  const b = s.buf;
  const w = ramp('#5a3a2e', 0.06);
  b.ellipse(8, 14, 6, 2, w.dk);
  b.rect(7, 4, 2, 10, w.base);
  b.ellipse(8, -10, 11, 11, '#2a5fa8');
  b.ellipse(8, -11, 10, 10, '#3f86d8');
  for (const [x, y, ww, h] of [[0, -18, 7, 5], [3, -13, 4, 7], [9, -19, 6, 5], [10, -13, 5, 7], [4, -7, 3, 3], [12, -6, 3, 2]] as const) b.rect(x, y, ww, h, '#5fae5a');
  b.set(2, -18, '#bfe0ff');
  b.set(3, -19, '#bfe0ff');
  b.line(-2, 0, 18, -22, '#d8b04a');
  b.line(-1, 0, 19, -22, '#8a6a2a');
  b.outline();
  contact(b, 2, 13, 12, 3, 0.22);
  return { base: s };
}

/** Kính hiển vi trên bàn gỗ nhỏ. */
export function microscope(): BufFurniture {
  const s = floorSheet(1, 1, 12);
  const b = s.buf;
  topFace(b, 1, 6, 14, 4, M.oak);
  frontFace(b, 1, 9, 14, 6, M.oak);
  b.rect(3, 4, 8, 2, '#23262e');
  b.line(5, 3, 9, -8, '#c3c9d2', 3);
  b.rect(9, -10, 4, 4, '#474d5c');
  b.rect(8, 0, 6, 1, '#6d7583');
  b.set(11, 0, '#38e06a');
  b.line(10, -3, 8, 2, '#2a3340');
  b.outline();
  contact(b, 0, 13, 16, 4, 0.22);
  return { base: s };
}

/** Ring light trên chân tripod: vòng sáng trắng ấm. */
export function ringLight(): BufFurniture {
  const s = floorSheet(1, 1, 30);
  const b = s.buf;
  b.line(8, 2, 3, 14, '#474d5c');
  b.line(8, 2, 13, 14, '#474d5c');
  b.line(8, 2, 8, 14, '#6d7583');
  b.vline(8, -12, 2, '#6d7583');
  b.ellipse(8, -14, 9, 9, '#fff3c9');
  b.ellipse(8, -14, 6, 6, undefined);
  b.ellipse(8, -14, 5, 5, '#3a4256');
  b.ellipse(8, -14, 2, 2, '#1c2029');
  b.set(8, -14, '#39c6ff');
  b.hline(3, 7, -21, '#ffffff');
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  s.rects = { glow: rectAt(s, -1, -23, 18, 18) };
  return { base: s };
}

/** Máy quay trên tripod. */
export function cameraTripod(): BufFurniture {
  const s = floorSheet(1, 1, 24);
  const b = s.buf;
  b.line(8, -2, 3, 14, '#474d5c');
  b.line(8, -2, 13, 14, '#474d5c');
  b.line(8, -2, 8, 14, '#6d7583');
  b.rect(3, -12, 11, 8, '#23262e');
  b.hline(4, 12, -12, '#3a4256');
  b.rect(0, -11, 4, 5, '#2a3340');
  b.ellipse(1, -9, 2.5, 2.5, '#1a2a4a');
  b.set(1, -10, '#7fd0ff');
  b.rect(10, -10, 3, 3, '#4aa3f0');
  b.set(13, -12, '#ff3b3b');
  b.rect(5, -16, 6, 3, '#3a4256');
  b.outline();
  contact(b, 1, 13, 14, 3, 0.22);
  return { base: s };
}

/** Bàn thử máy 2x1 (QA): điện thoại/tablet/laptop đang kiểm, kính lúp, đèn pass/fail. */
export function testBench(): BufFurniture {
  const s = floorSheet(2, 1, 14);
  const b = s.buf;
  frontFace(b, 1, 6, 30, 9, M.steel);
  topFace(b, 0, -2, 32, 9, M.white);
  woodGrain(b, 1, -1, 30, 6, M.white, 11);
  // thiết bị: 2 điện thoại + tablet
  for (const [x, c] of [[3, '#4aa3f0'], [8, '#4cf0a0'], [24, '#ff6a5a']] as const) {
    b.rect(x, -8, 4, 7, '#23262e');
    b.rect(x + 1, -7, 2, 5, c);
  }
  b.rect(13, -9, 9, 8, '#23262e');
  b.rect(14, -8, 7, 6, '#10283f');
  b.line(15, -4, 17, -6, '#7fd0ff');
  b.line(17, -6, 19, -5, '#7fd0ff');
  // kính lúp
  b.ellipse(28, -4, 2.5, 2.5, '#6d7583');
  b.ellipse(28, -4, 1.5, 1.5, '#cfe9ff');
  b.line(26, -2, 24, 0, '#6d7583');
  // đèn pass / fail
  b.set(5, 3, '#38e06a');
  b.set(7, 3, '#ff4a4a');
  b.outline();
  contact(b, 0, 13, 32, 4, 0.22);
  underRect(b, 3, 15, 26, 2, 'rgba(30,34,52,0.2)');
  return { base: s };
}

// Lấp hai dải bên (mỗi dải SIDE_W ô) của phòng/khu rộng hơn bố cục thiết kế 16 ô.
// Toạ độ cục bộ THẬT (không dịch ox): dải trái = cột 1..4, dải phải = đối xứng qua giữa phòng.
// Chừa: cột lối đi sát tâm phòng (x0+2 ở dải trái) và hàng 8–9 để đi lại / tới cửa.
import { TILE } from '../constants';
import type { AreaBuilder } from './builder';

export type SideKind = 'work' | 'lounge' | 'cardboard' | 'cafe' | 'garden';

/** Bề rộng thiết kế gốc của bố cục (các dải bên là phần thừa còn lại). */
export const DESIGN_W = 16;
/** Số ô mỗi dải bên cho một phòng rộng W. */
export const sideWidth = (W: number): number => Math.max(0, Math.floor((W - DESIGN_W) / 2));

export interface SideOpts {
  north: boolean;
  deskVariant?: string;
  chairVariant?: string;
  pick: <T>(arr: readonly T[]) => T;
  /** Thứ hạng bắt đầu của bàn làm việc phụ (nhỏ hơn = dùng trước). */
  rank0?: number;
  /** Cửa kiểu hở (copa/lễ tân): thêm vách kính hàng 11 ở dải bên. */
  glass?: boolean;
}

const PLANTS_TALL = ['palm', 'ficus', 'monstera', 'bonsai'] as const;
const PLANTS_SMALL = ['fern', 'succulent', 'flower'] as const;
const POSTERS = ['code', 'coffee', 'rocket', 'cat', 'bug', 'ship_it'] as const;
const BEANBAGS = ['red', 'blue', 'yellow', 'green'] as const;

export function fillSides(b: AreaBuilder, kind: SideKind, o: SideOpts): void {
  const W = b.area.rect.w;
  const S = sideWidth(W);
  if (S < 4) return;
  const savedOx = b.ox;
  b.ox = 0;
  try {
    (['L', 'R'] as const).forEach((side, si) => {
      const L = side === 'L';
      // x trái (x, w) -> x thật; dải phải = gương qua giữa phòng
      const mx = (x: number, w = 1) => (L ? x : W - x - w);
      const dirOf = (d: 'left' | 'right' | 'up' | 'down') => (L ? d : d === 'left' ? 'right' : d === 'right' ? 'left' : d);
      const ord = 0.2 + si * 0.005;
      const f = (k: Parameters<AreaBuilder['furn']>[0], x: number, y: number, v?: string, order = ord) => b.furn(k, mx(x, k === 'bookshelf' || k === 'desk' || k === 'desk_back' || k === 'coffee_table' || k === 'bench' || k === 'trophy_cabinet' ? 2 : k === 'sofa' ? 3 : 1), y, v, { order });
      const plantT = () => o.pick(PLANTS_TALL);
      const plantS = () => o.pick(PLANTS_SMALL);

      // ---- tường bắc: tranh/cửa sổ/poster (cột 1–4 trái; đối xứng bên phải)
      const wcx = (cx: number) => (L ? cx : W - cx);
      // chỉ treo trên ô chỉ có đồ THẤP (hàng 2: bookshelf/cây cao/tủ lạnh che tường ở cột 1–2); poster ở ô 3, đồng hồ ô 4 (cafe: ô 2)
      b.wall('poster', wcx(kind === 'cafe' ? 4.5 : 3.5), o.pick(POSTERS), { order: 0.5 + si * 0.01 });
      if (kind !== 'garden') b.wall('clock', wcx(kind === 'cafe' ? 2.5 : 4.5), undefined, { order: 0.6 + si * 0.01 });

      // ---- hàng 2 (sát tường bắc)
      if (kind === 'cardboard') {
        f('cardboard_stack', 1, 2);
        f('cardboard_stack', 2, 2);
        f('cardboard_stack', 3, 2);
        f('cardboard_stack', 4, 2);
      } else if (kind === 'garden') {
        f('plant_tall', 1, 2, plantT());
        f('plant_tall', 2, 2, plantT());
        f('plant_small', 3, 2, plantS());
        f('plant_small', 4, 2, plantS());
      } else if (kind === 'cafe') {
        f('fridge', 1, 2);
        f('counter', 2, 2, 'drawers');
        f('water_cooler', 3, 2);
        f('counter', 4, 2, 'plain');
        b.spot('water', mx(3), 3, 'up', { dy: -3 });
      } else {
        f('bookshelf', 1, 2);
        b.spot('shelf', mx(1), 3, 'up', { dx: L ? 8 : -8, dy: -2 });
        f('filing_cabinet', 3, 2);
        f(kind === 'lounge' ? 'printer' : 'filing_cabinet', 4, 2);
      }

      // ---- cụm chỗ ngồi giữa (hàng 4–7); cột 3 là lối đi
      if (kind === 'work') {
        const back = f('desk_back', 1, 5, o.deskVariant, 0.35 + si * 0.01);
        const front = f('desk', 1, 6, o.deskVariant, 0.4 + si * 0.01);
        const rk = (o.rank0 ?? 10) + si * 2;
        b.seat('desk', 'office_chair_front', mx(1, 2), 4, 'down', o.chairVariant, { dx: L ? TILE / 2 : TILE / 2, deskId: back, rank: rk + 1, side: 'N', order: 0.55 + si * 0.01 });
        b.seat('desk', 'office_chair', mx(1, 2), 7, 'up', o.chairVariant, { dx: TILE / 2, deskId: front, rank: rk, side: 'S', order: 0.6 + si * 0.01 });
        f('floor_lamp', 4, 4);
        f('binder_shelf', 4, 5);
        f('printer', 4, 6);
        f('plant_small', 4, 7, plantS());
      } else if (kind === 'cardboard') {
        b.seat('nook', 'cardboard_box', mx(2), 5, 'down', undefined, { order: 0.7 + si * 0.01 });
        b.seat('nook', 'cardboard_box', mx(2), 7, 'down', undefined, { order: 0.71 + si * 0.01 });
        f('cardboard_stack', 4, 4);
        f('cardboard_stack', 4, 5);
        f('trash_bin', 4, 7);
        f('cardboard_stack', 1, 4);
      } else if (kind === 'garden') {
        f('plant_tall', 1, 5, plantT(), 0.3);
        f('plant_small', 2, 6, plantS(), 0.31);
        f('plant_tall', 4, 4, plantT(), 0.32);
        f('plant_small', 4, 7, plantS(), 0.33);
      } else if (kind === 'cafe') {
        // bàn bistrô + 2 ghế quay vào nhau
        f('cafe_table', 2, 5, undefined, 0.5);
        b.seat('cafe_seat', 'cafe_chair', mx(1), 5, dirOf('right'), dirOf('right'), { order: 0.55 + si * 0.01 });
        b.seat('cafe_seat', 'cafe_chair', mx(3), 5, dirOf('left'), dirOf('left'), { order: 0.56 + si * 0.01 });
        f('cafe_table', 2, 7, undefined, 0.52);
        b.seat('cafe_seat', 'cafe_chair', mx(1), 7, dirOf('right'), dirOf('right'), { order: 0.57 + si * 0.01 });
        b.seat('cafe_seat', 'cafe_chair', mx(3), 7, dirOf('left'), dirOf('left'), { order: 0.58 + si * 0.01 });
        f('plant_small', 4, 4, plantS(), 0.4);
        f('trash_bin', 4, 7, undefined, 0.41);
      } else {
        // lounge: thảm + bàn thấp + 2 ghế bành quay vào nhau + puff
        b.rug(mx(1, 4) + 0.2, 4.6, 3.6, 3.8, '#7a6f8a', 900 + si);
        f('coffee_table', 2, 6, undefined, 0.45);
        b.seat('nook', 'armchair', mx(1), 6, dirOf('right'), dirOf('right'), { order: 0.55 + si * 0.01 });
        b.seat('nook', 'armchair', mx(4), 6, dirOf('left'), dirOf('left'), { order: 0.56 + si * 0.01 });
        b.seat('nook', 'beanbag', mx(2), 4, 'down', o.pick(BEANBAGS), { order: 0.57 + si * 0.01 });
        b.seat('nook', 'beanbag', mx(3), 4, 'down', o.pick(BEANBAGS), { order: 0.58 + si * 0.01 });
        f('floor_lamp', 4, 7);
      }

      // ---- hàng 10 (sát tường nam): cụm đọc sách/xanh; hàng 8–9 để trống làm lối đi
      if (kind === 'cardboard') {
        f('cardboard_stack', 1, 10);
        f('cardboard_stack', 4, 10);
      } else {
        f('plant_tall', 1, 10, plantT(), 0.21);
        b.seat('nook', 'armchair', mx(2), 10, 'up', 'up', { order: 0.6 + si * 0.01 });
        f('floor_lamp', 3, 10, undefined, 0.22);
        f('plant_small', 4, 10, plantS(), 0.23);
      }
      if (o.glass) for (let x = 1; x <= 4; x++) b.furn('glass_partition', mx(x), 11, 'h', { order: 0.15 });
    });
  } finally {
    b.ox = savedOx;
  }
}

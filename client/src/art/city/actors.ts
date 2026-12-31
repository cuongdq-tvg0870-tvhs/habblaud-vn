// Veículos e pedestres extras da cidade (core.city): táxi, caminhão, bombeiros, bicicleta, polícia, ambulância;
// criança, cachorro, cliente com sacola. Mesma direção de arte de town.ts (contorno escuro, 3 tons).
import { carSprite } from '../../world/render/props';
import { OUTLINE, shade } from './town';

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
const rect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) => {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
};
const flipX = (ctx: CanvasRenderingContext2D, w: number) => {
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
};

export type VehicleKind = 'car' | 'taxi' | 'truck' | 'fire' | 'bike' | 'police' | 'ambulance';
export interface VSprite {
  canvas: HTMLCanvasElement;
  /** Âncora: centro horizontal e base (px). */
  ax: number;
  ay: number;
}

/** Veículo visto de lado, virado para a direita (`flip` = esquerda). */
export function sideVehicle(kind: VehicleKind, variant: number, flip: boolean): VSprite {
  const key = `sv:${kind}:${kind === 'car' ? variant % 6 : 0}:${flip ? 1 : 0}`;
  if (kind === 'car') {
    const s = carSprite(variant, flip);
    return { canvas: s.canvas, ax: s.ax, ay: s.ay };
  }
  const dims: Record<Exclude<VehicleKind, 'car'>, [number, number]> = { taxi: [36, 20], police: [36, 20], truck: [54, 26], fire: [60, 27], bike: [20, 18], ambulance: [42, 24] };
  const [w, h] = dims[kind];
  const c = canvas(key, w, h, (ctx) => {
    if (kind === 'taxi' || kind === 'police') {
      const base = carSprite(kind === 'taxi' ? 3 : 2, false);
      ctx.drawImage(base.canvas, 0, 0);
      if (kind === 'taxi') {
        rect(ctx, 15, 1, 6, 3, OUTLINE);
        rect(ctx, 16, 2, 4, 1, '#fff7c2');
        ctx.fillStyle = '#2e3648';
        for (let x = 4; x < 31; x += 4) ctx.fillRect(x, 12, 2, 1);
      } else {
        rect(ctx, 3, 12, 30, 2, '#2f55b0');
        rect(ctx, 14, 1, 3, 3, '#3f7fd8');
        rect(ctx, 19, 1, 3, 3, '#e04a3a');
      }
      if (flip) {
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = h;
        const t = tmp.getContext('2d');
        if (t) {
          flipX(t, w);
          t.drawImage(c0(ctx), 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(tmp, 0, 0);
        }
      }
      return;
    }
    if (flip) flipX(ctx, w);
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(2, h - 4, w - 4, 3);
    if (kind === 'truck') {
      rect(ctx, 1, 3, 38, 18, OUTLINE);
      rect(ctx, 2, 4, 36, 16, '#f2f2ee');
      rect(ctx, 2, 4, 36, 2, '#ffffff');
      rect(ctx, 2, 15, 36, 3, '#3f7fd8');
      rect(ctx, 39, 8, 14, 13, OUTLINE);
      rect(ctx, 40, 9, 12, 11, '#d9534a');
      rect(ctx, 46, 10, 6, 5, '#3a5f86');
      rect(ctx, 46, 10, 2, 1, '#9cc7ec');
      rect(ctx, 51, 17, 2, 2, '#fff3c4');
      for (const wx of [6, 29, 42]) {
        rect(ctx, wx, 19, 7, 6, OUTLINE);
        rect(ctx, wx + 2, 21, 3, 2, '#9aa3b5');
      }
    } else if (kind === 'fire') {
      rect(ctx, 1, 6, 58, 15, OUTLINE);
      rect(ctx, 2, 7, 56, 13, '#d03a30');
      rect(ctx, 2, 7, 56, 2, '#f07a6a');
      rect(ctx, 2, 15, 56, 2, '#f4f4ee');
      rect(ctx, 44, 4, 14, 8, OUTLINE);
      rect(ctx, 45, 5, 12, 6, '#3a5f86');
      // escada em cima
      rect(ctx, 4, 3, 38, 3, OUTLINE);
      rect(ctx, 5, 4, 36, 1, '#c9ccd2');
      ctx.fillStyle = '#596273';
      for (let x = 6; x < 40; x += 4) ctx.fillRect(x, 3, 1, 3);
      rect(ctx, 57, 14, 2, 2, '#fff3c4');
      for (const wx of [7, 25, 45]) {
        rect(ctx, wx, 19, 8, 7, OUTLINE);
        rect(ctx, wx + 2, 21, 4, 3, '#9aa3b5');
      }
    } else if (kind === 'ambulance') {
      rect(ctx, 1, 4, 40, 17, OUTLINE);
      rect(ctx, 2, 5, 38, 15, '#f4f6f8');
      rect(ctx, 2, 14, 38, 2, '#d9534a');
      rect(ctx, 14, 7, 6, 6, '#d9534a');
      rect(ctx, 16, 6, 2, 8, '#f4f6f8');
      rect(ctx, 13, 9, 8, 2, '#f4f6f8');
      rect(ctx, 31, 6, 7, 6, '#3a5f86');
      rect(ctx, 20, 2, 5, 3, '#3f7fd8');
      rect(ctx, 25, 2, 5, 3, '#e04a3a');
      rect(ctx, 39, 14, 2, 2, '#fff3c4');
      for (const wx of [6, 29]) {
        rect(ctx, wx, 18, 7, 6, OUTLINE);
        rect(ctx, wx + 2, 20, 3, 2, '#9aa3b5');
      }
    } else {
      // bicicleta com ciclista
      for (const wx of [2, 12]) {
        rect(ctx, wx, 10, 6, 6, OUTLINE);
        rect(ctx, wx + 1, 11, 4, 4, '#d8dce4');
        rect(ctx, wx + 2, 12, 2, 2, OUTLINE);
      }
      rect(ctx, 5, 10, 8, 1, '#c0392b');
      rect(ctx, 8, 6, 1, 5, '#c0392b');
      rect(ctx, 13, 7, 1, 4, '#596273');
      rect(ctx, 12, 6, 3, 1, '#596273');
      // pessoa
      rect(ctx, 6, 2, 5, 6, OUTLINE);
      rect(ctx, 7, 3, 3, 5, '#2fb3a3');
      rect(ctx, 9, 0, 4, 4, OUTLINE);
      rect(ctx, 10, 1, 2, 3, '#f2cfa8');
      rect(ctx, 9, 0, 4, 1, '#3a2a20');
      rect(ctx, 8, 8, 3, 2, '#34405a');
    }
  });
  return { canvas: c, ax: w / 2, ay: h - 3 };
}
// o contexto de origem como imagem (para espelhar o que já foi desenhado)
function c0(ctx: CanvasRenderingContext2D): HTMLCanvasElement {
  return ctx.canvas;
}

/** Veículo na vertical (visto de cima). Altura = comprimento - 2. `down` = indo para o sul. Âncora: centro. */
export function verticalVehicle(kind: VehicleKind, variant: number, down: boolean): HTMLCanvasElement {
  const len: Record<VehicleKind, number> = { car: 32, taxi: 32, police: 32, truck: 46, fire: 52, bike: 14, ambulance: 40 };
  const L = len[kind];
  const W = kind === 'bike' ? 8 : kind === 'truck' || kind === 'fire' || kind === 'ambulance' ? 20 : 18;
  return canvas(`vv:${kind}:${variant % 6}:${down ? 1 : 0}`, W, L, (ctx) => {
    if (kind === 'bike') {
      rect(ctx, 3, 0, 2, 14, OUTLINE);
      rect(ctx, 3, 2, 2, 3, '#9aa3b5');
      rect(ctx, 3, 9, 2, 3, '#9aa3b5');
      rect(ctx, 1, 4, 6, 5, OUTLINE);
      rect(ctx, 2, 5, 4, 4, '#2fb3a3');
      rect(ctx, 2, down ? 7 : 2, 4, 4, '#3a2a20');
      rect(ctx, 3, down ? 8 : 3, 2, 2, '#f2cfa8');
      return;
    }
    const body = kind === 'taxi' ? '#f2b33d' : kind === 'fire' ? '#d03a30' : kind === 'truck' ? '#f2f2ee' : kind === 'police' || kind === 'ambulance' ? '#f4f6f8' : '#4a5468';
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(3, L - 5, W - 4, 4);
    rect(ctx, 2, 1, W - 4, L - 4, OUTLINE);
    rect(ctx, 3, 2, W - 6, L - 6, body);
    rect(ctx, 3, 2, 2, L - 6, shade(body, 0.3));
    const cab = kind === 'truck' ? 13 : kind === 'fire' ? 14 : 0;
    const fy = down ? L - 6 - (cab || 9) : 3;
    if (kind === 'truck' || kind === 'fire') {
      // cabine na frente (vermelha), caçamba/escada atrás
      const cabY = down ? L - 5 - cab : 2;
      rect(ctx, 3, cabY, W - 6, cab, kind === 'fire' ? '#d03a30' : '#d9534a');
      rect(ctx, 4, down ? cabY + cab - 6 : cabY + 1, W - 8, 5, '#3a5f86');
      if (kind === 'truck') rect(ctx, 3, down ? 3 : cab + 3, W - 6, L - cab - 9, '#f2f2ee');
      if (kind === 'fire') {
        rect(ctx, 8, down ? 4 : cab + 3, 4, L - cab - 9, '#c9ccd2');
        rect(ctx, 3, down ? 2 : L - 6, W - 6, 2, '#f4f4ee');
        rect(ctx, 5, down ? cabY - 4 : cabY + cab + 1, 4, 3, '#3f7fd8');
        rect(ctx, 11, down ? cabY - 4 : cabY + cab + 1, 4, 3, '#e04a3a');
      }
    } else {
      rect(ctx, 4, fy, W - 8, 5, '#3a5f86');
      rect(ctx, 4, down ? 7 : L - 9, W - 8, 3, '#3a5f86');
      rect(ctx, 4, 12, W - 8, 4, shade(body, -0.12));
      if (kind === 'taxi') {
        rect(ctx, 7, 14, 4, 3, '#fff7c2');
        ctx.fillStyle = OUTLINE;
        for (let y = 4; y < L - 6; y += 4) {
          ctx.fillRect(3, y, 1, 2);
          ctx.fillRect(W - 4, y, 1, 2);
        }
      }
      if (kind === 'police') {
        rect(ctx, 3, 18, W - 6, 2, '#2f55b0');
        rect(ctx, 5, 13, 3, 2, '#3f7fd8');
        rect(ctx, 10, 13, 3, 2, '#e04a3a');
      }
      if (kind === 'ambulance') {
        rect(ctx, 8, 14, 4, 10, '#d9534a');
        rect(ctx, 6, 17, 8, 4, '#d9534a');
      }
    }
    const headY = down ? L - 5 : 1;
    const tailY = down ? 1 : L - 5;
    rect(ctx, 4, headY, 3, 1, '#fff3c4');
    rect(ctx, W - 7, headY, 3, 1, '#fff3c4');
    rect(ctx, 4, tailY, 3, 1, '#e04a3a');
    rect(ctx, W - 7, tailY, 3, 1, '#e04a3a');
    for (const wy of [4, L - 11]) {
      rect(ctx, 1, wy, 2, 5, OUTLINE);
      rect(ctx, W - 3, wy, 2, 5, OUTLINE);
    }
  });
}

const SHIRTS = ['#d9534a', '#3f7fd8', '#2fb3a3', '#f2b33d', '#8a5ac8', '#e0703a', '#4a8a4a', '#f2f2ee'];
const SKIN = ['#f2cfa8', '#d9a87a', '#a8744f', '#f6dcc0'];
const HAIR = ['#3a2a20', '#1e1e24', '#8a5a2a', '#d9b44a', '#6a6a72'];

/** Criança (7x13), 2 quadros. Âncora: centro-pés (3, 12). */
export function kidSprite(look: number, frame: number): HTMLCanvasElement {
  return canvas(`kid:${look % 160}:${frame & 1}`, 8, 14, (ctx) => {
    const shirt = SHIRTS[(look >> 2) % SHIRTS.length];
    const skin = SKIN[Math.floor(look / 8) % SKIN.length];
    const hair = HAIR[Math.floor(look / 32) % HAIR.length];
    ctx.fillStyle = 'rgba(20,30,40,0.25)';
    ctx.fillRect(1, 12, 6, 2);
    const f = frame & 1;
    rect(ctx, 2 + f, 9, 2, 3, '#34405a');
    rect(ctx, 4 - f, 9, 2, 3, '#34405a');
    rect(ctx, 1, 5, 6, 5, OUTLINE);
    rect(ctx, 2, 5, 4, 4, shirt);
    rect(ctx, 2, 1, 4, 4, OUTLINE);
    rect(ctx, 3, 2, 2, 3, skin);
    rect(ctx, 2, 1, 4, 1, hair);
    rect(ctx, f ? 0 : 6, 5, 1, 2, skin); // braço levantado
  });
}

/** Cachorro (10x7), 2 quadros; `left` = virado à esquerda. */
export function dogSprite(frame: number, left: boolean, look: number): HTMLCanvasElement {
  return canvas(`dog:${frame & 1}:${left ? 1 : 0}:${look % 3}`, 10, 8, (ctx) => {
    if (left) flipX(ctx, 10);
    const fur = ['#a8744f', '#e8d2b4', '#4a4038'][look % 3];
    ctx.fillStyle = 'rgba(20,30,40,0.22)';
    ctx.fillRect(1, 6, 8, 2);
    const f = frame & 1;
    rect(ctx, 1, 2, 6, 3, fur);
    rect(ctx, 0, 1 + f, 2, 1, fur);
    rect(ctx, 6, 0, 3, 3, fur);
    rect(ctx, 9, 1, 1, 1, OUTLINE);
    rect(ctx, 6, 0, 1, 2, shade(fur, -0.35));
    rect(ctx, 2 + f, 5, 1, 2, OUTLINE);
    rect(ctx, 5 - f, 5, 1, 2, OUTLINE);
    rect(ctx, 7, 1, 1, 1, OUTLINE);
  });
}

/** Sacola de compras para o cliente (3x4). */
export function bagSprite(): HTMLCanvasElement {
  return canvas('bag', 4, 5, (ctx) => {
    rect(ctx, 0, 1, 4, 4, OUTLINE);
    rect(ctx, 1, 2, 2, 3, '#d9a64a');
    rect(ctx, 1, 0, 2, 1, OUTLINE);
  });
}

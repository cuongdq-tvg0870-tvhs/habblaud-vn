// Nhạc nền (puro): le o link do YouTube com segurança, preferências por visitante e textos de erro do player.
import { tr } from '../../../shared/i18n';

export interface YouTubeRef {
  /** Id de vídeo (11 caracteres), se o link tiver. */
  video?: string;
  /** Id de playlist (list=), se o link tiver. */
  list?: string;
}

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;

/**
 * Aceita só links http(s) de youtube.com / youtu.be; devolve o id do vídeo e/ou da playlist (validados por
 * regex, nunca o texto original). Qualquer outra coisa -> null.
 */
export function parseYouTubeLink(input: string): YouTubeRef | null {
  const raw = input.trim();
  if (!raw || raw.length > 500) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  const ref: YouTubeRef = {};
  const parts = url.pathname.split('/').filter(Boolean);
  let video: string | undefined;
  if (host === 'youtu.be') video = parts[0];
  else if (parts[0] === 'watch') video = url.searchParams.get('v') ?? undefined;
  else if (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v') video = parts[1];
  if (video && VIDEO_ID.test(video)) ref.video = video;
  const list = url.searchParams.get('list');
  if (list && LIST_ID.test(list)) ref.list = list;
  return ref.video || ref.list ? ref : null;
}

export interface MusicPrefs {
  link: string;
  volume: number;
  /** Usuário desligou (ou o player deu erro): não tocar sozinho ao abrir a página. */
  off: boolean;
}

export const MUSIC_STORAGE_KEY = 'habblaud.music';
export const DEFAULT_MUSIC: MusicPrefs = { link: '', volume: 50, off: false };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function normalizeMusicPrefs(v: unknown): MusicPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const link = typeof o.link === 'string' && parseYouTubeLink(o.link) ? o.link.trim() : '';
  const volume = typeof o.volume === 'number' && Number.isFinite(o.volume) ? Math.min(100, Math.max(0, Math.round(o.volume))) : DEFAULT_MUSIC.volume;
  // dado antigo ({on}) não conta como "desligado": com link salvo, toca sozinho
  return { link, volume, off: !link || o.off === true };
}

export function loadMusicPrefs(store?: Store): MusicPrefs {
  try {
    const raw = (store ?? localStorage).getItem(MUSIC_STORAGE_KEY);
    return normalizeMusicPrefs(raw ? JSON.parse(raw) : undefined);
  } catch {
    return { ...DEFAULT_MUSIC };
  }
}

export function saveMusicPrefs(p: MusicPrefs, store?: Store): void {
  try {
    (store ?? localStorage).setItem(MUSIC_STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* armazenamento bloqueado: vale só nesta aba */
  }
}

/** Onde a música parou (para F5/reabrir continuar de onde estava em vez de recomeçar). */
export interface MusicPos {
  /** O link ao qual a posição pertence: link trocado = posição descartada. */
  link: string;
  /** Índice da faixa na playlist (0 para vídeo único). */
  index: number;
  /** Segundos já tocados da faixa. */
  t: number;
  /** Quando foi gravada (ms). */
  at: number;
}

export const MUSIC_POS_KEY = 'habblaud.music.pos';
/** Depois disto a posição não vale mais (recomeça do início). */
export const MUSIC_POS_MAX_AGE_MS = 24 * 3_600_000;

export function normalizeMusicPos(v: unknown, link: string, now = Date.now()): MusicPos | null {
  const o = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null;
  if (!o || !link || o.link !== link) return null;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : NaN);
  const index = num(o.index);
  const t = num(o.t);
  const at = num(o.at);
  if (Number.isNaN(index) || Number.isNaN(t) || Number.isNaN(at)) return null;
  if (now - at > MUSIC_POS_MAX_AGE_MS || at > now + 60_000) return null;
  return { link, index: Math.floor(index), t: Math.floor(t), at };
}

export function loadMusicPos(link: string, store?: Store, now?: number): MusicPos | null {
  try {
    const raw = (store ?? localStorage).getItem(MUSIC_POS_KEY);
    return normalizeMusicPos(raw ? JSON.parse(raw) : undefined, link, now);
  } catch {
    return null;
  }
}

export function saveMusicPos(p: MusicPos, store?: Store): void {
  try {
    (store ?? localStorage).setItem(MUSIC_POS_KEY, JSON.stringify(p));
  } catch {
    /* armazenamento bloqueado */
  }
}

/** Texto para o código de erro do YT.Player (onError). */
export function youTubeErrorText(code: number): string {
  switch (code) {
    case 101:
    case 150:
      return tr('Este vídeo não permite ser tocado fora do YouTube (incorporação bloqueada).');
    case 100:
      return tr('Vídeo não encontrado, privado ou removido.');
    case 2:
      return tr('Link do YouTube inválido.');
    case 5:
      return tr('O player do YouTube não conseguiu tocar este vídeo.');
    default:
      return tr('Não foi possível tocar a música (erro {0}).', [code]);
  }
}

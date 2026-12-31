// Música de fundo: YouTube IFrame Player API oficial, player pequeno fora da tela. Uma instância por página;
// topbar e configurações assinam o estado. O navegador só deixa tocar depois de um toque do usuário (autoplay).
import { tr } from '../../../shared/i18n';
import { loadMusicPos, loadMusicPrefs, parseYouTubeLink, saveMusicPos, saveMusicPrefs, youTubeErrorText, type MusicPrefs, type YouTubeRef } from './music-model';

const API_SRC = 'https://www.youtube.com/iframe_api';

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  setLoop?(loop: boolean): void;
  seekTo?(s: number, allow: boolean): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  cueVideoById(id: string): void;
  cuePlaylist(o: { listType: 'playlist'; list: string }): void;
  loadPlaylist(o: { listType: 'playlist'; list: string; index?: number; startSeconds?: number }): void;
  getPlaylist?(): string[] | null;
  getPlaylistIndex?(): number;
  getCurrentTime?(): number;
  destroy(): void;
}
interface YTApi {
  Player: new (el: HTMLElement, o: Record<string, unknown>) => YTPlayer;
  PlayerState: { PLAYING: number; PAUSED: number; ENDED: number; BUFFERING: number };
}
declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export type MusicState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

const TAP_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;
/** De quanto em quanto tempo grava onde a música está (além de ao sair da página). */
const POS_SAVE_MS = 5_000;

export class MusicPlayer {
  private prefs: MusicPrefs = loadMusicPrefs();
  private player: YTPlayer | null = null;
  private apiPromise: Promise<YTApi> | null = null;
  private host: HTMLElement | null = null;
  private listeners = new Set<() => void>();
  state: MusicState = 'idle';
  error = '';
  /** A playlist tem mais de uma faixa (mostra "próxima"). */
  hasNext = false;
  /** Tocando mudo (o navegador bloqueou o som): liga o som no primeiro toque do usuário. */
  needsTap = false;
  private unmuteGo: (() => void) | null = null;
  /** A posição salva já foi aplicada (ou não havia): a partir daqui o tempo do player vale para gravar. */
  private restored = false;

  constructor() {
    this.startPositionSaving();
    this.startAutoplay();
  }

  /** Grava a posição enquanto toca e ao sair/ocultar a página: F5 ou reabrir o app continua de onde parou. */
  private startPositionSaving(): void {
    // fora do navegador (testes em Node) não há página para vigiar
    if (typeof document === 'undefined' || typeof addEventListener !== 'function') return;
    setInterval(() => {
      if (this.state === 'playing') this.savePosition();
    }, POS_SAVE_MS);
    addEventListener('pagehide', () => this.savePosition());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.savePosition();
    });
  }

  private savePosition(): void {
    const p = this.player;
    // Só com a música realmente rodando/pausada pelo usuário: em "loading" o tempo ainda é 0 e apagaria a posição boa.
    if (!p || !this.prefs.link || !this.restored || (this.state !== 'playing' && this.state !== 'paused')) return;
    const t = p.getCurrentTime?.();
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) return;
    const index = p.getPlaylistIndex?.();
    saveMusicPos({ link: this.prefs.link, index: typeof index === 'number' && index >= 0 ? index : 0, t: Math.floor(t), at: Date.now() });
  }

  get link(): string {
    return this.prefs.link;
  }
  get volume(): number {
    return this.prefs.volume;
  }
  get on(): boolean {
    return !this.prefs.off && !!this.prefs.link;
  }
  get playing(): boolean {
    return this.state === 'playing';
  }
  /** Há link salvo e válido. */
  get ready(): boolean {
    return !!this.ref();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private ref(): YouTubeRef | null {
    return this.prefs.link ? parseYouTubeLink(this.prefs.link) : null;
  }

  private save(patch: Partial<MusicPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    saveMusicPrefs(this.prefs);
  }

  private set(state: MusicState, error = ''): void {
    if (this.state === state && this.error === error) return;
    this.state = state;
    this.error = error;
    this.emit();
  }

  /** Salva um link novo; devolve false se não for um link do YouTube válido. Vazio = apaga e para. */
  setLink(input: string): boolean {
    const text = input.trim();
    if (!text) {
      this.stop();
      this.save({ link: '', off: true });
      this.emit();
      return true;
    }
    const ref = parseYouTubeLink(text);
    if (!ref) return false;
    this.save({ link: text });
    this.hasNext = false;
    if (this.player) {
      this.cue(this.player, ref);
      if (!this.prefs.off) this.player.playVideo();
    }
    this.set(this.prefs.off ? 'idle' : 'loading');
    this.emit();
    return true;
  }

  setVolume(v: number): void {
    const volume = Math.min(100, Math.max(0, Math.round(v)));
    this.save({ volume });
    this.player?.setVolume(volume);
    this.emit();
  }

  /** Deve ser chamado a partir de um clique/toque (autoplay). */
  play(): void {
    const ref = this.ref();
    if (!ref) return this.set('error', tr('Cole um link do YouTube em Configurações → Música de fundo.'));
    this.save({ off: false });
    this.disarmUnmute();
    this.set('loading');
    void this.ensure()
      .then((p) => {
        p.setVolume(this.prefs.volume);
        p.unMute();
        p.playVideo();
      })
      .catch(() => this.set('error', tr('Não foi possível carregar o player do YouTube.')));
  }

  pause(): void {
    this.save({ off: true });
    this.disarmUnmute();
    this.player?.pauseVideo();
    this.set('paused');
  }

  toggle(): void {
    if (this.state === 'playing' || this.state === 'loading') this.pause();
    else this.play();
  }

  next(): void {
    this.player?.nextVideo();
  }

  private stop(): void {
    this.player?.pauseVideo();
    this.player?.destroy();
    this.player = null;
    this.host?.remove();
    this.host = null;
    this.hasNext = false;
    this.set('idle');
  }

  /** Link salvo e não desligado pelo usuário: toca sozinho quando a página carregar. */
  private startAutoplay(): void {
    if (!this.on || !this.ready) return;
    if (document.readyState === 'complete') void this.autoplay();
    else addEventListener('load', () => void this.autoplay(), { once: true });
  }

  private async autoplay(): Promise<void> {
    if (!this.on) return;
    this.set('loading');
    let p: YTPlayer;
    try {
      p = await this.ensure();
    } catch {
      this.set('error', tr('Não foi possível carregar o player do YouTube.'));
      return;
    }
    if (!this.on) return;
    p.setVolume(this.prefs.volume);
    p.unMute();
    p.playVideo();
    await new Promise((r) => setTimeout(r, 1500));
    // Desligou, deu erro ou já toca com som: nada a fazer.
    if (!this.on || this.state === 'error' || this.state === 'playing') return;
    // Navegador bloqueou o som: toca mudo (autoplay mudo é permitido) e liga o som no primeiro toque.
    p.mute();
    p.playVideo();
    this.armUnmute();
    this.emit();
  }

  /** Primeiro toque/tecla do usuário em qualquer lugar: liga o som no volume salvo. */
  private armUnmute(): void {
    if (this.unmuteGo) return;
    this.needsTap = true;
    const go = () => {
      this.disarmUnmute();
      const p = this.player;
      if (!p || !this.on) return this.emit();
      p.unMute();
      p.setVolume(this.prefs.volume);
      if (this.state !== 'playing') p.playVideo();
      this.emit();
    };
    this.unmuteGo = go;
    for (const t of TAP_EVENTS) addEventListener(t, go, { capture: true });
  }

  private disarmUnmute(): void {
    const go = this.unmuteGo;
    if (go) for (const t of TAP_EVENTS) removeEventListener(t, go, { capture: true });
    this.unmuteGo = null;
    this.needsTap = false;
  }

  private loadApi(): Promise<YTApi> {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    this.apiPromise ??= new Promise<YTApi>((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        if (window.YT?.Player) resolve(window.YT);
        else reject(new Error('YT'));
      };
      const s = document.createElement('script');
      s.src = API_SRC;
      s.async = true;
      s.onerror = () => {
        this.apiPromise = null;
        s.remove();
        reject(new Error('script'));
      };
      document.head.append(s);
    });
    return this.apiPromise;
  }

  private cue(p: YTPlayer, ref: YouTubeRef): void {
    if (ref.list) p.cuePlaylist({ listType: 'playlist', list: ref.list });
    else if (ref.video) p.cueVideoById(ref.video);
  }

  private async ensure(): Promise<YTPlayer> {
    if (this.player) return this.player;
    const yt = await this.loadApi();
    if (this.player) return this.player;
    const ref = this.ref();
    if (!ref) throw new Error('link');
    const wrap = document.createElement('div');
    // Fora da tela, mas com tamanho de player de verdade (o YouTube exige no mínimo 200x200 para incorporar).
    wrap.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:200px;overflow:hidden;pointer-events:none';
    wrap.setAttribute('aria-hidden', 'true');
    const inner = document.createElement('div');
    wrap.append(inner);
    document.body.append(wrap);
    this.host = wrap;
    const playerVars: Record<string, unknown> = { playsinline: 1, controls: 0, disablekb: 1, rel: 0, origin: location.origin };
    if (ref.list) Object.assign(playerVars, { listType: 'playlist', list: ref.list });
    // Continua de onde parou (mesmo link, gravado há menos de 24 h); vídeo único usa `start`, playlist usa loadPlaylist.
    const resume = this.restored ? null : loadMusicPos(this.prefs.link);
    if (resume && resume.t > 0 && ref.video && !ref.list) playerVars.start = resume.t;
    const p = await new Promise<YTPlayer>((resolve) => {
      const created: YTPlayer = new yt.Player(inner, {
        width: 200,
        height: 200,
        ...(ref.video && !ref.list ? { videoId: ref.video } : {}),
        playerVars,
        events: {
          onReady: () => resolve(created),
          onStateChange: (e: { data: number }) => this.onState(yt, e.data),
          onError: (e: { data: number }) => this.onError(e.data),
        },
      });
    });
    if (resume && ref.list && (resume.index > 0 || resume.t > 0)) {
      p.loadPlaylist({ listType: 'playlist', list: ref.list, index: resume.index, startSeconds: resume.t });
    }
    this.restored = true;
    this.player = p;
    return p;
  }

  private onState(yt: YTApi, data: number): void {
    const S = yt.PlayerState;
    if (data === S.PLAYING) {
      this.hasNext = (this.player?.getPlaylist?.()?.length ?? 0) > 1;
      this.set('playing');
    } else if (data === S.PAUSED) {
      // Pausa do próprio player (ex.: aba em segundo plano no celular): o botão passa a mostrar "tocar".
      this.set('paused');
    } else if (data === S.BUFFERING) this.set('loading');
    else if (data === S.ENDED) {
      // Acabou: playlist passa para a próxima (e volta ao início no fim); vídeo único recomeça (repetir).
      if (this.hasNext) { this.player?.setLoop?.(true); this.player?.nextVideo(); }
      else { this.player?.seekTo?.(0, true); this.player?.playVideo(); }
    }
  }

  private onError(code: number): void {
    const blocked = code === 100 || code === 101 || code === 150 || code === 5;
    // Numa playlist, uma faixa bloqueada não deve parar tudo: pula para a próxima.
    if (blocked && this.hasNext && this.player) {
      this.player.nextVideo();
      return;
    }
    this.save({ off: true });
    this.disarmUnmute();
    this.set('error', youTubeErrorText(code));
  }
}

export const music = new MusicPlayer();

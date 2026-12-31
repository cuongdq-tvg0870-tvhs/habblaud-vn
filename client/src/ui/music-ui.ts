// Interface da música de fundo: botões na barra superior (tocar/pausar + mini painel com próxima e volume) e o
// grupo "Música de fundo" das configurações (link do YouTube).
import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h, setAttr, setHidden, setText, setTitle } from './dom';
import { music } from './music';

function stateText(): string {
  switch (music.state) {
    case 'playing':
      return tr('Tocando');
    case 'loading':
      return tr('Carregando…');
    case 'paused':
      return tr('Pausada');
    case 'error':
      return music.error;
    default:
      return music.needsTap ? tr('Toque na tela para começar') : music.ready ? tr('Parada') : tr('Sem link');
  }
}

/** Botões da barra superior: 🎵 liga/desliga e "⋯" abre o mini painel (próxima, volume, estado). */
export class MusicBar {
  readonly el: HTMLElement;
  private readonly btn: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly pop: HTMLElement;
  private readonly state: HTMLElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly volume: HTMLInputElement;
  private readonly volumeOut: HTMLElement;
  private readonly linkBtn: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.btn = h('button', { class: 'ui-icon-btn ui-music-btn', type: 'button', attrs: { 'aria-pressed': 'false' } });
    // nốt nhạc vẽ bằng SVG (cùng nét với các icon của thanh trên), não emoji
    this.btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><path d="M9 3v11.55A4 4 0 1 0 11 18V8h8V3H9Z"/></svg>';
    this.btn.addEventListener('click', () => {
      if (!music.ready) return this.open();
      music.toggle();
    });
    this.more = h('button', { class: 'ui-icon-btn ui-music-more', type: 'button', text: '⋯', title: tr('Música de fundo'), attrs: { 'aria-label': tr('Música de fundo'), 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
    this.more.addEventListener('click', () => this.open());

    this.state = h('div', { class: 'ui-music__state', role: 'status' });
    this.nextBtn = h('button', { class: 'ui-btn ui-music__next', type: 'button', text: tr('Próxima ⏭'), on: { click: () => music.next() } }) as HTMLButtonElement;
    this.volume = h('input', { class: 'ui-snd__range', type: 'range', attrs: { min: 0, max: 100, step: 5, 'aria-label': tr('Volume da música') } });
    this.volume.addEventListener('input', () => music.setVolume(Number(this.volume.value)));
    this.volumeOut = h('span', { class: 'ui-snd__value', attrs: { 'aria-hidden': 'true' } });
    this.linkBtn = h('button', { class: 'ui-btn', type: 'button', text: tr('Trocar link'), on: { click: () => this.openSettings() } }) as HTMLButtonElement;
    this.pop = h(
      'div',
      { class: 'ui-popover ui-music', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': tr('Música de fundo'), popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Música de fundo') })),
      this.state,
      h('div', { class: 'ui-set ui-snd__vol' }, h('span', { class: 'ui-set__label', text: tr('Volume') }), this.volume, this.volumeOut),
      h('div', { class: 'ui-music__actions' }, this.nextBtn, this.linkBtn),
    );
    ctx.root.append(this.pop);
    this.el = h('div', { class: 'ui-music-group' }, this.btn, this.more);
    music.onChange(() => this.render());
    this.render();
  }

  private open(): void {
    if (this.pop.matches(':popover-open')) return this.pop.hidePopover();
    const r = this.more.getBoundingClientRect();
    this.pop.style.top = `${Math.round(r.bottom + 8)}px`;
    this.pop.style.right = `${Math.max(8, Math.round(innerWidth - r.right - 4))}px`;
    this.pop.showPopover();
  }

  private openSettings(): void {
    this.pop.hidePopover();
    if (!this.ctx.root.classList.contains('has-popover')) this.ctx.toggleSettings();
  }

  render(): void {
    const on = music.state === 'playing' || music.state === 'loading';
    this.btn.classList.toggle('is-on', on);
    this.btn.classList.toggle('is-error', music.state === 'error');
    setAttr(this.btn, 'aria-pressed', String(on));
    const label = !music.ready ? tr('Música de fundo: cole um link do YouTube') : music.needsTap ? tr('Toque na tela para começar') : on ? tr('Pausar a música') : tr('Tocar a música');
    this.btn.classList.toggle('needs-tap', music.needsTap);
    setTitle(this.btn, label);
    setAttr(this.btn, 'aria-label', label);
    setText(this.state, stateText());
    this.state.classList.toggle('is-error', music.state === 'error');
    setHidden(this.nextBtn, !music.hasNext);
    if (document.activeElement !== this.volume) this.volume.value = String(music.volume);
    setText(this.volumeOut, `${music.volume}%`);
  }
}

/** Grupo das configurações: campo do link do YouTube (vídeo ou playlist) e volume. */
export class MusicSettingsGroup {
  readonly el: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly msg: HTMLElement;
  private readonly volume: HTMLInputElement;
  private readonly volumeOut: HTMLElement;

  constructor() {
    this.input = h('input', { class: 'ui-input ui-music__input', type: 'url', attrs: { placeholder: 'https://www.youtube.com/watch?v=…', 'aria-label': tr('Link do YouTube'), autocomplete: 'off', spellcheck: 'false', inputmode: 'url' } });
    this.msg = h('span', { class: 'ui-set__hint', role: 'status' });
    const save = h('button', { class: 'ui-btn', type: 'button', text: tr('Salvar') });
    const apply = () => {
      const ok = music.setLink(this.input.value);
      // o clique em Salvar já é um gesto do usuário: toca na hora, com som
      if (ok && this.input.value.trim()) music.play();
      setText(this.msg, ok ? (this.input.value.trim() ? tr('Link salvo. Tocando…') : tr('Link removido.')) : tr('Link inválido: use um vídeo ou playlist de youtube.com ou youtu.be.'));
      this.msg.classList.toggle('is-error', !ok);
    };
    save.addEventListener('click', apply);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') apply();
    });
    this.volume = h('input', { class: 'ui-snd__range', type: 'range', attrs: { min: 0, max: 100, step: 5, 'aria-label': tr('Volume da música') } });
    this.volume.addEventListener('input', () => music.setVolume(Number(this.volume.value)));
    this.volumeOut = h('span', { class: 'ui-snd__value', attrs: { 'aria-hidden': 'true' } });
    this.el = h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr('Música de fundo') }),
      h(
        'div',
        { class: 'ui-set ui-set--stack' },
        h('span', { class: 'ui-set__label', text: tr('Link do YouTube (vídeo ou playlist)') }),
        h('div', { class: 'ui-music__row' }, this.input, save),
        this.msg,
        h('span', { class: 'ui-set__hint', text: tr('Fica salvo só neste navegador. O navegador exige um toque para começar a tocar; os sons do escritório ficam mais baixos enquanto a música toca.') }),
      ),
      h('div', { class: 'ui-set ui-snd__vol' }, h('span', { class: 'ui-set__label', text: tr('Volume') }), this.volume, this.volumeOut),
    );
    music.onChange(() => this.render());
  }

  render(): void {
    if (document.activeElement !== this.input) this.input.value = music.link;
    if (document.activeElement !== this.volume) this.volume.value = String(music.volume);
    setText(this.volumeOut, `${music.volume}%`);
  }
}

// Grupo "Instalar o app" das configurações: botão (Chrome/Android) ou instrução (Safari do iPhone/iPad).
import { tr } from '../../../shared/i18n';
import { h, setHidden, setText } from './dom';
import { installMode, onInstallChange, promptInstall } from './pwa';

export class InstallGroup {
  readonly el: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly btn: HTMLButtonElement;

  constructor() {
    this.hint = h('span', { class: 'ui-set__hint' });
    this.btn = h('button', { class: 'ui-btn', type: 'button', text: tr('Instalar app'), on: { click: () => void promptInstall() } }) as HTMLButtonElement;
    this.el = h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr('Instalar o app') }),
      h('div', { class: 'ui-set' }, h('div', { class: 'ui-set__text' }, h('span', { class: 'ui-set__label', text: tr('Habblaud como app') }), this.hint), this.btn),
    );
    onInstallChange(() => this.render());
    this.render();
  }

  render(): void {
    const mode = installMode();
    setHidden(this.btn, mode !== 'prompt');
    setText(
      this.hint,
      mode === 'installed'
        ? tr('Já está instalado neste aparelho.')
        : mode === 'prompt'
          ? tr('Abre em janela própria, com ícone na tela de início.')
          : mode === 'ios'
            ? tr('No Safari: toque em Compartilhar e depois em "Adicionar à Tela de Início".')
            : tr('Este navegador não oferece a instalação agora. No Chrome/Edge use HTTPS ou localhost; no Firefox não há instalação.'),
    );
  }
}

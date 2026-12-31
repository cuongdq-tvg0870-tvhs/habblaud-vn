// Bloco "Passar tarefa": escolhe quem recebe (uma sessão do Claude Code que aceita mensagem, ou "Tarefa nova") e manda
// o texto. A mensagem vai pelo mesmo caminho da caixa da gaveta da sessão (MessageComposer: POST /api/messages, com as
// mesmas travas de login e HABBLAUD_REMOTE_ALLOW); "Tarefa nova" abre o formulário Novo agente (POST /api/spawn) com o
// pedido já escrito. Fica na gaveta do Đại ca (todas as sessões) e do Lead (as tarefas dele).
import { sessionsOf } from '../../../shared/agents-view';
import { tr } from '../../../shared/i18n';
import { MESSAGE_MAX } from '../../../shared/messages';
import type { AgentInfo } from '../../../shared/types';
import { access } from '../net/access';
import { threadTags } from './thread-tags';
import { assignRecipients, NEW_TASK, NO_RECIPIENT_HINT, pickRecipient, recipientLabel } from './assign-model';
import { MessageComposer } from './composer';
import { canSend, enterSends } from './composer-model';
import type { UiContext } from './context';
import { h, setHidden, setText } from './dom';

export class AssignSection {
  readonly el: HTMLElement;
  private select: HTMLSelectElement;
  private selectKey = '';
  private choice = '';
  private composer: MessageComposer;
  private hint: HTMLElement;
  private newBox: HTMLElement;
  private newText: HTMLTextAreaElement;
  private newGo: HTMLButtonElement;
  private head: HTMLElement;
  private count: HTMLElement;

  constructor(private ctx: UiContext) {
    this.select = h('select', { class: 'ui-assign__select', attrs: { 'aria-label': tr('Quem recebe') } });
    this.select.addEventListener('change', () => {
      this.choice = this.select.value;
      this.ctx.invalidate();
    });
    threadTags.onChange(() => this.ctx.invalidate());
    this.composer = new MessageComposer(ctx, 'drawer');
    this.hint = h('p', { class: 'ui-assign__hint', role: 'status' });
    this.newText = h('textarea', {
      class: 'ui-msg__input ui-assign__new-input',
      attrs: { rows: 3, maxlength: MESSAGE_MAX, placeholder: tr('O que a tarefa nova deve fazer…'), 'aria-label': tr('Pedido da tarefa nova'), enterkeyhint: 'go' },
    });
    this.newText.addEventListener('keydown', (e) => {
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      if (e.key === 'Escape') this.newText.blur();
      else if (enterSends(e)) {
        e.preventDefault();
        this.startNew();
      }
    });
    this.newText.addEventListener('input', () => this.syncNew());
    this.newGo = h('button', { class: 'ui-btn ui-assign__go', type: 'button', text: tr('Escolher o projeto e começar'), on: { click: () => this.startNew() } });
    this.newBox = h('div', { class: 'ui-assign__new' }, this.newText, this.newGo, h('p', { class: 'ui-msg__tip', text: tr('Abre o formulário Novo agente com este pedido: falta só escolher a pasta do projeto.') }));
    this.count = h('span', { class: 'ui-sec__extra' });
    this.head = h('div', { class: 'ui-sec__head' }, h('h3', { class: 'ui-sec__title', text: tr('📋 Passar tarefa') }), this.count);
    this.el = h('section', { class: 'ui-sec ui-assign', hidden: true }, this.head, this.select, this.hint, this.composer.el, this.newBox);
  }

  /** Quem pode receber, dentre `taskIds` (as tarefas do Lead) ou, sem lista, todas as sessões. */
  private recipients(taskIds?: readonly string[]): AgentInfo[] {
    const all = sessionsOf(this.ctx.store.snapshot);
    return assignRecipients(taskIds ? all.filter((a) => taskIds.includes(a.id)) : all);
  }

  /** Mostra o bloco (visible=false esconde). `taskIds` restringe os destinatários (gaveta do Lead). */
  render(visible: boolean, taskIds?: readonly string[]): void {
    const store = this.ctx.store;
    setHidden(this.el, !visible);
    if (!visible) return;
    const canSpawn = access().spawn && !store.mock && !store.replaying;
    threadTags.ensureFresh();
    const list = this.recipients(taskIds);
    const label = (a: AgentInfo): string => recipientLabel({ ...a, title: threadTags.title(a.sessionId, a.title ?? '', a.origin) || undefined });
    this.choice = pickRecipient(this.choice, list, canSpawn);
    setText(this.count, list.length ? String(list.length) : '');

    const key = `${this.choice}|${canSpawn}|` + list.map((a) => `${a.id}:${label(a)}`).join('|');
    if (key !== this.selectKey) {
      this.selectKey = key;
      const opts = list.map((a) => h('option', { text: label(a), attrs: { value: a.id } }));
      if (canSpawn) opts.push(h('option', { text: tr('➕ Tarefa nova'), attrs: { value: NEW_TASK } }));
      this.select.replaceChildren(...opts);
      this.select.value = this.choice;
    }
    setHidden(this.select, list.length === 0 && !canSpawn);

    const toNew = this.choice === NEW_TASK;
    const target = toNew ? undefined : list.find((a) => a.id === this.choice);
    const mode = this.composer.render(target, this.choice);
    const showBox = !!target && mode === 'ready';
    setHidden(this.composer.el, !showBox);
    setHidden(this.newBox, !toNew);
    this.syncNew();

    // Sem destinatário e sem "Tarefa nova", ou mensagens bloqueadas: diz o que fazer.
    let hint = '';
    if (!toNew && !target) hint = NO_RECIPIENT_HINT();
    else if (target && mode !== 'ready') hint = this.composer.modeText;
    else if (!list.length && toNew) hint = NO_RECIPIENT_HINT();
    setText(this.hint, hint);
    setHidden(this.hint, !hint);
  }

  private syncNew(): void {
    this.newGo.disabled = !canSend(this.newText.value);
  }

  private startNew(): void {
    if (!canSend(this.newText.value)) return;
    this.ctx.spawnWith?.(this.newText.value.replace(/\s+$/, ''));
    this.newText.value = '';
    this.syncNew();
  }

  /** Põe o cursor na caixa de escrever (a do destinatário ou a da tarefa nova). */
  focus(): void {
    if (this.el.hidden) return;
    if (this.choice === NEW_TASK) this.newText.focus({ preventScroll: false });
    else this.composer.focus();
  }

  /** Rola até o bloco e foca (atalho "Passar tarefa"). */
  reveal(): void {
    this.el.scrollIntoView({ block: 'start' });
    // No celular, focar abriria o teclado por cima da lista: só foca no computador.
    if (!matchMedia('(pointer: coarse)').matches) this.focus();
  }
}

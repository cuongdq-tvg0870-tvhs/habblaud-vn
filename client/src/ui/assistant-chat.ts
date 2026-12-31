// Conversa com os contatos de IA de fora (Codex) dentro do "💬 Chat" (ui/chat.ts). Usa as mesmas peças da
// conversa com um agente (cabeçalho, bolhas, markdown seguro, caixa de mensagem), com as rotas /api/assistants
// (net/assistants.ts). O servidor recusa segredos e dados de pessoas antes de enviar (server/assistants/screen.ts); aqui só
// aparece o motivo sob a caixa. Código puro em ui/assistants-model.ts.
import type { AssistantInfo, AssistantMessage, ConversationInfo } from '../../../shared/assistants';
import { ASSISTANT_TEXT_MAX, TITLE_RENAME_MAX } from '../../../shared/assistants';
import { tr } from '../../../shared/i18n';
import { createConversation, deleteConversation, fetchAssistants, fetchConversations, fetchHistory, renameConversation, sendAssistantMessage } from '../net/assistants';
import { blockedText, convTitle, OUTSIDE_NOTICE, sendErrorText } from './assistants-model';
import { copyText, h, iconButton, setAttr, setHidden, setStyleVar, setText } from './dom';
import { formatClock } from './format';
import { ICONS } from './icons';
import { renderMarkdown } from './markdown';
import { createAccountChip } from './widgets';

const POLL_BUSY_MS = 4_000;
const CONFIRM_MS = 4_000;
const COPIED_MS = 1_500;

interface Conv {
  messages: AssistantMessage[];
  loaded: boolean;
  /** Mensagem enviada e ainda sem resposta (esta página ou outra aberta). */
  busy: boolean;
  /** Texto enviado por esta página que ainda não voltou do servidor. */
  pending: string | null;
}

const keyOf = (aid: string, cid: string): string => `${aid}:${cid}`;

/** Contatos configurados, as conversas de cada um e o estado de cada conversa. A lista do Chat lê daqui. */
export class AssistantStore {
  infos: AssistantInfo[] = [];
  private lists = new Map<string, ConversationInfo[]>();
  private convs = new Map<string, Conv>();
  private listeners = new Set<() => void>();

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  emit(): void {
    this.listeners.forEach((cb) => cb());
  }

  conv(aid: string, cid: string): Conv {
    const k = keyOf(aid, cid);
    let c = this.convs.get(k);
    if (!c) this.convs.set(k, (c = { messages: [], loaded: false, busy: false, pending: null }));
    return c;
  }

  /** Conversas de um contato, a mais recente primeiro. */
  list(aid: string): readonly ConversationInfo[] {
    return this.lists.get(aid) ?? [];
  }

  allLists(): ReadonlyMap<string, readonly ConversationInfo[]> {
    return this.lists;
  }

  /** Lê a lista de contatos e as conversas de cada um (a lista do Chat mostra título e última linha). */
  async refresh(): Promise<void> {
    this.infos = await fetchAssistants();
    await Promise.all(this.infos.map((a) => this.refreshList(a.id, false)));
    this.emit();
  }

  async refreshList(aid: string, emit = true): Promise<void> {
    const l = await fetchConversations(aid as AssistantInfo['id']);
    if (l) this.lists.set(aid, l);
    if (emit) this.emit();
  }

  async reload(aid: string, cid: string, emit = true): Promise<void> {
    const c = this.conv(aid, cid);
    const r = await fetchHistory(aid as AssistantInfo['id'], cid);
    if (r && c.pending === null) {
      c.messages = r.messages;
      c.busy = r.busy;
      c.loaded = true;
    }
    if (emit) this.emit();
  }

  /** Abre uma conversa nova (nunca apaga). Se já existe uma vazia e parada, reaproveita (não enche a lista de vazias). */
  async create(aid: string): Promise<string | null> {
    const empty = this.list(aid).find((c) => c.messages === 0 && !c.busy && !this.conv(aid, c.id).busy && this.conv(aid, c.id).pending === null);
    if (empty) return empty.id;
    const id = await createConversation(aid as AssistantInfo['id']);
    if (id) await this.refreshList(aid);
    return id;
  }

  async rename(aid: string, cid: string, title: string): Promise<boolean> {
    const ok = await renameConversation(aid as AssistantInfo['id'], cid, title);
    if (ok) await this.refreshList(aid);
    return ok;
  }

  async remove(aid: string, cid: string): Promise<'ok' | 'busy' | 'error'> {
    const r = await deleteConversation(aid as AssistantInfo['id'], cid);
    if (r === 'ok') {
      this.lists.set(aid, this.list(aid).filter((c) => c.id !== cid));
      this.convs.delete(keyOf(aid, cid));
    }
    this.emit();
    return r;
  }

  /** Ids das conversas esperando resposta agora (nesta página). */
  busyIds(): Set<string> {
    const out = new Set<string>();
    for (const [k, c] of this.convs) if (c.busy) out.add(k.slice(k.indexOf(':') + 1));
    return out;
  }
}

export interface AssistantViewHooks {
  onBack(): void;
  onClose(): void;
  /** "+ Conversa nova" no cabeçalho: o Chat abre uma conversa nova do contato. */
  onNew(assistantId: string): void;
  /** A conversa aberta foi apagada (ou não existe mais): o Chat escolhe outra. */
  onDeleted(assistantId: string, convId: string): void;
}

export class AssistantView {
  readonly el: HTMLElement;
  private info: AssistantInfo | null = null;
  private convId: string | null = null;
  private chip = createAccountChip('md');
  private title: HTMLElement;
  private sub: HTMLElement;
  private newBtn: HTMLButtonElement;
  private menuBtn: HTMLButtonElement;
  private menu: HTMLElement;
  private renameBtn: HTMLButtonElement;
  private deleteBtn: HTMLButtonElement;
  private renameInput: HTMLInputElement;
  private renaming = false;
  private scroll: HTMLElement;
  private stream: HTMLElement;
  private status: HTMLElement;
  private box: HTMLTextAreaElement;
  private sendBtn: HTMLButtonElement;
  private note: HTMLElement;
  private shown = '';
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private drafts = new Map<string, string>();

  constructor(
    private store: AssistantStore,
    private hooks: AssistantViewHooks,
  ) {
    const back = h('button', { class: 'ui-chat__back', type: 'button', text: '←', title: tr('Voltar às conversas'), attrs: { 'aria-label': tr('Voltar às conversas') }, on: { click: () => hooks.onBack() } });
    this.title = h('strong', { class: 'ui-chat__ctitle' });
    this.sub = h('span', { class: 'ui-chat__csub' });
    this.newBtn = h('button', { class: 'ui-btn ui-chat__ai-reset', type: 'button', text: tr('+ Conversa nova'), title: tr('Abrir uma conversa nova (as outras ficam guardadas)'), on: { click: () => this.info && this.hooks.onNew(this.info.id) } }) as HTMLButtonElement;
    this.renameInput = h('input', { class: 'ui-chat__ai-rename', type: 'text', hidden: true, attrs: { maxlength: TITLE_RENAME_MAX, autocomplete: 'off', 'aria-label': tr('Nome da conversa') } }) as HTMLInputElement;
    this.renameInput.addEventListener('keydown', (e) => {
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.stopRename(false);
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        this.stopRename(true);
      }
    });
    this.renameInput.addEventListener('blur', () => this.stopRename(true));
    this.renameBtn = h('button', { class: 'ui-chat__ai-menuitem', type: 'button', role: 'menuitem', text: tr('Renomear'), on: { click: () => this.startRename() } }) as HTMLButtonElement;
    this.deleteBtn = h('button', { class: 'ui-chat__ai-menuitem', type: 'button', role: 'menuitem', on: { click: () => void this.onDelete() } }) as HTMLButtonElement;
    this.menu = h('div', { class: 'ui-chat__ai-menu', role: 'menu', hidden: true }, this.renameBtn, this.deleteBtn);
    this.menuBtn = h('button', { class: 'ui-btn ui-chat__ai-more', type: 'button', text: '⋯', title: tr('Mais opções da conversa'), attrs: { 'aria-label': tr('Mais opções da conversa'), 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, on: { click: () => this.toggleMenu() } }) as HTMLButtonElement;
    const more = h('div', { class: 'ui-chat__ai-morewrap' }, this.menuBtn, this.menu);
    this.menuWrap = more;
    const head = h(
      'div',
      { class: 'ui-chat__chead' },
      back,
      this.chip,
      h('div', { class: 'ui-chat__cwho' }, h('div', { class: 'ui-chat__ctitle-row' }, this.title, this.renameInput), h('div', { class: 'ui-chat__csub-row' }, this.sub)),
      this.newBtn,
      more,
      iconButton(ICONS.close, tr('Fechar (Esc)'), () => hooks.onClose(), 'ui-chat__x'),
    );
    this.note = h('p', { class: 'ui-chat__ai-note', role: 'note', text: OUTSIDE_NOTICE() });
    this.status = h('p', { class: 'ui-chat__status', role: 'status' });
    this.stream = h('div', { class: 'ui-chat__stream', attrs: { 'aria-live': 'polite', 'aria-label': tr('Conversa') } });
    this.scroll = h('div', { class: 'ui-chat__scroll', tabIndex: 0 }, this.status, this.stream);
    this.box = h('textarea', { class: 'ui-msg__input', attrs: { rows: 1, maxlength: ASSISTANT_TEXT_MAX, autocomplete: 'off', enterkeyhint: 'send' } }) as HTMLTextAreaElement;
    this.box.addEventListener('input', () => {
      if (this.draftKey) this.drafts.set(this.draftKey, this.box.value);
      this.resize();
      this.syncButton();
    });
    this.box.addEventListener('focus', () => this.resize());
    this.box.addEventListener('keydown', (e) => {
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.box.blur();
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.isComposing) {
        e.preventDefault();
        void this.send();
      }
    });
    this.sendBtn = h('button', { class: 'ui-btn ui-msg__send', type: 'button', text: tr('Enviar'), title: tr('Mandar (Enter)'), attrs: { 'aria-label': tr('Mandar a mensagem') }, on: { click: () => void this.send() } });
    this.blocked = h('p', { class: 'ui-msg__status is-error', role: 'alert', hidden: true });
    const composer = h('div', { class: 'ui-msg ui-msg--chat' }, this.blocked, h('div', { class: 'ui-msg__row' }, this.box, this.sendBtn));
    this.el = h('div', { class: 'ui-chat__conv-box ui-chat__ai', hidden: true }, head, this.note, h('div', { class: 'ui-chat__body' }, this.scroll), h('div', { class: 'ui-chat__foot' }, composer));
  }

  private blocked: HTMLElement;
  private menuWrap: HTMLElement;

  get id(): string | null {
    return this.info?.id ?? null;
  }

  get conv(): string | null {
    return this.convId;
  }

  private get draftKey(): string | null {
    return this.info && this.convId ? keyOf(this.info.id, this.convId) : null;
  }

  /** Mostra a conversa `convId` de `info` (chamado a cada renderização do Chat enquanto ela está aberta). */
  render(info: AssistantInfo, convId: string): void {
    const switched = this.info?.id !== info.id || this.convId !== convId;
    if (switched) this.closeMenu();
    this.info = info;
    this.convId = convId;
    const meta = this.store.list(info.id).find((c) => c.id === convId);
    if (!this.renaming) setText(this.title, meta ? convTitle(meta) : tr('Conversa nova'));
    setText(this.sub, `${info.name} · ${info.model} · ${tr('serviço de fora')}`);
    setText(this.chip, info.chip);
    setStyleVar(this.chip, '--acc', info.color);
    setAttr(this.chip, 'aria-label', info.name);
    if (switched) {
      this.shown = '';
      this.stopRename(false);
      this.box.value = this.drafts.get(keyOf(info.id, convId)) ?? '';
      this.box.style.height = '';
      this.setBlocked('');
      requestAnimationFrame(() => this.resize());
      void this.store.reload(info.id, convId).then(() => this.afterLoad(info.id, convId));
    }
    setAttr(this.box, 'placeholder', tr('Mensagem para {0}…', [info.name]));
    setAttr(this.box, 'aria-label', tr('Mensagem para {0}', [info.name]));
    this.paint(info, convId);
  }

  /** O Chat saiu desta conversa (voltou à lista, fechou ou abriu outra). */
  leave(): void {
    this.stopRename(false);
    this.closeMenu();
    this.info = null;
    this.convId = null;
    this.shown = '';
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private afterLoad(id: string, convId: string): void {
    if (this.info?.id !== id || this.convId !== convId) return;
    this.store.emit();
    this.schedulePoll();
  }

  /** Outra aba ainda esperando a resposta: consulta de novo até chegar. */
  private schedulePoll(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    const info = this.info;
    const convId = this.convId;
    if (!info || !convId) return;
    const c = this.store.conv(info.id, convId);
    if (!c.busy || c.pending !== null) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.store.reload(info.id, convId).then(() => this.afterLoad(info.id, convId));
    }, POLL_BUSY_MS);
  }

  private paint(info: AssistantInfo, convId: string): void {
    const c = this.store.conv(info.id, convId);
    const msgs: AssistantMessage[] = c.pending !== null ? [...c.messages, { id: 'pending', role: 'user', text: c.pending, at: Date.now() }] : c.messages;
    const sig = `${info.id}|${convId}|${msgs.map((m) => `${m.id}:${m.text.length}`).join(',')}|${c.busy}|${c.loaded}`;
    if (sig !== this.shown) {
      this.shown = sig;
      const nearEnd = this.scroll.scrollHeight - this.scroll.scrollTop - this.scroll.clientHeight < 80;
      this.stream.replaceChildren(...msgs.map((m) => this.bubble(m)));
      const status = !c.loaded ? tr('Carregando a conversa…') : c.busy ? tr('{0} está respondendo… (pode levar até 2 minutos)', [info.name]) : msgs.length ? '' : tr('Nenhuma mensagem ainda. Escreva abaixo.');
      setText(this.status, status);
      setHidden(this.status, !status);
      if (nearEnd || c.pending !== null || this.stream.childElementCount <= 2) requestAnimationFrame(() => (this.scroll.scrollTop = this.scroll.scrollHeight));
    }
    this.deleteBtn.disabled = c.busy;
    this.syncButton();
  }

  private time(at: number): HTMLElement {
    return h('time', { class: 'ui-chat__time', text: at ? formatClock(at, false) : '' });
  }

  private bubble(m: AssistantMessage): HTMLElement {
    if (m.role === 'system') return h('div', { class: `ui-chat__sys${m.error ? ' is-error' : ''}`, text: m.text });
    if (m.role === 'user') return h('div', { class: 'ui-chat__msg is-me' }, h('div', { class: 'ui-chat__bubble' }, h('div', { class: 'ui-chat__txt', text: m.text })), m.id === 'pending' ? null : this.time(m.at));
    const md = h('div', { class: 'ui-md ui-chat__md' });
    md.append(renderMarkdown(m.text, { links: true, tables: true }));
    const copy = h('button', { class: 'ui-chat__copy', type: 'button', text: tr('📋 Copiar'), attrs: { 'aria-label': tr('Copiar a resposta') } });
    copy.addEventListener('click', () => {
      void copyText(m.text).then((ok) => {
        setText(copy, ok ? tr('✓ Copiado') : tr('Não foi possível copiar'));
        setTimeout(() => setText(copy, tr('📋 Copiar')), COPIED_MS);
      });
    });
    return h('div', { class: 'ui-chat__msg is-agent' }, h('div', { class: 'ui-chat__bubble' }, md), h('div', { class: 'ui-chat__meta' }, this.time(m.at), copy));
  }

  private setBlocked(text: string): void {
    setText(this.blocked, text);
    setHidden(this.blocked, !text);
  }

  private syncButton(): void {
    const c = this.info && this.convId ? this.store.conv(this.info.id, this.convId) : null;
    this.sendBtn.disabled = !this.box.value.trim() || !!c?.busy || c?.pending != null;
  }

  private resize(): void {
    const box = this.box;
    if (!box.isConnected || box.offsetParent === null) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }

  private async send(): Promise<void> {
    const info = this.info;
    const convId = this.convId;
    if (!info || !convId) return;
    const c = this.store.conv(info.id, convId);
    const text = this.box.value.trim();
    if (!text || c.busy || c.pending !== null) return;
    const here = (): boolean => this.info?.id === info.id && this.convId === convId;
    const dk = keyOf(info.id, convId);
    this.setBlocked('');
    c.pending = text;
    c.busy = true;
    this.box.value = '';
    this.drafts.set(dk, '');
    this.resize();
    this.paint(info, convId);
    this.store.emit();
    const out = await sendAssistantMessage(info.id, convId, text);
    c.pending = null;
    if (out.kind === 'ok') {
      c.messages = [...c.messages, ...out.messages];
      c.busy = false;
    } else {
      c.busy = out.kind === 'busy';
      // Não saiu (bloqueada, outra resposta em andamento ou falha): o texto volta à caixa para você corrigir.
      if (here() && !this.box.value && out.kind !== 'gone') {
        this.box.value = text;
        this.drafts.set(dk, text);
      }
      if (here()) {
        this.setBlocked(out.kind === 'blocked' ? blockedText(out.code) : out.kind === 'busy' ? tr('Já está respondendo: espere a resposta chegar.') : out.kind === 'gone' ? tr('Esta conversa não existe mais.') : sendErrorText(out.kind === 'error' ? out.status : 0));
      }
      if (out.kind === 'busy') void this.store.reload(info.id, convId).then(() => this.afterLoad(info.id, convId));
      if (out.kind === 'gone') {
        c.busy = false;
        await this.store.refreshList(info.id);
        if (here()) this.hooks.onDeleted(info.id, convId);
      }
    }
    if (here()) {
      this.paint(info, convId);
      this.resize();
    }
    // O servidor dá o título e a última linha: atualiza a lista deste contato.
    await this.store.refreshList(info.id);
  }

  // ---------------------------------------------------------------- menu "⋯", renomear e apagar

  private confirming = false;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;

  private toggleMenu(): void {
    if (this.menu.hidden) this.openMenu();
    else this.closeMenu();
  }

  private openMenu(): void {
    this.resetDelete();
    setHidden(this.menu, false);
    setAttr(this.menuBtn, 'aria-expanded', 'true');
    document.addEventListener('pointerdown', this.outside, true);
  }

  private closeMenu(): void {
    this.cancelConfirm();
    setHidden(this.menu, true);
    setAttr(this.menuBtn, 'aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.outside, true);
  }

  private outside = (e: Event): void => {
    if (!this.menuWrap.contains(e.target as Node)) this.closeMenu();
  };

  private resetDelete(): void {
    this.confirming = false;
    setText(this.deleteBtn, tr('Apagar'));
    this.deleteBtn.classList.remove('is-confirm');
  }

  private cancelConfirm(): void {
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    this.resetDelete();
  }

  /** Apagar: o primeiro toque pede confirmação (botão laranja), o segundo apaga a conversa. */
  private async onDelete(): Promise<void> {
    const info = this.info;
    const convId = this.convId;
    if (!info || !convId) return;
    if (!this.confirming) {
      this.confirming = true;
      setText(this.deleteBtn, tr('Apagar mesmo?'));
      this.deleteBtn.classList.add('is-confirm');
      this.confirmTimer = setTimeout(() => this.cancelConfirm(), CONFIRM_MS);
      return;
    }
    this.closeMenu();
    const r = await this.store.remove(info.id, convId);
    if (r === 'ok') {
      this.drafts.delete(keyOf(info.id, convId));
      this.hooks.onDeleted(info.id, convId);
    } else if (this.info?.id === info.id && this.convId === convId) {
      this.setBlocked(r === 'busy' ? tr('Já está respondendo: espere a resposta chegar.') : tr('Não foi possível apagar a conversa.'));
    }
  }

  private startRename(): void {
    const info = this.info;
    const convId = this.convId;
    if (!info || !convId) return;
    this.closeMenu();
    const meta = this.store.list(info.id).find((c) => c.id === convId);
    this.renaming = true;
    this.renameInput.value = meta?.title ?? '';
    setHidden(this.title, true);
    setHidden(this.renameInput, false);
    this.renameInput.focus();
    this.renameInput.select();
  }

  private stopRename(save: boolean): void {
    if (!this.renaming) return;
    this.renaming = false;
    const info = this.info;
    const convId = this.convId;
    const title = this.renameInput.value.trim();
    setHidden(this.renameInput, true);
    setHidden(this.title, false);
    if (!save || !info || !convId || !title) return;
    const meta = this.store.list(info.id).find((c) => c.id === convId);
    if (meta && meta.title === title) return;
    setText(this.title, title);
    void this.store.rename(info.id, convId, title).then((ok) => {
      if (!ok && this.info?.id === info.id && this.convId === convId) this.setBlocked(tr('Não foi possível renomear a conversa.'));
    });
  }
}

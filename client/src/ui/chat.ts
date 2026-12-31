// "💬 Chat": a conversa com os agentes numa tela só, no estilo de um mensageiro (feita para o celular).
// Esquerda (no celular, a primeira tela): as conversas = sessões principais do Claude Code e do Codex, agrupadas por
// projeto (cabeçalho colado, recolhível, chips de filtro), com a última linha, a hora e a situação (trabalhando,
// ESPERANDO VOCÊ, parado). Direita (no celular, tela cheia com ←): bolhas (você à direita, o agente à esquerda, em
// markdown seguro), os passos de ferramentas recolhidos numa linha, os subagentes, o cartão de pergunta/permissão
// (o mesmo da gaveta: ui/permission.ts, com a mesma lógica de shared/answers.ts e POST /api/permissions/:id/decision),
// os anexos das entregas e a caixa de mensagem (ui/composer.ts: POST /api/messages).
// Dados: o mesmo stream SSE do terminal (GET /api/agents/:id/terminal) e GET /api/deliveries; nenhuma rota nova, as
// mesmas travas de login e HABBLAUD_REMOTE_ALLOW. A lógica pura está em ui/chat-model.ts e ui/groups.ts.
import { sessionsOf } from '../../../shared/agents-view';
import { createModelTag, modelLabel, updateModelTag } from './model-tag';
import { tr } from '../../../shared/i18n';
import type { AgentInfo, DeliveryInfo, TerminalEntry } from '../../../shared/types';
import { access } from '../net/access';
import {
  buildChatBlocks,
  chatList,
  chatState,
  matchDeliveries,
  needCount,
  onlyNeed,
  oneLine,
  pendingKind,
  pickAutoOpen,
  stepsLabel,
  toolItems,
  type ChatBlock,
  type ChatListItem,
  type ChatState,
  type StepItem,
} from './chat-model';
import { AssistantStore, AssistantView } from './assistant-chat';
import { assistantKey, convLine, convTitle, nextConv, OPEN_CONV_KEY, parseOpenConv } from './assistants-model';
import type { AssistantInfo, ConversationInfo } from '../../../shared/assistants';
import { createAccountChip } from './widgets';
import { MessageComposer } from './composer';
import { followedSession, sessionSettings } from './session-settings';
import type { UiComponent, UiContext } from './context';
import { DELIVERIES_URL, fileUrl, parseDeliveries } from './deliveries';
import { copyText, h, iconButton, setAttr, setHidden, setStyleVar, setText } from './dom';
import { formatClock, relativeTime } from './format';
import { groupByProject, filterByProject, loadCollapsed, saveCollapsed, validProject } from './groups';
import { groupHeader, needLabel, projectChips } from './groupview';
import { ICONS } from './icons';
import { isDesktop, originalTitleHint, planRename, taggedTitle, titlesWithoutDesktop } from './thread-tags-model';
import { clearTagLabel, tagBadge, TAG_CLASS, threadTags } from './thread-tags';
import { MAX_TITLE } from '../../../shared/thread-tags';
import { closedLast, filterByTag, isClosedTag, loadTagFilter, pruneSelection, saveTagFilter, tagCounts, tagOf, toggleGroupSelection, TAG_FILTERS, type TagFilter } from './thread-tags-model';
import { THREAD_TAGS, type ThreadTag } from '../../../shared/thread-tags';
import { renderMarkdown } from './markdown';
import { PermissionCard } from './permission';
import { parseAppend, parseInit, previewText, TERMINAL_DOM_LIMIT, TERMINAL_UNAVAILABLE_HINT, terminalUrl, TerminalLog } from './terminal';

const COLLAPSED_KEY = 'habblaud.chat.collapsed';
/** Chave do grupo "Assistentes de fora" entre os grupos recolhíveis (não colide com nome de projeto). */
const ASSISTANTS_GROUP = '@assistants';
/** Prefixo da chave (+ id do contato) das conversas recolhidas de cada contato. */
const ASSISTANT_CONV_GROUP = '@assistant:';
/** Distância do fim (px) que ainda conta como "no fim". */
const STICK_PX = 48;
const DELIVERY_POLL_MS = 20_000;
const COPIED_MS = 1_500;
/** Texto seu mais longo que isto fica recolhido (texto colado). */
const USER_PREVIEW_CHARS = 1_200;
const STEP_RESULT_LINES = 4;
const ES_CLOSED = 2;

const STATE_LABEL: Record<ChatState, () => string> = {
  wait: () => tr('Precisa da sua resposta'),
  work: () => tr('Trabalhando'),
  idle: () => tr('Parado'),
};

/** Chave da lista: só reconstrói a lista quando algo visível mudou. */
function listKey(items: readonly ChatListItem[], selected: string | null, chip: string | null, collapsed: ReadonlySet<string>, now: number, extra: string): string {
  const minute = Math.floor(now / 60_000);
  return `${selected}|${chip}|${[...collapsed].join(',')}|${minute}|${extra}|` + items.map((i) => `${i.id}:${i.title}:${i.line}:${i.state}:${i.at}`).join('|');
}

const TAG_FILTER_LABEL: Record<TagFilter, () => string> = {
  ALL: () => tr('Todos'),
  DOING: () => 'DOING',
  PENDING: () => 'PENDING',
  DONE: () => 'DONE',
  CANCEL: () => 'CANCEL',
  NONE: () => tr('Sem tag'),
};
/** Toque longo (celular) que entra no modo de seleção. */
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

/** Assinatura de uma bolha: se não mudou, o elemento é reaproveitado. */
function blockSig(b: ChatBlock, deliveries: readonly DeliveryInfo[] | undefined, subModel = ''): string {
  switch (b.type) {
    case 'user':
    case 'assistant':
      return `${b.type}:${b.text.length}:${deliveries?.map((d) => d.id).join(',') ?? ''}`;
    case 'steps':
      return `steps:${b.items.length}:${b.items.filter((i) => i.done).length}`;
    case 'subagent':
      return `sub:${b.state}:${b.title}:${subModel}`;
    case 'system':
      return `sys:${b.text}`;
  }
}

export class ChatPanel implements UiComponent {
  readonly el: HTMLElement;
  private open = false;
  private selected: string | null = null;
  /** Id de sessão da conversa aberta: o Chat a acompanha quando a sessão volta com outro agente (reinício por /model). */
  private selectedSession = '';
  private chip: string | null = null;
  /** Chip "Cần bạn": só as conversas que esperam você. */
  private needOnly = false;
  private tagFilter: TagFilter = loadTagFilter();
  private selecting = false;
  private picked = new Set<string>();
  private stopTags: (() => void) | null = null;
  private offTags: (() => void) | null = null;
  private suppressClick = false;
  private collapsed = loadCollapsed(COLLAPSED_KEY);
  private lastListKey = '';
  private items: ChatListItem[] = [];

  // Lista
  private listEl: HTMLElement;
  private listBody: HTMLElement;
  private listTitleNeed: HTMLElement;
  private newBtn: HTMLButtonElement;
  private selectBtn: HTMLButtonElement;
  private actionBar: HTMLElement;
  private actionCount: HTMLElement;
  private tagBtn: HTMLButtonElement;
  private renameBarBtn: HTMLButtonElement;
  private tagMenu: HTMLElement;

  // Conversa
  private convEl: HTMLElement;
  private emptyEl: HTMLElement;
  private convBox: HTMLElement;
  private backBtn: HTMLButtonElement;
  private convTitle: HTMLElement;
  private convTitleBtn: HTMLButtonElement;
  private convEdit: HTMLElement;
  private editInput: HTMLInputElement;
  private renameBtn: HTMLButtonElement;
  private convOrig: HTMLElement;
  private convNote: HTMLElement;
  private editing = false;
  private renameWanted = false;
  private convSub: HTMLElement;
  private convModel: HTMLElement;
  private convDot: HTMLElement;
  private scroll: HTMLElement;
  private stream: HTMLElement;
  private status: HTMLElement;
  private pin: HTMLElement;
  private newMsgBtn: HTMLButtonElement;
  private askStrip: HTMLElement;
  /** Cartão fixo no fim da conversa que espera você: a pergunta (e, no app desktop, onde responder). */
  private replyStrip: HTMLElement;
  private replyText: HTMLElement;
  private replyHow: HTMLElement;
  private offNote: HTMLElement;
  private perm: PermissionCard;
  private composer: MessageComposer;
  private lightbox: HTMLDialogElement;
  private lightboxImg: HTMLImageElement;

  // Dados da conversa aberta
  private log = new TerminalLog();
  private source: EventSource | null = null;
  private conn: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'failed' = 'idle';
  private loaded = false;
  private blocks: ChatBlock[] = [];
  private dirty = false;
  private raf = 0;
  private rows = new Map<string, { el: HTMLElement; sig: string }>();
  private follow = true;
  private unread = 0;
  private deliveries: DeliveryInfo[] = [];
  private deliveryTimer: ReturnType<typeof setInterval> | null = null;
  private pendingJump: number | null = null;
  private bound = '';
  /** Contatos de IA de fora (Codex): fixados no topo da lista (ui/assistant-chat.ts). */
  private assistants = new AssistantStore();
  private selectedAssistant: string | null = null;
  /** Conversa aberta do contato (id uuid do servidor); null = nenhuma (contato sem conversas ou ainda carregando). */
  private selectedConv: string | null = null;
  /** O usuário já escolheu algo desde que o Chat abriu: não restaurar a conversa guardada por cima. */
  private pickedSinceShow = false;
  private aiView: AssistantView;

  constructor(private ctx: UiContext) {
    // ---- lista
    this.listTitleNeed = h('span', { class: 'ui-chat__need', hidden: true });
    this.newBtn = h('button', { class: 'ui-btn ui-chat__new', type: 'button', text: tr('➕ Tarefa nova'), on: { click: () => this.newTask() } });
    this.selectBtn = h('button', { class: 'ui-btn ui-chat__select', type: 'button', text: tr('☑ Selecionar'), on: { click: () => this.setSelecting(!this.selecting) } });
    this.listBody = h('div', { class: 'ui-chat__lbody' });
    this.actionCount = h('strong', { class: 'ui-chat__abar-n' });
    const tagBtns = THREAD_TAGS.map((t) => h('button', { class: `ui-chat__abar-btn ui-tagbadge ${TAG_CLASS[t]}`, type: 'button', text: t, on: { click: () => void this.applyPicked(t) } }));
    this.renameBarBtn = h('button', { class: 'ui-chat__abar-btn', type: 'button', text: tr('✏️ Renomear'), hidden: true, on: { click: () => this.renamePicked() } });
    this.actionBar = h(
      'div',
      { class: 'ui-chat__abar', hidden: true, role: 'toolbar', attrs: { 'aria-label': tr('Tags das conversas selecionadas') } },
      this.actionCount,
      h('div', { class: 'ui-chat__abar-btns' }, ...tagBtns, this.renameBarBtn, h('button', { class: 'ui-chat__abar-btn is-clear', type: 'button', text: clearTagLabel(), on: { click: () => void this.applyPicked(null) } })),
      h('button', { class: 'ui-chat__abar-btn is-cancel', type: 'button', text: tr('Cancelar'), on: { click: () => this.setSelecting(false) } }),
    );
    this.listEl = h(
      'div',
      { class: 'ui-chat__list' },
      h('div', { class: 'ui-chat__lhead' }, h('h2', { class: 'ui-chat__ltitle', text: tr('💬 Chat') }), this.listTitleNeed, iconButton(ICONS.close, tr('Fechar (Esc)'), () => this.close(), 'ui-chat__x ui-chat__x--list')),
      h('div', { class: 'ui-chat__lactions' }, this.newBtn, this.selectBtn),
      this.listBody,
      this.actionBar,
    );

    // ---- conversa
    this.backBtn = h('button', { class: 'ui-chat__back', type: 'button', text: '←', title: tr('Voltar às conversas'), attrs: { 'aria-label': tr('Voltar às conversas') }, on: { click: () => this.back() } });
    this.convDot = h('span', { class: 'ui-chat__dot' });
    this.convTitle = h('strong', { class: 'ui-chat__ctitle' });
    this.convTitleBtn = h('button', { class: 'ui-chat__ctitle-btn', type: 'button', title: tr('Renomear a conversa'), attrs: { 'aria-label': tr('Renomear a conversa') }, on: { click: () => this.startRename() } }, this.convTitle);
    this.renameBtn = h('button', { class: 'ui-chat__rename', type: 'button', text: '✏️', title: tr('Renomear a conversa'), attrs: { 'aria-label': tr('Renomear a conversa') }, on: { click: () => this.startRename() } });
    this.convOrig = h('span', { class: 'ui-chat__corig', hidden: true });
    this.convNote = h('div', { class: 'ui-chat__cnote', hidden: true }, h('span', { class: 'ui-chat__cnote-t' }), h('button', { class: 'ui-chat__edit-btn', type: 'button', text: tr('Copiar o comando'), on: { click: () => this.copyRenameCmd() } }));
    this.editInput = h('input', { class: 'ui-chat__edit-input', type: 'text', attrs: { maxlength: MAX_TITLE, 'aria-label': tr('Nome da conversa'), enterkeyhint: 'done' } }) as HTMLInputElement;
    this.editInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') (e.preventDefault(), void this.commitRename(this.editInput.value));
      else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), this.stopRename());
    });
    this.convEdit = h(
      'div',
      { class: 'ui-chat__edit', hidden: true },
      this.editInput,
      h('button', { class: 'ui-chat__edit-btn is-ok', type: 'button', text: '✓', title: tr('Salvar'), attrs: { 'aria-label': tr('Salvar') }, on: { click: () => void this.commitRename(this.editInput.value) } }),
      h('button', { class: 'ui-chat__edit-btn', type: 'button', text: '✕', title: tr('Cancelar'), attrs: { 'aria-label': tr('Cancelar') }, on: { click: () => this.stopRename() } }),
      h('button', { class: 'ui-chat__edit-restore', type: 'button', text: tr('Restaurar o nome original'), on: { click: () => void this.commitRename('') } }),
    );
    this.convSub = h('span', { class: 'ui-chat__csub' });
    this.convModel = createModelTag();
    const termBtn = h('button', { class: 'ui-chat__tool', type: 'button', text: '⌨', title: tr('Abrir o terminal desta sessão'), attrs: { 'aria-label': tr('Abrir o terminal desta sessão') }, on: { click: () => this.openTerminal() } });
    this.tagBtn = h('button', { class: 'ui-chat__tagbtn', type: 'button', attrs: { 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': tr('Tag da conversa') }, on: { click: (e) => (e.stopPropagation(), this.toggleTagMenu()) } });
    this.tagMenu = h(
      'div',
      { class: 'ui-chat__tagmenu', hidden: true, role: 'menu' },
      ...THREAD_TAGS.map((t) => h('button', { class: `ui-chat__tagitem ui-tagbadge ${TAG_CLASS[t]}`, type: 'button', role: 'menuitem', text: t, on: { click: () => void this.setCurrentTag(t) } })),
      h('button', { class: 'ui-chat__tagitem is-clear', type: 'button', role: 'menuitem', text: clearTagLabel(), on: { click: () => void this.setCurrentTag(null) } }),
    );
    const head = h(
      'div',
      { class: 'ui-chat__chead' },
      this.backBtn,
      this.convDot,
      h('div', { class: 'ui-chat__cwho' }, h('div', { class: 'ui-chat__ctitle-row' }, this.convTitleBtn, this.renameBtn), this.convOrig, this.convNote, this.convEdit, h('div', { class: 'ui-chat__csub-row' }, this.convSub, this.convModel)),
      h('div', { class: 'ui-chat__tagwrap' }, this.tagBtn, this.tagMenu),
      termBtn,
      iconButton(ICONS.close, tr('Fechar (Esc)'), () => this.close(), 'ui-chat__x'),
    );
    this.stream = h('div', { class: 'ui-chat__stream', attrs: { 'aria-live': 'polite', 'aria-label': tr('Conversa') } });
    this.status = h('p', { class: 'ui-chat__status', role: 'status' });
    this.perm = new PermissionCard(ctx);
    this.pin = h('div', { class: 'ui-chat__pin' }, this.perm.el);
    this.scroll = h('div', { class: 'ui-chat__scroll', tabIndex: 0 }, this.status, this.stream, this.pin);
    this.scroll.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.newMsgBtn = h('button', { class: 'ui-chat__newmsg', type: 'button', hidden: true, on: { click: () => this.jumpToEnd() } });
    this.askStrip = h('div', { class: 'ui-chat__ask', hidden: true }, h('span', { text: tr('❓ O agente fez uma pergunta: responda aqui embaixo.') }));
    this.offNote = h('p', { class: 'ui-chat__off', hidden: true });
    this.composer = new MessageComposer(ctx, 'chat', { lenient: true });
    this.replyText = h('strong', { class: 'ui-chat__reply-q' });
    this.replyHow = h('span', { class: 'ui-chat__reply-how' });
    this.replyStrip = h('div', { class: 'ui-chat__reply', hidden: true, role: 'status' }, h('span', { text: '✋', attrs: { 'aria-hidden': 'true' } }), h('div', { class: 'ui-chat__reply-body' }, this.replyText, this.replyHow));
    const foot = h('div', { class: 'ui-chat__foot' }, this.replyStrip, this.askStrip, this.offNote, this.composer.el);
    this.convBox = h('div', { class: 'ui-chat__conv-box' }, head, h('div', { class: 'ui-chat__body' }, this.scroll, this.newMsgBtn), foot);
    this.emptyEl = h('div', { class: 'ui-chat__empty' }, h('p', { text: tr('Escolha uma conversa à esquerda.') }));
    this.aiView = new AssistantView(this.assistants, {
      onBack: () => this.back(),
      onClose: () => this.close(),
      onNew: (aid) => void this.newConversation(aid),
      onDeleted: (aid, cid) => this.afterDeleted(aid, cid),
    });
    this.assistants.onChange(() => this.ctx.invalidate());
    this.convEl = h('div', { class: 'ui-chat__conv' }, this.emptyEl, this.convBox, this.aiView.el);

    this.lightboxImg = h('img', { class: 'ui-chat__lbimg', attrs: { alt: '' } });
    this.lightbox = h('dialog', { class: 'ui-chat__lightbox', attrs: { 'aria-label': tr('Imagem') } }, this.lightboxImg) as HTMLDialogElement;
    this.lightbox.addEventListener('click', () => this.lightbox.close());

    this.el = h('section', { class: 'ui-chat', hidden: true, role: 'dialog', attrs: { 'aria-label': tr('Chat') } }, this.listEl, this.convEl, this.lightbox);
    this.el.addEventListener('keydown', (e) => {
      // Os atalhos globais (F, T, G...) não valem aqui dentro.
      if (!e.ctrlKey && !e.metaKey && (e.target as HTMLElement).closest?.('textarea,input')) e.stopPropagation();
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Abre o Chat (lista); com `agentId`, já na conversa; `at` rola até o turno daquela hora. */
  show(agentId?: string, opts: { at?: number; needOnly?: boolean } = {}): void {
    this.open = true;
    if (opts.needOnly !== undefined) this.needOnly = opts.needOnly;
    setHidden(this.el, false);
    this.ctx.root.classList.add('has-chat');
    this.pickedSinceShow = !!agentId;
    void this.assistants.refresh().then(() => this.restoreConv());
    if (!this.stopTags) this.stopTags = threadTags.start();
    this.offTags ??= threadTags.onChange(() => this.ctx.invalidate());
    if (agentId) this.select(agentId, opts.at);
    else if (!this.selected && !this.ctx.isNarrow()) {
      // No computador a conversa mais urgente já abre ao lado da lista.
      const first = pickAutoOpen(this.items.length ? this.items : chatList(sessionsOf(this.ctx.store.snapshot)));
      if (first) this.select(first.id);
    }
    this.ctx.invalidate();
  }

  toggle(): void {
    if (this.open) this.close();
    else this.show();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    setHidden(this.el, true);
    this.ctx.root.classList.remove('has-chat');
    this.stopTags?.();
    this.stopTags = null;
    this.offTags?.();
    this.offTags = null;
    this.closeTagMenu();
    this.selecting = false;
    this.picked.clear();
    this.disconnect();
    this.stopDeliveries();
    this.bound = '';
    this.aiView.leave();
    if (this.lightbox.open) this.lightbox.close();
  }

  /** Esc: fecha a imagem, volta à lista (celular) ou fecha o Chat. Devolve true se tratou. */
  escape(): boolean {
    if (!this.open) return false;
    if (this.lightbox.open) {
      this.lightbox.close();
      return true;
    }
    if (this.editing) {
      this.stopRename();
      return true;
    }
    if (this.tagMenuOpen()) {
      this.closeTagMenu();
      return true;
    }
    if (this.selecting) {
      this.setSelecting(false);
      return true;
    }
    if ((this.selected || this.selectedAssistant) && this.ctx.isNarrow() && this.el.classList.contains('is-conv')) {
      this.back();
      return true;
    }
    this.close();
    return true;
  }

  // ---------------------------------------------------------------- seleção

  /** Abre a conversa com um contato de IA de fora; a conversa do agente que estava aberta é solta. */
  private selectConv(id: string, convId: string): void {
    this.pickedSinceShow = true;
    this.selected = null;
    this.selectedSession = '';
    this.bound = '';
    this.disconnect();
    this.stopDeliveries();
    this.selectedAssistant = id;
    this.selectedConv = convId;
    try {
      localStorage.setItem(OPEN_CONV_KEY, JSON.stringify({ id, conv: convId }));
    } catch {
      // sem armazenamento: só não lembra ao recarregar
    }
    this.pendingJump = null;
    this.el.classList.add('is-conv');
    this.ctx.invalidate();
  }

  private forgetConv(): void {
    this.selectedConv = null;
    try {
      localStorage.removeItem(OPEN_CONV_KEY);
    } catch {
      // ignora
    }
  }

  /** Ao recarregar a página: volta à conversa de contato que estava aberta (se ainda existe e nada foi escolhido antes). */
  private restoreConv(): void {
    if (!this.open || this.pickedSinceShow) return;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(OPEN_CONV_KEY);
    } catch {
      // ignora
    }
    const saved = parseOpenConv(raw);
    if (saved && this.assistants.infos.some((a) => a.id === saved.id) && this.assistants.list(saved.id).some((c) => c.id === saved.conv)) this.selectConv(saved.id, saved.conv);
    else if (saved && this.assistants.allLists().has(saved.id)) this.forgetConv();
  }

  /** "+ Conversa nova" de um contato: abre (ou reaproveita a vazia) e entra nela. */
  private async newConversation(aid: string): Promise<void> {
    const id = await this.assistants.create(aid);
    if (!id) return this.ctx.announce(tr('Não foi possível abrir uma conversa nova.'));
    this.collapsed.delete(`${ASSISTANT_CONV_GROUP}${aid}`);
    saveCollapsed(COLLAPSED_KEY, this.collapsed);
    this.selectConv(aid, id);
  }

  /** A conversa aberta foi apagada: abre a mais recente que sobrou; sem nenhuma, volta à lista (celular) ou ao quadro vazio. */
  private afterDeleted(aid: string, convId: string): void {
    if (this.selectedAssistant !== aid || this.selectedConv !== convId) return this.ctx.invalidate();
    const next = nextConv(this.assistants.list(aid), convId);
    if (next) return this.selectConv(aid, next);
    this.forgetConv();
    if (this.ctx.isNarrow()) this.back();
    else this.ctx.invalidate();
  }

  private select(id: string, at?: number): void {
    this.pickedSinceShow = true;
    this.selectedAssistant = null;
    this.forgetConv();
    if (this.selected !== id) {
      this.selected = id;
      this.selectedSession = '';
      this.bound = '';
    }
    this.pendingJump = at ?? null;
    this.el.classList.add('is-conv');
    this.ctx.invalidate();
  }

  private back(): void {
    if (this.selectedAssistant) this.forgetConv();
    this.el.classList.remove('is-conv');
    this.ctx.invalidate();
  }

  private newTask(): void {
    this.ctx.spawnWith?.('');
  }

  private openTerminal(): void {
    const id = this.selected;
    if (!id) return;
    this.ctx.select({ type: 'agent', id });
    this.ctx.terminals?.open(id);
  }

  // ---------------------------------------------------------------- render

  render(): void {
    if (!this.open) return;
    const store = this.ctx.store;
    if (store.mock || store.replaying) return this.close();
    const now = this.ctx.now();
    const sessions = sessionsOf(store.snapshot);
    this.items = chatList(sessions, titlesWithoutDesktop(threadTags.titles, sessions), threadTags.tags);
    this.renderList(now);
    if (this.selectedAssistant) {
      const info = this.assistants.infos.find((a) => a.id === this.selectedAssistant);
      if (info) {
        // Conversa aberta que sumiu da lista já carregada (apagada em outra aba): abre a mais recente ou fica sem nenhuma.
        if (this.selectedConv && this.assistants.allLists().has(info.id) && !this.assistants.list(info.id).some((c) => c.id === this.selectedConv)) {
          this.selectedConv = this.assistants.list(info.id)[0]?.id ?? null;
          if (!this.selectedConv) this.forgetConv();
        }
        return this.renderAssistant(info);
      }
      // O contato deixou de existir (variáveis tiradas): volta à lista.
      this.selectedAssistant = null;
      this.selectedConv = null;
      this.el.classList.remove('is-conv');
    }
    // Conversa escolhida que sumiu (sessão encerrada): volta à lista.
    let agent = this.selected ? sessions.find((a) => a.id === this.selected) : undefined;
    if (this.selected && this.selectedSession && (!agent || agent.status === 'offline' || agent.status === 'done')) {
      // /model ou /effort reiniciou a sessão: ela volta com outro pid (mesmo id de sessão) ou, se virou cópia, com o id curto novo.
      const short = followedSession(this.selectedSession);
      const next = sessions.find((a) => a.kind === 'main' && a.provider !== 'codex' && a.status !== 'offline' && a.status !== 'done' && (a.sessionId === this.selectedSession || (!!short && a.sessionId.startsWith(short))));
      if (next && next.id !== this.selected) {
        this.composer.adoptState(this.selected, next.id);
        this.selected = next.id;
        this.bound = '';
        agent = next;
      }
    }
    if (agent) this.selectedSession = agent.sessionId;
    if (this.selected && !agent) {
      this.selected = null;
      this.bound = '';
      this.disconnect();
      this.el.classList.remove('is-conv');
    }
    this.renderConversation(agent, now);
  }

  private renderList(now: number): void {
    const need = needCount(this.items);
    setText(this.listTitleNeed, need ? needLabel(need) : '');
    setHidden(this.listTitleNeed, need === 0);
    setHidden(this.newBtn, !access().spawn);
    const canTag = access().messages && threadTags.available;
    if (!canTag && this.selecting) this.selecting = false;
    setHidden(this.selectBtn, !canTag || !this.items.length);
    const tags = threadTags.tags;
    this.picked = pruneSelection(this.picked, this.items.map((i) => i.sessionId));
    const projects = groupByProject(this.items.map((i) => ({ ...i, at: i.mark, order: i.started, project: i.project, need: i.need })));
    this.chip = validProject(this.chip, projects.map((g) => g.project));
    if (this.needOnly && need === 0) this.needOnly = false;
    const extra = `${this.needOnly}|${this.editing}|${this.tagFilter}|${this.selecting}|${[...this.picked].join(',')}|` + this.items.map((i) => `${i.sessionId}=${tagOf(tags, i.sessionId) ?? ''}`).join(',');
    const aiBusy = this.assistants.busyIds();
    const aiExtra = `${extra}|ai:${this.selectedAssistant}:${this.selectedConv}:${assistantKey(this.assistants.infos, this.assistants.allLists(), aiBusy)}`;
    const key = listKey(this.items, this.selected, this.chip, this.collapsed, now, aiExtra);
    this.renderActionBar();
    if (key === this.lastListKey) return;
    this.lastListKey = key;
    this.selectBtn.classList.toggle('is-on', this.selecting);
    setText(this.selectBtn, this.selecting ? tr('✕ Sair da seleção') : tr('☑ Selecionar'));
    this.listEl.classList.toggle('is-selecting', this.selecting);
    const byProject = filterByProject(onlyNeed(this.items, this.needOnly), this.chip);
    const shown = groupByProject(filterByTag(byProject, tags, this.tagFilter).map((i) => ({ ...i, at: i.mark, order: i.started })));
    const counts = tagCounts(byProject, tags);
    const body: HTMLElement[] = [
      this.assistantGroup(aiBusy, now),
      this.needChip(need),
      projectChips(projects, this.chip, (p) => {
        this.chip = p;
        this.ctx.invalidate();
      }),
      this.tagChips(counts),
    ];
    if (!this.items.length) body.push(h('p', { class: 'ui-chat__none', text: tr('Nenhuma sessão aberta agora. Comece uma com “➕ Tarefa nova”.') }));
    else if (!shown.length) body.push(h('p', { class: 'ui-chat__none', text: tr('Nenhuma conversa com este filtro.') }));
    for (const g of shown) {
      const isCollapsed = this.collapsed.has(g.project);
      const head = groupHeader(g, isCollapsed, () => this.toggleGroup(g.project));
      const sec = h('section', { class: 'ui-grp' });
      if (this.selecting) {
        const ids = g.items.map((i) => i.sessionId);
        const all = ids.every((id) => this.picked.has(id));
        const pickAll = h('button', { class: `ui-chat__grppick${all ? ' is-on' : ''}`, type: 'button', text: all ? tr('Desmarcar o grupo') : tr('Selecionar o grupo'), attrs: { 'aria-pressed': String(all) }, on: { click: () => this.pickGroup(ids) } });
        sec.append(h('div', { class: 'ui-grp__headrow' }, head, pickAll));
      } else sec.append(head);
      if (!isCollapsed) sec.append(h('ul', { class: 'ui-chat__rows' }, ...g.items.map((i) => h('li', {}, this.listRow(i, now)))));
      body.push(sec);
    }
    this.listBody.replaceChildren(...body);
  }

  /** Grupo fixo no topo: Codex (só se configurado), cada um com as suas conversas. Some sem contatos e no modo de seleção em massa. */
  private assistantGroup(busy: ReadonlySet<string>, now: number): HTMLElement {
    const sec = h('section', { class: 'ui-grp ui-chat__ai-grp' });
    if (!this.assistants.infos.length || this.selecting) {
      sec.hidden = true;
      return sec;
    }
    const isCollapsed = this.collapsed.has(ASSISTANTS_GROUP);
    sec.append(groupHeader({ project: tr('Assistentes de fora'), items: this.assistants.infos, need: 0 }, isCollapsed, () => this.toggleGroup(ASSISTANTS_GROUP)));
    if (!isCollapsed) sec.append(h('ul', { class: 'ui-chat__rows' }, ...this.assistants.infos.map((a) => h('li', { class: 'ui-chat__ai-item' }, ...this.assistantItem(a, busy, now)))));
    return sec;
  }

  /** Um contato: linha de cabeçalho (abre/fecha as conversas + "+ Conversa nova") e a lista das conversas dele. */
  private assistantItem(a: AssistantInfo, busy: ReadonlySet<string>, now: number): HTMLElement[] {
    const chip = createAccountChip('md');
    setText(chip, a.chip);
    setStyleVar(chip, '--acc', a.color);
    const key = `${ASSISTANT_CONV_GROUP}${a.id}`;
    const closed = this.collapsed.has(key);
    const convs = this.assistants.list(a.id);
    const head = h(
      'div',
      { class: 'ui-chat__ai-head' },
      h(
        'button',
        { class: 'ui-chat__ai-toggle', type: 'button', attrs: { 'aria-expanded': String(!closed), 'aria-label': tr('Conversas de {0}', [a.name]) }, on: { click: () => this.toggleGroup(key) } },
        h('span', { class: 'ui-chat__ai-caret', text: closed ? '▸' : '▾', attrs: { 'aria-hidden': 'true' } }),
        chip,
        h('span', { class: 'ui-chat__rbody' }, h('span', { class: 'ui-chat__rtop' }, h('strong', { class: 'ui-chat__rtitle', text: a.name }), h('span', { class: 'ui-chat__tag', text: tr('serviço de fora') })), h('span', { class: 'ui-chat__rline', text: tr('{0} conversas', [convs.length]) })),
      ),
      h('button', { class: 'ui-btn ui-chat__ai-add', type: 'button', text: tr('+ Conversa nova'), title: tr('Abrir uma conversa nova (as outras ficam guardadas)'), on: { click: () => void this.newConversation(a.id) } }),
    );
    if (closed) return [head];
    if (!convs.length) return [head, h('p', { class: 'ui-chat__none ui-chat__ai-none', text: tr('Nenhuma conversa ainda. Use “+ Conversa nova”.') })];
    return [head, h('ul', { class: 'ui-chat__rows ui-chat__ai-convs' }, ...convs.map((c) => h('li', {}, this.convRow(a, c, busy.has(c.id) || c.busy === true, now))))];
  }

  private convRow(a: AssistantInfo, c: ConversationInfo, busy: boolean, now: number): HTMLElement {
    const sel = a.id === this.selectedAssistant && c.id === this.selectedConv;
    const at = c.lastAt || c.updatedAt;
    return h(
      'button',
      { class: `ui-chat__row ui-chat__ai-row ui-chat__ai-conv${busy ? ' is-work' : ''}${sel ? ' is-sel' : ''}`, type: 'button', attrs: { 'aria-current': sel ? 'true' : 'false' }, on: { click: () => this.selectConv(a.id, c.id) } },
      h(
        'span',
        { class: 'ui-chat__rbody' },
        h('span', { class: 'ui-chat__rtop' }, h('strong', { class: 'ui-chat__rtitle', text: convTitle(c) }), h('span', { class: 'ui-chat__rtime', text: at ? relativeTime(at, now) : '' })),
        h('span', { class: 'ui-chat__rline', text: busy ? tr('{0} está respondendo…', [a.name]) : convLine(c) }),
      ),
    );
  }

  /** Chip "Cần bạn (N)" na frente dos chips de tag: filtra só as conversas que esperam você. Some sem ninguém esperando. */
  private needChip(need: number): HTMLElement {
    const row = h('div', { class: 'ui-grp-chips ui-chat__needchips', role: 'group', attrs: { 'aria-label': tr('Filtrar por quem espera você') } });
    if (need === 0) {
      row.hidden = true;
      return row;
    }
    row.append(
      h(
        'button',
        {
          class: `ui-grp-chip ui-chat__needchip${this.needOnly ? ' is-on' : ''}`,
          type: 'button',
          attrs: { 'aria-pressed': String(this.needOnly) },
          on: {
            click: () => {
              this.needOnly = !this.needOnly;
              this.ctx.invalidate();
            },
          },
        },
        h('span', { class: 'ui-grp-chip__name', text: tr('Precisa de você ({0})', [need]) }),
      ),
    );
    return row;
  }

  /** Chips de filtro por tag (combinam com os chips de projeto). Escondidos enquanto ninguém tem tag e o filtro é "Todos". */
  private tagChips(counts: Record<TagFilter, number>): HTMLElement {
    const row = h('div', { class: 'ui-grp-chips ui-chat__tagchips', role: 'group', attrs: { 'aria-label': tr('Filtrar por tag') } });
    if (counts.NONE === counts.ALL && this.tagFilter === 'ALL') {
      row.hidden = true;
      return row;
    }
    for (const f of TAG_FILTERS) {
      const on = this.tagFilter === f;
      const cls = f === 'ALL' || f === 'NONE' ? '' : ` ${TAG_CLASS[f]}`;
      row.append(
        h(
          'button',
          { class: `ui-grp-chip ui-chat__tagchip${cls}${on ? ' is-on' : ''}`, type: 'button', attrs: { 'aria-pressed': String(on) }, on: { click: () => this.pickTagFilter(f) } },
          h('span', { class: 'ui-grp-chip__name', text: TAG_FILTER_LABEL[f]() }),
          h('span', { class: 'ui-grp-chip__n', text: String(counts[f]) }),
        ),
      );
    }
    return row;
  }

  private pickTagFilter(f: TagFilter): void {
    this.tagFilter = f;
    saveTagFilter(f);
    this.ctx.invalidate();
  }

  // ---------------------------------------------------------------- seleção em massa

  private setSelecting(on: boolean): void {
    this.selecting = on;
    if (!on) this.picked.clear();
    this.ctx.invalidate();
  }

  private pick(sessionId: string): void {
    if (this.picked.has(sessionId)) this.picked.delete(sessionId);
    else this.picked.add(sessionId);
    this.ctx.invalidate();
  }

  private pickGroup(ids: readonly string[]): void {
    this.picked = toggleGroupSelection(this.picked, ids);
    this.ctx.invalidate();
  }

  private renderActionBar(): void {
    setHidden(this.actionBar, !this.selecting);
    setText(this.actionCount, tr('Selecionados: {0}', [this.picked.size]));
    for (const b of this.actionBar.querySelectorAll<HTMLButtonElement>('.ui-chat__abar-btn:not(.is-cancel)')) b.disabled = this.picked.size === 0;
    const only = this.picked.size === 1 ? this.items.find((i) => i.sessionId === [...this.picked][0]) : undefined;
    setHidden(this.renameBarBtn, this.picked.size !== 1 || !!(only && only.origin === 'desktop'));
  }

  // ---------------------------------------------------------------- renomear

  private startRename(): void {
    const agent = this.selected ? this.ctx.agent(this.selected) : undefined;
    if (!agent || isDesktop(agent) || !access().messages || !threadTags.available || this.editing) return;
    this.editing = true;
    this.editInput.value = threadTags.title(agent.sessionId, agent.title || agent.name, agent.origin);
    this.ctx.invalidate();
    setTimeout(() => (this.editInput.focus(), this.editInput.select()), 0);
  }

  private copyRenameCmd(): void {
    const agent = this.selected ? this.ctx.agent(this.selected) : undefined;
    const s = agent ? threadTags.sync.get(agent.sessionId) : undefined;
    if (s) void copyText(`/rename ${s.name}`).then((ok) => ok && this.ctx.announce(tr('Comando copiado.')));
  }

  private stopRename(): void {
    this.editing = false;
    this.ctx.invalidate();
  }

  private async commitRename(value: string): Promise<void> {
    const agent = this.selected ? this.ctx.agent(this.selected) : undefined;
    this.editing = false;
    this.ctx.invalidate();
    if (!agent) return;
    const err = await threadTags.renameThread(agent, value);
    if (err) this.ctx.announce(err);
  }

  /** Chế độ chọn với đúng 1 thread: mở thread đó và vào ô sửa tên. */
  private renamePicked(): void {
    if (this.picked.size !== 1) return;
    const sid = [...this.picked][0];
    const item = this.items.find((i) => i.sessionId === sid);
    if (!item) return;
    this.setSelecting(false);
    this.renameWanted = true;
    this.select(item.id);
  }

  private async applyPicked(tag: ThreadTag | null): Promise<void> {
    const ids = [...this.picked];
    if (!ids.length) return;
    this.picked.clear();
    this.selecting = false;
    this.ctx.invalidate();
    const err = await threadTags.apply(ids, tag);
    if (err) return this.ctx.announce(err);
    await this.renameForTag(ids, tag);
  }

  /** Sau khi gắn/bỏ thẻ: phiên CLI nhận được tin thì đổi tên thành `<TAG>: <tên>` (gửi /rename), tuần tự từng phiên. */
  private async renameForTag(sessionIds: readonly string[], tag: ThreadTag | null): Promise<void> {
    for (const sid of sessionIds) {
      const item = this.items.find((i) => i.sessionId === sid);
      const agent = item ? this.ctx.agent(item.id) : undefined;
      if (!agent || agent.origin !== 'cli') continue;
      const cur = threadTags.title(agent.sessionId, agent.title || agent.name, agent.origin).trim();
      const next = taggedTitle(cur, tag);
      if (!next || next === cur || !planRename(agent, next).send) continue;
      const err = await threadTags.renameThread(agent, next);
      if (err) this.ctx.announce(err);
    }
  }

  // ---------------------------------------------------------------- tag da conversa aberta

  private tagMenuOpen(): boolean {
    return !this.tagMenu.hidden;
  }

  private closeTagMenu(): void {
    setHidden(this.tagMenu, true);
    setAttr(this.tagBtn, 'aria-expanded', 'false');
    document.removeEventListener('click', this.onDocClick);
  }

  private onDocClick = (): void => this.closeTagMenu();

  private toggleTagMenu(): void {
    if (this.tagMenuOpen()) return this.closeTagMenu();
    setHidden(this.tagMenu, false);
    setAttr(this.tagBtn, 'aria-expanded', 'true');
    document.addEventListener('click', this.onDocClick);
  }

  private async setCurrentTag(tag: ThreadTag | null): Promise<void> {
    this.closeTagMenu();
    const agent = this.selected ? this.ctx.agent(this.selected) : undefined;
    if (!agent) return;
    const err = await threadTags.apply([agent.sessionId], tag);
    if (err) return this.ctx.announce(err);
    await this.renameForTag([agent.sessionId], tag);
  }

  private toggleGroup(project: string): void {
    if (!this.collapsed.delete(project)) this.collapsed.add(project);
    saveCollapsed(COLLAPSED_KEY, this.collapsed);
    this.ctx.invalidate();
  }

  private listRow(i: ChatListItem, now: number): HTMLElement {
    const tag = tagOf(threadTags.tags, i.sessionId);
    const picked = this.picked.has(i.sessionId);
    const closed = isClosedTag(tag);
    const row = h(
      'button',
      {
        class: `ui-chat__row is-${i.state}${i.id === this.selected ? ' is-sel' : ''}${closed ? ' is-closed' : ''}${tag === 'CANCEL' ? ' is-cancelled' : ''}${this.selecting && picked ? ' is-picked' : ''}`,
        type: 'button',
        attrs: this.selecting ? { 'aria-pressed': String(picked) } : undefined,
        on: {
          click: () => {
            if (this.suppressClick) {
              this.suppressClick = false;
              return;
            }
            if (this.selecting) this.pick(i.sessionId);
            else this.select(i.id);
          },
        },
      },
      this.selecting ? h('span', { class: `ui-chat__tick${picked ? ' is-on' : ''}`, text: picked ? '✓' : '', attrs: { 'aria-hidden': 'true' } }) : null,
      h('span', { class: `ui-chat__dot is-${i.state}`, attrs: { 'aria-hidden': 'true' } }),
      h(
        'span',
        { class: 'ui-chat__rbody' },
        h('span', { class: 'ui-chat__rtop' }, h('strong', { class: 'ui-chat__rtitle', text: i.title }), tagBadge(tag), i.provider === 'codex' ? h('span', { class: 'ui-chat__tag', text: 'Codex' }) : null, i.origin ? h('span', { class: 'ui-chat__origin', text: i.origin === 'desktop' ? 'App' : 'CLI' }) : null, h('time', { class: 'ui-chat__rtime', text: relativeTime(i.at, now) })),
        h('span', { class: 'ui-chat__rline', text: i.line }),
        i.state === 'wait' ? h('span', { class: 'ui-chat__badge', text: STATE_LABEL.wait() }) : null,
      ),
    );
    this.bindLongPress(row, i.sessionId);
    return row;
  }

  /** Toque longo numa linha (celular) entra no modo de seleção com ela marcada. */
  private bindLongPress(row: HTMLElement, sessionId: string): void {
    if (this.selecting || !access().messages || !threadTags.available) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let x = 0;
    let y = 0;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      x = e.clientX;
      y = e.clientY;
      cancel();
      timer = setTimeout(() => {
        timer = null;
        this.suppressClick = true;
        this.selecting = true;
        this.picked.add(sessionId);
        this.ctx.invalidate();
      }, LONG_PRESS_MS);
    });
    row.addEventListener('pointermove', (e) => {
      if (timer && Math.hypot(e.clientX - x, e.clientY - y) > LONG_PRESS_MOVE_PX) cancel();
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) row.addEventListener(ev, cancel);
    row.addEventListener('contextmenu', (e) => {
      if (timer || this.suppressClick) e.preventDefault();
    });
  }

  private renderAssistant(info: AssistantInfo): void {
    setHidden(this.convBox, true);
    const conv = this.selectedConv;
    // Contato sem conversa aberta (ainda carregando ou todas apagadas): quadro vazio, "+ Conversa nova" na lista.
    setHidden(this.emptyEl, !!conv);
    setHidden(this.aiView.el, !conv);
    this.el.classList.toggle('has-sel', !!conv);
    if (conv) this.aiView.render(info, conv);
    else if (this.aiView.id) this.aiView.leave();
  }

  private renderConversation(agent: AgentInfo | undefined, now: number): void {
    const has = !!agent;
    setHidden(this.aiView.el, true);
    if (this.aiView.id) this.aiView.leave();
    setHidden(this.emptyEl, has);
    setHidden(this.convBox, !has);
    this.el.classList.toggle('has-sel', has);
    if (!agent) return;
    const state = chatState(agent);
    const orig = agent.title || agent.name;
    const shown = threadTags.title(agent.sessionId, orig, agent.origin);
    const hint = originalTitleHint(threadTags.titles, agent.sessionId, orig, agent.origin);
    const canRename = access().messages && threadTags.available && !isDesktop(agent);
    setText(this.convTitle, shown);
    setAttr(this.convTitleBtn, 'title', hint ? `${shown}\n${tr('Nome original: {0}', [hint])}` : tr('Renomear a conversa'));
    this.convTitleBtn.disabled = !canRename;
    setHidden(this.renameBtn, !canRename || this.editing);
    setText(this.convOrig, hint ? tr('Nome original: {0}', [hint]) : '');
    setHidden(this.convOrig, !hint || this.editing);
    const syncState = threadTags.checkSync(agent.sessionId, agent.title);
    const pend = threadTags.sync.get(agent.sessionId);
    const showNote = syncState === 'timeout' && !!pend && !this.editing;
    setHidden(this.convNote, !showNote);
    if (showNote) setText(this.convNote.firstElementChild as HTMLElement, tr('Só mudou no Habblaud: digite /rename <nome> na sessão para mudar também no Claude Code.'));
    setHidden(this.convEdit, !this.editing);
    setHidden(this.convTitleBtn, this.editing);
    if (!canRename && this.editing) this.stopRename();
    if (this.renameWanted && canRename) {
      this.renameWanted = false;
      this.startRename();
    }
    const cfg = sessionSettings(agent.sessionId);
    const model = agent.provider === 'codex' ? undefined : (cfg.model ?? agent.model);
    setText(this.convSub, [agent.repo, STATE_LABEL[state](), agent.provider === 'codex' ? 'Codex' : ''].filter(Boolean).join(' · '));
    updateModelTag(this.convModel, model, cfg.effort ?? agent.effort);
    this.convDot.className = `ui-chat__dot is-${state}`;
    const cur = tagOf(threadTags.tags, agent.sessionId);
    const canTag = access().messages && threadTags.available;
    setHidden(this.tagBtn.parentElement as HTMLElement, !canTag && !cur);
    this.tagBtn.disabled = !canTag;
    this.tagBtn.className = `ui-chat__tagbtn ui-tagbadge ${cur ? TAG_CLASS[cur] : 'is-none'}`;
    setText(this.tagBtn, cur ?? tr('🏷 Tag'));

    if (this.bound !== agent.id) {
      this.bound = agent.id;
      this.startConversation(agent);
    }
    this.flush(agent, now);

    // Cartão de pergunta/permissão (o mesmo da gaveta), colado no fim da conversa.
    this.perm.render(agent);
    const kind = pendingKind(agent, this.blocks);
    setHidden(this.askStrip, kind !== 'text');
    this.convBox.classList.toggle('is-asking', kind === 'ask' || kind === 'perm' || kind === 'text');
    const reply = kind === 'reply';
    const inApp = reply && agent.origin === 'desktop';
    setHidden(this.replyStrip, !reply);
    if (reply) {
      setText(this.replyText, agent.waitingFor ?? '');
      setText(this.replyHow, inApp ? tr('Responda no app Claude desktop.') : tr('Responda na caixa de mensagem abaixo.'));
    }
    this.convBox.classList.toggle('is-asking', kind === 'ask' || kind === 'perm' || kind === 'text' || reply);
    const mode = this.composer.render(agent, agent.id);
    // Sessão do app desktop esperando resposta: não há onde responder por aqui, então some a caixa.
    setHidden(this.composer.el, inApp);
    setText(this.offNote, mode === 'off' ? this.composer.modeText : '');
    setHidden(this.offNote, mode !== 'off');
    if (this.perm.visible && this.follow) this.scrollToEnd();
  }

  // ---------------------------------------------------------------- dados

  private startConversation(agent: AgentInfo): void {
    this.disconnect();
    this.log.reset();
    this.rows.clear();
    this.stream.replaceChildren();
    this.blocks = [];
    this.loaded = false;
    this.follow = true;
    this.unread = 0;
    this.deliveries = [];
    this.renderNewMsg();
    if (!access().terminal || !this.ctx.store.snapshot?.meta.terminal) {
      this.conn = 'failed';
      this.loaded = true;
      return;
    }
    this.connect(agent.id);
    this.startDeliveries();
  }

  private connect(id: string): void {
    this.conn = 'connecting';
    let es: EventSource;
    try {
      es = new EventSource(terminalUrl(id));
    } catch {
      this.conn = 'failed';
      return;
    }
    this.source = es;
    es.addEventListener('open', () => {
      if (this.source !== es) return;
      this.conn = 'open';
      this.markDirty();
    });
    es.addEventListener('init', (ev) => {
      if (this.source !== es) return;
      const data = parseInit((ev as MessageEvent).data);
      if (!data) return;
      this.log.reset();
      this.log.push(data.entries);
      this.log.trim(TERMINAL_DOM_LIMIT);
      this.loaded = true;
      this.conn = 'open';
      this.markDirty(true);
    });
    es.addEventListener('append', (ev) => {
      if (this.source !== es) return;
      const entries: TerminalEntry[] = parseAppend((ev as MessageEvent).data);
      if (!entries.length) return;
      this.log.push(entries);
      this.log.trim(TERMINAL_DOM_LIMIT);
      this.markDirty();
    });
    es.addEventListener('error', () => {
      if (this.source !== es) return;
      if (es.readyState === ES_CLOSED) {
        es.close();
        this.source = null;
        this.conn = 'failed';
      } else this.conn = 'reconnecting';
      this.markDirty();
    });
  }

  private disconnect(): void {
    this.source?.close();
    this.source = null;
  }

  private markDirty(initial = false): void {
    this.dirty = true;
    if (initial) this.follow = true;
    if (!this.raf) {
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.ctx.invalidate();
      });
    }
  }

  private startDeliveries(): void {
    this.stopDeliveries();
    const load = async () => {
      const agent = this.selected ? this.ctx.agent(this.selected) : undefined;
      if (!agent || document.hidden) return;
      try {
        const res = await fetch(DELIVERIES_URL, { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok) return;
        const list = parseDeliveries(await res.json().catch(() => ({}))).filter((d) => d.sessionId === agent.sessionId);
        if (this.selected !== agent.id) return;
        this.deliveries = list;
        this.markDirty();
      } catch {
        // sem entregas: a conversa continua só com o texto
      }
    };
    void load();
    this.deliveryTimer = setInterval(() => void load(), DELIVERY_POLL_MS);
  }

  private stopDeliveries(): void {
    if (this.deliveryTimer) clearInterval(this.deliveryTimer);
    this.deliveryTimer = null;
  }

  // ---------------------------------------------------------------- bolhas

  private flush(agent: AgentInfo, now: number): void {
    if (this.dirty) {
      this.dirty = false;
      const before = this.blocks.length;
      this.blocks = buildChatBlocks(this.log.values());
      const byAnswer = matchDeliveries(this.blocks, this.deliveries);
      const subs = sessionsOf(this.ctx.store.snapshot).filter((s) => s.parentId === agent.id);
      const subModelOf = (title: string) => {
        const s = subs.find((x) => x.title === title) ?? subs.find((x) => !!x.title && title.includes(x.title));
        return s ? { model: s.model, effort: s.effort } : undefined;
      };
      const next: HTMLElement[] = [];
      const seen = new Set<string>();
      for (const b of this.blocks) {
        const dl = byAnswer.get(b.key);
        const sm = b.type === 'subagent' ? subModelOf(b.title) : undefined;
        const sig = blockSig(b, dl, sm ? modelLabel(sm.model, sm.effort) : '');
        const cached = this.rows.get(b.key);
        let el = cached?.el;
        if (!cached || cached.sig !== sig) {
          el = this.buildBlock(b, dl, sm);
          el.dataset.key = b.key;
          this.rows.set(b.key, { el, sig });
        }
        seen.add(b.key);
        next.push(el!);
      }
      for (const k of [...this.rows.keys()]) if (!seen.has(k)) this.rows.delete(k);
      this.stream.replaceChildren(...next);
      const grew = this.blocks.length > before;
      if (this.follow) this.scrollToEnd();
      else if (grew) {
        this.unread += this.blocks.length - before;
        this.renderNewMsg();
      }
      if (this.pendingJump !== null && this.loaded) this.jumpToTurn(this.pendingJump);
    }
    // Situação: carregando, sem acesso, reconectando, vazio ou digitando.
    let status = '';
    if (!access().terminal || !this.ctx.store.snapshot?.meta.terminal) status = TERMINAL_UNAVAILABLE_HINT;
    else if (this.conn === 'failed') status = tr('Não foi possível abrir a conversa. Ela só fica disponível com acesso local ou liberado, com a sessão ainda aberta.');
    else if (!this.loaded) status = tr('Carregando a conversa…');
    else if (this.conn === 'reconnecting') status = tr('Reconectando…');
    else if (!this.blocks.length) status = tr('Nenhuma mensagem ainda. Escreva abaixo.');
    else if (agent.status === 'working') status = tr('{0} está trabalhando…', [agent.name]);
    setText(this.status, status);
    setHidden(this.status, !status);
    void now;
  }

  private buildBlock(b: ChatBlock, deliveries: readonly DeliveryInfo[] | undefined, sm?: { model?: string; effort?: string }): HTMLElement {
    switch (b.type) {
      case 'user':
        return this.userBubble(b);
      case 'assistant':
        return this.agentBubble(b, deliveries);
      case 'steps':
        return this.stepsBlock(b);
      case 'subagent':
        return h(
          'div',
          { class: `ui-chat__sub is-${b.state}` },
          h('span', { class: 'ui-chat__sub-title', text: `🧑‍💻 ${b.title}` }),
          createModelTag(sm?.model, sm?.effort),
          h('span', { class: 'ui-chat__sub-state', text: b.state === 'running' ? tr('⏳ em andamento') : b.state === 'error' ? tr('✕ erro') : tr('✓ concluído') }),
        );
      case 'system':
        return h('div', { class: `ui-chat__sys is-${b.level}`, text: oneLine(b.text, 300) });
    }
  }

  private time(at: number): HTMLElement {
    return h('time', { class: 'ui-chat__time', text: at ? formatClock(at, false) : '' });
  }

  private userBubble(b: Extract<ChatBlock, { type: 'user' }>): HTMLElement {
    const long = b.text.length > USER_PREVIEW_CHARS;
    const text = h('div', { class: 'ui-chat__txt', text: long ? `${b.text.slice(0, USER_PREVIEW_CHARS)}…` : b.text });
    const bubble = h('div', { class: 'ui-chat__bubble' }, text);
    if (long) {
      let more = false;
      const btn = h('button', { class: 'ui-chat__more', type: 'button', text: tr('mostrar tudo') });
      btn.addEventListener('click', () => {
        more = !more;
        setText(text, more ? b.text : `${b.text.slice(0, USER_PREVIEW_CHARS)}…`);
        setText(btn, more ? tr('recolher') : tr('mostrar tudo'));
      });
      bubble.append(btn);
    }
    return h('div', { class: 'ui-chat__msg is-me' }, bubble, this.time(b.at));
  }

  private agentBubble(b: Extract<ChatBlock, { type: 'assistant' }>, deliveries: readonly DeliveryInfo[] | undefined): HTMLElement {
    const md = h('div', { class: 'ui-md ui-chat__md' });
    md.append(renderMarkdown(b.text, { links: true, tables: true }));
    const copy = h('button', { class: 'ui-chat__copy', type: 'button', text: tr('📋 Copiar'), attrs: { 'aria-label': tr('Copiar a resposta') } });
    copy.addEventListener('click', () => {
      void copyText(b.text).then((ok) => {
        setText(copy, ok ? tr('✓ Copiado') : tr('Não foi possível copiar'));
        setTimeout(() => setText(copy, tr('📋 Copiar')), COPIED_MS);
      });
    });
    const bubble = h('div', { class: 'ui-chat__bubble' }, md);
    const att = deliveries?.length ? this.attachments(deliveries) : null;
    return h('div', { class: 'ui-chat__msg is-agent' }, bubble, att, h('div', { class: 'ui-chat__meta' }, this.time(b.at), copy));
  }

  /** Anexos das entregas do turno: miniatura (toque amplia) ou arquivo com nome e "Abrir". */
  private attachments(list: readonly DeliveryInfo[]): HTMLElement {
    const box = h('div', { class: 'ui-chat__atts' });
    for (const d of list) {
      for (const a of d.attachments) {
        const url = fileUrl(a);
        if (a.kind === 'image') {
          const img = h('img', { class: 'ui-chat__thumb', attrs: { src: url, alt: a.caption ?? a.name, loading: 'lazy', decoding: 'async' } });
          const btn = h('button', { class: 'ui-chat__att is-img', type: 'button', attrs: { 'aria-label': tr('Ver {0}', [a.name]) }, on: { click: () => this.zoom(url, a.caption ?? a.name) } }, img);
          box.append(btn);
        } else {
          box.append(
            h(
              'a',
              { class: 'ui-chat__att is-file', attrs: { href: url, target: '_blank', rel: 'noopener' } },
              h('span', { class: 'ui-chat__att-ico', text: a.kind === 'pdf' ? 'PDF' : a.kind === 'video' ? '▶' : '📄', attrs: { 'aria-hidden': 'true' } }),
              h('span', { class: 'ui-chat__att-name', text: a.caption ?? a.name }),
              h('span', { class: 'ui-chat__att-open', text: tr('Abrir') }),
            ),
          );
        }
      }
    }
    return box;
  }

  private zoom(url: string, alt: string): void {
    this.lightboxImg.src = url;
    setAttr(this.lightboxImg, 'alt', alt);
    if (!this.lightbox.open) this.lightbox.showModal();
  }

  private stepsBlock(b: Extract<ChatBlock, { type: 'steps' }>): HTMLElement {
    const label = stepsLabel(b.items);
    const tools = toolItems(b.items).length;
    const summary = h('summary', { class: 'ui-chat__steps-sum' }, h('span', { text: label }), b.running ? h('span', { class: 'ui-chat__spin', text: tr('em andamento…') }) : null);
    const det = h('details', { class: 'ui-chat__steps' }, summary);
    // O detalhe só é montado quando abre (conversas longas têm centenas de passos).
    let built = false;
    det.addEventListener('toggle', () => {
      if (!det.open || built) return;
      built = true;
      det.append(h('ul', { class: 'ui-chat__stlist' }, ...b.items.map((i) => h('li', { class: `ui-chat__st${i.error ? ' is-error' : ''}` }, ...this.stepBody(i)))));
    });
    if (!tools && !b.items.length) det.hidden = true;
    return det;
  }

  private stepBody(i: StepItem): Array<HTMLElement | null> {
    if (i.tool === 'note') return [h('div', { class: 'ui-chat__st-note', text: i.input ?? i.title })];
    const res = i.result ? previewText(i.result, STEP_RESULT_LINES) : null;
    return [
      h('div', { class: 'ui-chat__st-title', text: `${i.done ? (i.error ? '✕' : '✓') : '⏳'} ${i.title}` }),
      res ? h('pre', { class: 'ui-chat__st-res', text: res.collapsed ? `${res.head}\n…` : res.text }) : null,
    ];
  }

  // ---------------------------------------------------------------- rolagem

  private distanceToEnd(): number {
    return this.scroll.scrollHeight - this.scroll.scrollTop - this.scroll.clientHeight;
  }

  private onScroll(): void {
    this.follow = this.distanceToEnd() <= STICK_PX;
    if (this.follow && this.unread) {
      this.unread = 0;
      this.renderNewMsg();
    } else this.renderNewMsg();
  }

  private scrollToEnd(): void {
    this.scroll.scrollTop = this.scroll.scrollHeight;
    requestAnimationFrame(() => {
      if (this.follow) this.scroll.scrollTop = this.scroll.scrollHeight;
    });
  }

  private jumpToEnd(): void {
    this.follow = true;
    this.unread = 0;
    this.scrollToEnd();
    this.renderNewMsg();
  }

  /** "↓ Tin mới" aparece quando você leu mais acima e chegou mensagem. */
  private renderNewMsg(): void {
    const show = !this.follow && this.distanceToEnd() > STICK_PX * 2;
    setHidden(this.newMsgBtn, !show);
    setText(this.newMsgBtn, this.unread ? tr('↓ Mensagem nova ({0})', [this.unread]) : tr('↓ Mensagem nova'));
  }

  /** Rola até o turno do pedido feito perto de `at` (vindo das Entregas). */
  private jumpToTurn(at: number): void {
    this.pendingJump = null;
    const users = this.blocks.filter((b) => b.type === 'user');
    const target = users.find((u) => Math.abs(u.at - at) <= 5_000) ?? [...users].reverse().find((u) => u.at <= at);
    const el = target ? this.rows.get(target.key)?.el : undefined;
    if (!el) return;
    this.follow = false;
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'start' });
      el.classList.add('is-flash');
      setTimeout(() => el.classList.remove('is-flash'), 1_800);
      this.renderNewMsg();
    });
  }
}

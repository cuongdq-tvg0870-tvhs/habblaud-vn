// Barra superior: marca, conexão, contadores, uso por conta e botões de controle.
import { access } from '../net/access';
import { SpawnPanel } from './spawn';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle, setVariant } from './dom';
import { chatList, needCount, needTarget } from './chat-model';
import { formatDuration, formatInt } from './format';
import { FALLBACK_MARK, ICONS } from './icons';
import { computeCounters, shellLine, shellWaitIn, shellWaitingAgents, waitingAgents, type Counters } from './model';
import { TIMELAPSE_ICONS } from './timelapse';
import { focusPermission, nextPermissionAgent, permissionAgents } from './permission';
import { UsageCards } from './usage';
import { VersionChip } from './version';
import { MusicBar } from './music-ui';
import { wordmark } from './widgets';
import { tr } from '../../../shared/i18n';
import { sessionsOf } from '../../../shared/agents-view';

/** Três pontos horizontais (botão "Mais"). */
const MORE_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

interface CounterRefs {
  el: HTMLElement;
  value: HTMLElement;
  label: HTMLElement;
}

/** Contadores fixos (o de shells é à parte: só aparece quando há shells rodando). */
const COUNTERS: { key: Exclude<keyof Counters, 'shells'>; singular: string; plural: string; hint: string }[] = [
  { key: 'rooms', singular: tr('sala'), plural: tr('salas'), hint: tr('Salas abertas (uma por projeto)') },
  { key: 'agents', singular: tr('agente'), plural: tr('agentes'), hint: tr('Agentes no escritório (principais e subagentes)') },
  { key: 'working', singular: tr('trabalhando'), plural: tr('trabalhando'), hint: tr('Agentes processando um pedido agora') },
  { key: 'subagents', singular: tr('subagente'), plural: tr('subagentes'), hint: tr('Subagentes em atividade') },
  { key: 'waiting', singular: tr('precisa de você'), plural: tr('precisam de você'), hint: tr('Agentes esperando sua resposta no terminal') },
];
const WAITING_HINT = COUNTERS.find((c) => c.key === 'waiting')!.hint;
/** Modo per-agent: "agentes" conta personagens; trabalhando/precisam de você/subagentes contam tarefas (sessões reais). */
const PER_AGENT_HINTS: Partial<Record<keyof Counters, string>> = {
  agents: tr('Personagens no escritório (um por tipo de agente)'),
  working: tr('Tarefas em andamento agora (contadas por tarefa, não por personagem)'),
  subagents: tr('Tarefas de subagentes em atividade (contadas por tarefa)'),
  waiting: tr('Tarefas esperando sua resposta (contadas por tarefa)'),
};

export class TopBar implements UiComponent {
  readonly el: HTMLElement;
  private pill: HTMLElement;
  private pillText: HTMLElement;
  private demoBadge: HTMLElement;
  /** Linha de baixo da marca (conexão, versão, selos): o chip do Habblaud World entra aqui (ui/index.ts). */
  private status: HTMLElement;
  /** Nome do escritório (meta.office.name), ao lado da marca. */
  private officeName = h('span', { class: 'ui-office-name', hidden: true });
  private counters = new Map<keyof Counters, CounterRefs>();
  private shellsBtn: HTMLButtonElement;
  /** Próximo agente do botão de shells (cliques seguidos passam por todos, do que espera há mais tempo). */
  private shellCursor = 0;
  private usage: UsageCards;
  private version: VersionChip;
  private hadOpen = false;
  private sidebarBtn: HTMLButtonElement;
  private feedBtn: HTMLButtonElement;
  private timelapseBtn: HTMLButtonElement;
  readonly settingsBtn: HTMLButtonElement;
  /** Abre a janela do Habblaud World (ao lado de Configurações); a janela decide quando ele aparece. */
  readonly worldBtn: HTMLButtonElement;
  private readonly spawnBtn: HTMLButtonElement;
  private readonly spawnPanel: SpawnPanel;
  /** "💬 Chat": a tela de conversas com os agentes (inclui "Giao việc" / Tarefa nova); o selo conta quem espera você. */
  private readonly chatBtn: HTMLButtonElement;
  private lastWaiting = 0;
  private readonly chatBadge: HTMLElement;
  /** Grupo dos botões de painéis (feed, Habblaud World, configurações, ajuda); o histórico entra aqui (ui/index.ts). */
  readonly panelGroup: HTMLElement;
  private readonly moreBtn: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly spawnGroup: HTMLElement;
  private counterWrap!: HTMLElement;
  private idle = true;

  constructor(private ctx: UiContext) {
    // Marca: usa o logo do projeto se existir; senão, o prédio em pixels.
    const mark = h('span', { class: 'ui-brand__mark' });
    const logo = h('img', { attrs: { src: '/assets/brand/logo-mark.png', srcset: '/assets/brand/logo-mark@4x.png 4x', alt: '', width: 32, height: 32, draggable: 'false' } });
    logo.addEventListener('error', () => {
      mark.innerHTML = FALLBACK_MARK;
    });
    mark.append(logo);

    this.pillText = h('span', { class: 'ui-pill__text' });
    this.pill = h('span', { class: 'ui-pill', role: 'status', attrs: { 'aria-live': 'polite' } }, h('span', { class: 'ui-pill__dot' }), this.pillText);
    this.demoBadge = h('span', { class: 'ui-demo-badge', text: tr('Demonstração'), title: tr('Agentes de demonstração ligados (desligue em Configurações)'), hidden: true });

    const counterWrap = h('div', { class: 'ui-counters is-idle', role: 'group', attrs: { 'aria-label': tr('Resumo do escritório') } });
    for (const c of COUNTERS) {
      const value = h('span', { class: 'ui-counter__value', text: '0' });
      const label = h('span', { class: 'ui-counter__label', text: c.plural });
      let el: HTMLElement;
      if (c.key === 'waiting') {
        // Em telas pequenas o rótulo some e fica a mão levantada.
        const icon = h('span', { class: 'ui-counter__icon', attrs: { 'aria-hidden': 'true' } });
        icon.innerHTML = ICONS.hand;
        el = h('button', { class: 'ui-counter ui-counter--waiting', type: 'button', title: tr('{0}. Clique para ir até o primeiro.', [c.hint]), on: { click: () => this.focusFirstWaiting() } }, icon, value, label);
      } else {
        el = h('div', { class: `ui-counter ui-counter--${c.key}`, title: c.hint }, value, label);
      }
      this.counters.set(c.key, { el, value, label });
      counterWrap.append(el);
    }

    // "⏳ N shells": entre os subagentes e o "precisa de você"; some quando não há shells rodando.
    {
      const icon = h('span', { class: 'ui-counter__icon ui-hourglass', attrs: { 'aria-hidden': 'true' } });
      icon.innerHTML = ICONS.hourglass;
      const value = h('span', { class: 'ui-counter__value', text: '0' });
      const label = h('span', { class: 'ui-counter__label', text: 'shells' });
      this.shellsBtn = h(
        'button',
        { class: 'ui-counter ui-counter--shells', type: 'button', hidden: true, on: { click: () => this.focusNextShell() } },
        icon,
        h('span', { class: 'ui-counter__stack' }, value, label),
      );
      this.counters.set('shells', { el: this.shellsBtn, value, label });
      counterWrap.insertBefore(this.shellsBtn, this.counters.get('waiting')!.el);
    }

    this.usage = new UsageCards(ctx);

    this.sidebarBtn = iconButton(ICONS.sidebar, tr('Painel lateral ( [ )'), () => ctx.togglePanel('sidebar'), 'ui-btn-sidebar');
    this.feedBtn = iconButton(ICONS.feed, tr('Feed de atividade ( ] )'), () => ctx.togglePanel('feed'), 'ui-btn-feed');
    this.timelapseBtn = iconButton(TIMELAPSE_ICONS.timelapse, tr('Timelapse: reproduzir o dia (L)'), () => ctx.toggleTimelapse(), 'ui-btn-timelapse');
    // Habblaud World: escondido até a janela dele (ui/world/world-dialog.ts) dizer que há servidor do mundo configurado.
    this.worldBtn = iconButton(ICONS.city, tr('Habblaud World'), () => ctx.toggleWorld(), 'ui-btn-world');
    this.worldBtn.setAttribute('aria-haspopup', 'dialog');
    this.worldBtn.hidden = true;
    this.settingsBtn = iconButton(ICONS.settings, tr('Configurações'), () => ctx.toggleSettings());
    this.settingsBtn.setAttribute('aria-haspopup', 'dialog');
    this.spawnPanel = new SpawnPanel(ctx);
    ctx.root.append(this.spawnPanel.el);
    this.spawnBtn = iconButton(ICONS.newAgent, tr('Novo agente: começa uma sessão do Claude Code no computador'), () => this.spawnPanel.toggle(this.spawnBtn), 'ui-btn-spawn');
    this.spawnBtn.setAttribute('aria-haspopup', 'dialog');
    this.spawnBtn.hidden = true;
    this.chatBadge = h('span', { class: 'ui-btn-chat__badge', hidden: true, attrs: { 'aria-hidden': 'true' } });
    this.chatBtn = h('button', {
      class: 'ui-btn ui-btn-chat',
      type: 'button',
      title: tr('Chat: conversar com os agentes, responder perguntas e passar tarefas (C)'),
      attrs: { 'aria-label': tr('Chat') },
      hidden: true,
      on: { click: () => ctx.openChat?.() },
    });
    this.chatBtn.append(h('span', { class: 'ui-btn-chat__icon', attrs: { 'aria-hidden': 'true' }, text: '💬' }), h('span', { class: 'ui-btn-chat__label', text: tr('Chat') }), this.chatBadge);
    this.version = new VersionChip(ctx, this.settingsBtn);
    // Versão, selo de demonstração e chip do Habblaud World (ui/index.ts): depois do nome do escritório. A conexão
    // fica na própria marca (ver this.pill).
    this.status = h('div', { class: 'ui-topbar__status' }, this.version.el, this.demoBadge);
    const camLabel = tr('Câmera');
    const viewGroup = h(
      'div',
      { class: 'ui-btn-group ui-btn-group--cam', role: 'group', attrs: { 'aria-label': camLabel } },
      iconButton(ICONS.overview, tr('Visão geral (O)'), () => ctx.camera('overview'), 'ui-cam-overview'),
      iconButton(ICONS.zoomOut, tr('Afastar (−)'), () => ctx.camera('zoomOut'), 'ui-cam-zoom'),
      iconButton(ICONS.zoomIn, tr('Aproximar (+)'), () => ctx.camera('zoomIn'), 'ui-cam-zoom'),
    );
    // Painéis de uso frequente (Meu dia, Entregas, Feed, Histórico: ui/index.ts põe os seus botões aqui).
    const panelGroup = h('div', { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr('Painéis') } }, this.feedBtn);
    this.panelGroup = panelGroup;

    // "⋯ Mais": o que se usa pouco (zoom/visão geral quando a barra aperta, Timelapse, Mundo, Habblaud World, Música, Ajuda).
    this.moreBtn = iconButton(MORE_ICON, tr('Mais'), () => this.toggleMenu(), 'ui-btn-more');
    this.moreBtn.setAttribute('aria-haspopup', 'menu');
    this.moreBtn.setAttribute('aria-expanded', 'false');
    this.menu = h('div', { class: 'ui-menu', role: 'menu', tabIndex: -1, attrs: { 'aria-label': tr('Mais'), popover: 'auto' } });
    this.menu.addEventListener('toggle', () => this.moreBtn.setAttribute('aria-expanded', String(this.menuOpen())));
    this.menu.addEventListener('keydown', (ev) => this.menuKey(ev));
    this.menu.addEventListener('click', (ev) => {
      // Qualquer ação fecha o menu, menos ligar/pausar a música (o estado aparece ali mesmo).
      const b = (ev.target as HTMLElement).closest('button');
      if (b && !b.classList.contains('ui-music-btn')) this.closeMenu();
    });
    const camRow = (icon: string, label: string, run: () => void, cls: string) => this.menuItem(iconButton(icon, label, run), cls);
    this.menu.append(
      camRow(ICONS.overview, tr('Visão geral (O)'), () => ctx.camera('overview'), 'ui-menu__cam-ov'),
      camRow(ICONS.zoomIn, tr('Aproximar (+)'), () => ctx.camera('zoomIn'), 'ui-menu__cam'),
      camRow(ICONS.zoomOut, tr('Afastar (−)'), () => ctx.camera('zoomOut'), 'ui-menu__cam'),
      this.menuItem(this.timelapseBtn),
      this.menuItem(this.worldBtn),
      h('div', { class: 'ui-menu__music', role: 'group', attrs: { 'aria-label': tr('Música de fundo') } }, h('span', { class: 'ui-menu__text', text: tr('Música de fundo') }), new MusicBar(ctx).el),
      this.menuItem(iconButton(ICONS.help, tr('Ajuda (?)'), () => ctx.openHelp())),
    );
    ctx.root.append(this.menu);

    this.el = h(
      'header',
      { class: 'ui-topbar', role: 'banner' },
      h(
        'div',
        { class: 'ui-topbar__left' },
        this.sidebarBtn,
        h('div', { class: 'ui-brand' }, mark, this.pill, wordmark()),
        this.officeName,
        this.status,
        counterWrap,
      ),
      this.usage.el,
      h(
        'div',
        { class: 'ui-topbar__right' },
        this.chatBtn,
        viewGroup,
        panelGroup,
        (this.spawnGroup = h('div', { class: 'ui-btn-group ui-btn-group--accent', role: 'group', hidden: true, attrs: { 'aria-label': tr('Novo agente') } }, this.spawnBtn)),
        h('div', { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr('Mais') } }, this.moreBtn),
        h('div', { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr('Configurações') } }, this.settingsBtn),
      ),
    );
    this.counterWrap = counterWrap;
  }

  /** Abre o formulário Novo agente com o pedido escrito (bloco Passar tarefa). */
  openSpawnWith(prompt: string): void {
    this.spawnPanel.openWith(this.spawnBtn, prompt);
  }

  /** Acrescenta um selo à linha de status da marca, depois da versão (ex.: o chip do Habblaud World). */
  addStatus(el: HTMLElement): void {
    this.status.append(el);
  }

  /** Botão Mundo (troca de cena), ao lado do Timelapse. */
  addSceneButton(btn: HTMLElement): void {
    this.menu.insertBefore(this.menuItem(btn), this.timelapseBtn);
  }

  /** Item do menu "Mais": o botão ganha o rótulo escrito ao lado do ícone (o aria-label dele continua o mesmo). */
  private menuItem<T extends HTMLElement>(btn: T, cls = ''): T {
    btn.setAttribute('role', 'menuitem');
    if (cls) btn.classList.add(...cls.split(' '));
    if (!btn.querySelector('.ui-menu__text, .ui-scene-btn__label')) {
      const full = btn.getAttribute('aria-label') || btn.title || '';
      btn.append(h('span', { class: 'ui-menu__text', text: full.replace(/\s*[(:].*$/, '').trim() || full, attrs: { 'aria-hidden': 'true' } }));
    }
    return btn;
  }

  private menuOpen(): boolean {
    return typeof this.menu.matches === 'function' && this.menu.matches(':popover-open');
  }

  private closeMenu(): void {
    if (this.menuOpen()) this.menu.hidePopover();
  }

  private menuButtons(): HTMLButtonElement[] {
    return [...this.menu.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.offsetParent !== null && !b.disabled);
  }

  private toggleMenu(): void {
    if (typeof this.menu.showPopover !== 'function') return;
    if (this.menuOpen()) return this.menu.hidePopover();
    const r = this.moreBtn.getBoundingClientRect();
    this.menu.style.top = `${Math.round(r.bottom + 8)}px`;
    this.menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    this.menu.showPopover();
    this.menuButtons()[0]?.focus();
  }

  /** Navegação por teclado do menu: setas, Home e End (Esc fecha pelo popover). */
  private menuKey(ev: KeyboardEvent): void {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(ev.key)) return;
    const items = this.menuButtons();
    if (!items.length) return;
    ev.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1 : ev.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next].focus();
  }

  /** Acrescenta um botão de janela própria (ex.: Meu dia) ao começo do grupo de painéis. */
  addPanelButton(btn: HTMLElement): void {
    this.panelGroup.prepend(btn);
  }

  render(): void {
    const { store } = this.ctx;
    const snap = store.snapshot;

    // Nome do escritório (office.json).
    const officeName = snap?.meta.office?.name ?? '';
    setText(this.officeName, officeName);
    if (officeName) document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', officeName.slice(0, 40));
    setHidden(this.officeName, !officeName);

    // Conexão.
    const conn = store.connection;
    if (conn === 'open') this.hadOpen = true;
    const label =
      conn === 'open' ? tr('Conectado') : conn === 'mock' ? tr('Simulação') : conn === 'closed' ? tr('Desconectado') : this.hadOpen ? tr('Reconectando…') : tr('Conectando…');
    setText(this.pillText, label);
    setAttr(this.pill, 'aria-label', label);
    setVariant(this.pill, 'is-', conn);
    setTitle(
      this.pill,
      conn === 'mock'
        ? tr('Dados simulados no navegador (?mock=1)')
        : conn === 'open'
          ? tr('Recebendo eventos do servidor em tempo real')
          : tr('Sem conexão com o servidor do Habblaud'),
    );
    setHidden(this.demoBadge, !(conn === 'open' && snap?.meta.demo));

    // Contadores.
    const now = this.ctx.now();
    const c = computeCounters(snap, now);
    for (const def of COUNTERS) {
      const refs = this.counters.get(def.key)!;
      const n = c[def.key];
      setText(refs.value, formatInt(n));
      setText(refs.label, n === 1 ? def.singular : def.plural);
      setAttr(refs.el, 'aria-label', `${formatInt(n)} ${n === 1 ? def.singular : def.plural}`);
      if (def.key !== 'waiting') setTitle(refs.el, (snap?.sessions && PER_AGENT_HINTS[def.key]) || def.hint);
    }
    const waitingHint = (snap?.sessions && PER_AGENT_HINTS.waiting) || WAITING_HINT;
    const waiting = this.counters.get('waiting')!.el as HTMLButtonElement;
    waiting.classList.toggle('is-active', c.waiting > 0);
    // Pisca uma vez quando o número sobe (alguém novo pediu você).
    if (c.waiting > this.lastWaiting) {
      waiting.classList.remove('is-bump');
      void waiting.offsetWidth;
      waiting.classList.add('is-bump');
    }
    this.lastWaiting = c.waiting;
    waiting.disabled = c.waiting === 0;
    // Pedidos que dá para responder por aqui (hook de permissão: permissões e perguntas): a dica diz quantos.
    const answerable = permissionAgents(sessionsOf(snap)).length;
    waiting.classList.toggle('has-answer', answerable > 0);
    setTitle(
      waiting,
      answerable
        ? tr('{0}. {1} para responder por aqui: clique para ir até {2} (P).', [waitingHint, answerable === 1 ? tr('1 pedido (permissão ou pergunta) dá') : tr('{0} pedidos (permissões ou perguntas) dão', [answerable]), answerable === 1 ? tr('ele') : tr('cada um')])
        : tr('{0}. Clique para ir até o primeiro.', [waitingHint]),
    );
    this.renderShells(c.shells, now);
    // Sem nada que chame a atenção (ninguém espera você, sem shells), o grupo some da barra.
    const idle = c.waiting === 0 && c.shells === 0;
    this.counterWrap.classList.toggle('is-idle', idle);
    if (idle !== this.idle) {
      this.idle = idle;
      this.usage.refit();
    }

    this.usage.render();
    this.version.render();
    // Chat: precisa do terminal, de mensagens ou de nova sessão liberados (login/HABBLAUD_REMOTE_ALLOW) e do escritório ao vivo.
    const chats = chatList(sessionsOf(snap));
    const chatHidden = store.mock || store.replaying || !(access().terminal || access().messages || access().spawn) || (!chats.length && !access().spawn);
    const chatChanged = this.chatBtn.hidden !== chatHidden;
    setHidden(this.chatBtn, chatHidden);
    const need = needCount(chats);
    setText(this.chatBadge, need > 9 ? '9+' : String(need));
    setHidden(this.chatBadge, need === 0);
    this.chatBtn.classList.toggle('has-need', need > 0);
    setAttr(this.chatBtn, 'aria-label', need ? tr('Chat: {0} esperam você', [need]) : tr('Chat'));
    // O botão muda a largura da barra: refaz a conta dos cartões de uso (linha única compacta ou segunda linha).
    if (chatChanged) this.usage.refit();
    const spawnHidden = !access().spawn || store.mock || store.replaying;
    setHidden(this.spawnBtn, spawnHidden);
    if (this.spawnGroup.hidden !== spawnHidden) {
      setHidden(this.spawnGroup, spawnHidden);
      this.usage.refit();
    }

    this.sidebarBtn.setAttribute('aria-pressed', String(this.ctx.isPanelOpen('sidebar')));
    this.feedBtn.setAttribute('aria-pressed', String(this.ctx.isPanelOpen('feed')));
    this.timelapseBtn.setAttribute('aria-pressed', String(this.ctx.isTimelapseOpen()));
    setHidden(this.timelapseBtn, store.mock);
  }

  private renderShells(n: number, now: number): void {
    const refs = this.counters.get('shells')!;
    setHidden(this.shellsBtn, n === 0);
    if (n === 0) {
      this.shellCursor = 0;
      return;
    }
    const all = sessionsOf(this.ctx.store.snapshot);
    const agents = shellWaitingAgents(all, now);
    setText(refs.value, formatInt(n));
    setText(refs.label, n === 1 ? 'shell' : 'shells');
    const who = agents.length === 1 ? agents[0].name : tr('{0} agentes', [formatInt(agents.length)]);
    setAttr(refs.el, 'aria-label', tr('{0} {1}; {2} esperando. Ir até o próximo.', [formatInt(n), n === 1 ? tr('shell rodando') : tr('shells rodando'), who]));
    // Dica: quem espera o quê, do que espera há mais tempo.
    const lines = agents.slice(0, 6).map((a) => {
      const w = shellWaitIn(a, all, now)!;
      return `${a.name}: ${shellLine(w, now).label} (${formatDuration(now - w.since)})`;
    });
    if (agents.length > 6) lines.push(tr('… e mais {0}', [agents.length - 6]));
    setTitle(refs.el, tr('Shells rodando: {0} terminar.\n{1}\nClique para ir até {2}.', [agents.length === 1 ? tr('o agente espera') : tr('os agentes esperam'), lines.join('\n'), agents.length > 1 ? tr('cada um') : tr('ele')]));
  }

  private focusNextShell(): void {
    const agents = shellWaitingAgents(sessionsOf(this.ctx.store.snapshot), this.ctx.now());
    if (!agents.length) return;
    // Se o atual já está selecionado, passa para o próximo da fila.
    const sel = this.ctx.selection();
    let i = this.shellCursor % agents.length;
    if (sel?.type === 'agent' && agents[i].id === sel.id) i = (i + 1) % agents.length;
    this.shellCursor = i + 1;
    this.ctx.select({ type: 'agent', id: agents[i].id }, { focus: true });
  }

  private focusFirstWaiting(): void {
    // Chat disponível: abre direto nele (uma conversa só = a própria conversa; várias = lista filtrada "Precisa de você").
    if (!this.chatBtn.hidden) {
      const target = needTarget(chatList(sessionsOf(this.ctx.store.snapshot)));
      if (target) return this.ctx.openChat?.(target.id, { needOnly: target.needOnly });
    }
    // Quem tem pedido para responder pelo escritório vem antes (cliques seguidos passam por todos).
    const agents = sessionsOf(this.ctx.store.snapshot);
    const sel = this.ctx.selection();
    const next = nextPermissionAgent(agents, sel?.type === 'agent' ? sel.id : undefined);
    if (next) return focusPermission(this.ctx, next.id);
    const first = waitingAgents(agents)[0];
    if (first) this.ctx.select({ type: 'agent', id: first.id }, { focus: true });
  }
}

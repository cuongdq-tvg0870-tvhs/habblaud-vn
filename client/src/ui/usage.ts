// Cartões de USO POR CONTA na barra superior: sessão de 5 horas e semanal, com reinício e origem dos números.
// Regras de apresentação:
// - número velho nunca passa por atual: janela que já renovou depois da leitura mostra "—" e "renovada";
//   números antigos ficam acinzentados com a idade ("há 6 d") no cabeçalho ou, na versão compacta, um selo no chip;
// - o reinício vem com verbo implícito no ícone ↻ (curto: "↻1h29") e o texto completo fica na dica;
// - conta sem números diz "sem dados" e oferece "Ativar" (mod do Habblaud, recomendado).
// Conta do Codex: os números vêm dos arquivos de sessão dele, que só se renovam enquanto alguma sessão roda; por isso
// a idade ("há 12 min") fica sempre à mostra. Sem cota nem créditos ("sem cota") nunca vira 0%. Não há o que
// instalar para o uso: "Saber" abre a ajuda na seção do Codex. Sem Opus/Sonnet nem e-mail (só o plano).
// Tamanhos: cartão cheio (2 linhas, largura fixa) em janelas largas; compacto (chip + número principal) abaixo de
// 1280 px ou quando não cabe (`topbar-compact` na raiz). Ver fit().
import type { AccountInfo } from '../../../shared/types';
import type { UiContext } from './context';
import { h, KeyedList, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';
import { FIVE_HOURS_MS, formatTokens, relativeTime, usageWindowView, WEEK_MS, type UsageWindowView } from './format';
import { codexTokenSplit, codexUsageRows, parseExternalUsage } from './external-usage';
import type { ExternalUsage } from '../../../shared/external-usage';
import { isCodex } from './provider';
import { usageRowFits } from './usage-row';
import { createUsageCardShell, syncRows, updateMeter, type CardShell } from './usage-parts';
import { updateAccountChip, updateProviderTag } from './widgets';
import { tr } from '../../../shared/i18n';

/** Intervalo entre leituras dos tokens de hoje do Codex (GET /api/stats). */
const TOKENS_POLL_MS = 60_000;
/** A partir desta largura da janela o cartão é cheio (abaixo, compacto). */
export const WIDE_MIN_PX = 1280;

export const SOURCE_LABEL: Record<NonNullable<AccountInfo['usage']>['source'], string> = {
  cache: tr('cache do /usage do Claude Code'),
  statusline: tr('ao vivo (statusline do Claude Code)'),
  codex: tr('arquivos do Codex'),
};

/** Origem para mostrar: o arquivo ao vivo pode ter sido gravado pelo mod do Habblaud ou pelo tap. */
export function sourceLabel(u: NonNullable<AccountInfo['usage']>): string {
  if (u.source === 'statusline' && u.via === 'mod') return tr('ao vivo (mod do Habblaud)');
  return SOURCE_LABEL[u.source] ?? u.source;
}

/**
 * Como ligar o uso de uma conta, em ordem de preferência (dica do cartão e ajuda).
 * Trechos entre crases viram código (sem quebra de linha no meio do comando).
 */
export const USAGE_SETUP_STEPS: readonly [string, string][] = [
  [
    'npm run mod:install',
    tr('Recomendado: instala o mod do Habblaud no Claude Code (2.1.287 ou mais novo), que passa o uso de 5 h e da semana ao vivo. Rode na pasta do Habblaud, no computador onde o Claude Code roda; nas sessões já abertas, `/reload-plugins`.'),
  ],
  [
    'npm run usage:install',
    tr('No Claude Code anterior ao 2.1.287: liga um tap na linha de status, que passa os mesmos números ao vivo.'),
  ],
  ['/usage', tr('Sem instalar nada: rode `/usage` no Claude Code desta conta para atualizar o cache (os números envelhecem até a próxima vez).')],
];

/** Texto com trechos `assim` como código. */
export function richText(text: string): Node[] {
  return text.split('`').map((part, i) => (i % 2 ? h('code', { class: 'ui-usage-setup__inline', text: part }) : document.createTextNode(part)));
}

/** Passo a passo para ligar o uso (dica do cartão e ajuda). */
export function createUsageSetup(): HTMLElement {
  return h(
    'ol',
    { class: 'ui-usage-setup' },
    ...USAGE_SETUP_STEPS.map(([cmd, text]) => h('li', {}, h('code', { class: 'ui-usage-setup__cmd', text: cmd }), h('span', {}, ...richText(text)))),
  );
}

/** ok/stale: números recentes/antigos; empty: sem números; noquota: Codex sem cota nem créditos (nunca 0%). */
export type CardState = 'ok' | 'stale' | 'empty' | 'noquota';

function hasWindows(a: Pick<AccountInfo, 'usage'>): boolean {
  return !!a.usage && !!(a.usage.fiveHour || a.usage.sevenDay);
}

/** Estado efetivo do cartão. */
export function cardState(a: Pick<AccountInfo, 'usage' | 'usageStatus'>): CardState {
  // "Sem cota" vem antes: a leitura não traz janelas, mas não é "sem dados".
  if (a.usage?.noQuota) return 'noquota';
  // Leitura sem nenhuma das janelas (ex.: cache do /usage sem números) vale como "sem dados".
  if (!hasWindows(a)) return 'empty';
  return a.usageStatus === 'ok' ? 'ok' : 'stale';
}

/** A idade dos números fica sempre à mostra? (Codex: só se renovam enquanto alguma sessão roda.) */
export function showsUsageAge(a: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>): boolean {
  if (!a.usage) return false;
  const state = cardState(a);
  return state === 'stale' || (isCodex(a) && state !== 'empty');
}

/** Linha embaixo do nome: e-mail; no Codex (sem e-mail), o plano; nas outras, a pasta. */
export function usageSubtitle(a: Pick<AccountInfo, 'email' | 'plan' | 'configDir' | 'provider'>): string {
  if (a.email) return a.email;
  if (isCodex(a)) return a.plan ? tr('plano {0}', [a.plan]) : 'Codex';
  return a.configDir;
}

/** Mensagem no lugar das barras (estados sem números): [longa, curta]. */
export function usageMessage(a: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>): [string, string] {
  const state = cardState(a);
  if (state === 'noquota') return [tr('sem cota'), tr('sem cota')];
  if (isCodex(a)) return [tr('sem dados ainda'), tr('sem dados')];
  return [tr('sem dados de uso'), tr('sem dados')];
}

/** Explicação do cartão de uma conta do Codex (dica); '' nas outras. */
export function codexUsageNote(a: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>, now: number): string {
  if (!isCodex(a)) return '';
  const u = a.usage;
  const state = cardState(a);
  if (state === 'empty') return tr('Não precisa instalar nada: os números chegam com a próxima sessão do Codex.');
  const age = u ? relativeTime(u.fetchedAt, now) : '';
  if (state === 'noquota')
    return tr('Na última leitura ({0}), a conta estava sem cota nem créditos para usar (ex.: os créditos do workspace acabaram). Não é 0%: o Codex não informou as janelas. Os números voltam com a próxima sessão.', [age]);
  return tr('O Codex só grava o uso enquanto alguma sessão roda: estes números são da última leitura ({0}).', [age]);
}

/** Número principal da versão compacta: "8% · 67%" (5 h · semana), tokens de hoje ou a mensagem curta. */
export function usageMini(a: Pick<AccountInfo, 'usage' | 'usageStatus' | 'provider'>, five: UsageWindowView | null, week: UsageWindowView | null, tokens: number | null): string {
  const state = cardState(a);
  if (state === 'noquota') return usageMessage(a)[1];
  if (state === 'empty') return tokens !== null ? formatTokens(tokens) : usageMessage(a)[1];
  const p = (v: UsageWindowView | null) => (v ? (v.pct === null ? '—' : `${v.pct}%`) : null);
  return [p(five), p(week)].filter((x): x is string => x !== null).join(' · ') || '—';
}

export class UsageCards {
  readonly el: HTMLElement;
  private list: KeyedList<AccountInfo>;
  private refs = new WeakMap<HTMLElement, CardShell>();

  constructor(private ctx: UiContext) {
    this.el = h('div', { class: 'ui-usage', role: 'group', attrs: { 'aria-label': tr('Uso por conta') } });
    this.list = new KeyedList<AccountInfo>(this.el, {
      key: (a) => a.id,
      create: () => this.createCard(),
      update: (el, a) => this.updateCard(el, a),
    });
    // A largura da janela mudou: refaz a conta de cabem-ou-não (ver fit()).
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.fit()).observe(ctx.root);
  }

  /**
   * Tokens de hoje da conta do Codex. Sem janelas de 5 h/semana (ex.: Codex por provedor próprio, que não informa o
   * plano), o cartão mostra isto em vez de "sem dados" e some o botão "Como funciona" para o cabeçalho ficar enxuto.
   */
  private codexTokens: { in: number; out: number } | null = null;
  private tokensAt = 0;
  private tokensBusy = false;

  private pollCodexTokens(accounts: readonly AccountInfo[]): void {
    const acc = accounts.find((a) => isCodex(a));
    if (!acc || this.tokensBusy || typeof fetch !== 'function') return;
    if (this.ctx.now() - this.tokensAt < TOKENS_POLL_MS) return;
    this.tokensBusy = true;
    this.tokensAt = this.ctx.now();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    fetch(`/api/stats?${new URLSearchParams({ tz })}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { stats?: { accounts?: { id: string; counts?: { tokensIn?: number; tokensOut?: number } }[] } } | null) => {
        const counts = body?.stats?.accounts?.find((x) => x.id === acc.id)?.counts;
        this.codexTokens = counts ? { in: counts.tokensIn ?? 0, out: counts.tokensOut ?? 0 } : null;
      })
      .catch(() => {
        this.codexTokens = null;
      })
      .finally(() => {
        this.tokensBusy = false;
        this.render();
      });
  }

  /** Uso de hoje do Codex fora do CLI (agentes por API + Chat): GET /api/external-usage. */
  private external: ExternalUsage | null = null;
  private externalAt = 0;
  private externalBusy = false;

  private pollExternal(accounts: readonly AccountInfo[]): void {
    if (this.externalBusy || typeof fetch !== 'function') return;
    if (!accounts.some((a) => isCodex(a))) return;
    if (this.ctx.now() - this.externalAt < TOKENS_POLL_MS) return;
    this.externalBusy = true;
    this.externalAt = this.ctx.now();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    fetch(`/api/external-usage?${new URLSearchParams({ tz })}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        this.external = parseExternalUsage(body);
      })
      .catch(() => {
        this.external = null;
      })
      .finally(() => {
        this.externalBusy = false;
        this.render();
      });
  }

  render(): void {
    const accounts = this.ctx.store.snapshot?.accounts ?? [];
    this.pollCodexTokens(accounts);
    this.pollExternal(accounts);
    this.list.sync(accounts);
    this.el.classList.toggle('is-empty', accounts.length === 0);
    setStyleVar(this.el, '--count', String(accounts.length));
    // Medir força o layout da página, e o render roda a cada quadro no replay: só quando as contas mudam (a largura da
    // janela fica com o ResizeObserver do construtor).
    const key = accounts.map((a) => a.id).join('|');
    if (key !== this.fitKey) {
      this.fitKey = key;
      this.fit();
    }
  }

  /** Contas da última medida em fit() (ver render). */
  private fitKey = '';

  /** Refaz a medida (um botão ou contador da barra apareceu ou sumiu). */
  refit(): void {
    this.fit();
  }

  /**
   * Escolhe o tamanho dos cartões para a fileira caber numa linha só, do mais confortável ao mais apertado:
   *  1. (janela ≥ 1280 px) cartão cheio e tudo na barra;
   *  2. `topbar-tight`: some o nome do escritório;
   *  3. `topbar-compact`: cartões compactos (chip + número principal; o resto na dica);
   *  4. `has-usage-row`: a fileira desce para uma segunda linha (muitas contas).
   * Só conta tamanhos naturais, que não dependem de a fila estar numa linha ou na outra, então não oscila.
   * No celular (≤ 600 px) a barra já tem duas linhas (bloco próprio do CSS) e os cartões são sempre compactos.
   */
  private fit(): void {
    const bar = this.el.parentElement;
    if (!bar) return;
    const root = this.ctx.root;
    if (window.matchMedia('(max-width: 600px)').matches) {
      root.classList.remove('has-usage-row', 'topbar-tight');
      root.classList.add('topbar-compact');
      return;
    }
    const measure = (): boolean => {
      const barStyle = getComputedStyle(bar);
      const px = (v: string) => Number.parseFloat(v) || 0;
      // Largura natural dos outros itens (scrollWidth): na linha única eles encolhem, na linha de baixo não, e a
      // decisão não pode depender de em qual dos dois estados a barra está.
      const others = [...bar.children]
        .filter((c) => c !== this.el && getComputedStyle(c).display !== 'none')
        .map((c) => Math.max((c as HTMLElement).offsetWidth, c.scrollWidth));
      return usageRowFits({
        barWidth: bar.clientWidth - px(barStyle.paddingLeft) - px(barStyle.paddingRight),
        others,
        gap: px(barStyle.columnGap),
        cardGap: px(getComputedStyle(this.el).columnGap),
        // Cartões têm largura natural (não encolhem): offsetWidth é o tamanho que eles pedem neste modo.
        cards: [...this.el.children].filter((c) => !(c as HTMLElement).hidden).map((c) => (c as HTMLElement).offsetWidth),
      });
    };
    root.classList.remove('has-usage-row', 'topbar-compact', 'topbar-tight');
    if (window.innerWidth >= WIDE_MIN_PX) {
      if (measure()) return;
      root.classList.add('topbar-tight');
      if (measure()) return;
      root.classList.remove('topbar-tight');
    }
    root.classList.add('topbar-compact');
    if (!measure()) root.classList.add('has-usage-row');
  }

  private createCard(): HTMLElement {
    const s = createUsageCardShell(
      [
        { label: '5h', short: '5h', title: tr('Sessão de 5 horas') },
        { label: tr('Semana'), short: tr('Sem.'), title: tr('Limite semanal') },
      ],
      createUsageSetup(),
      () => this.ctx.openHelp(s.how.dataset.help === 'codex' ? 'codex' : 'usage'),
    );
    this.refs.set(s.el, s);
    return s.el;
  }

  private updateCard(card: HTMLElement, a: AccountInfo): void {
    const r = this.refs.get(card)!;
    const now = this.ctx.now();
    const codex = isCodex(a);
    updateAccountChip(r.chip, a);
    setStyleVar(card, '--acc', a.color);
    setText(r.name, a.name);
    updateProviderTag(r.prov, codex ? 'codex' : 'claude', a.name);
    setAttr(card, 'aria-label', tr('{0}{1}: uso do plano', [a.name, codex ? ' (Codex)' : '']));

    const usage = a.usage;
    const state = cardState(a);
    setVariant(card, 'is-', state);
    const five = usage ? usageWindowView(usage.fiveHour, usage.fetchedAt, now, FIVE_HOURS_MS) : null;
    const week = usage ? usageWindowView(usage.sevenDay, usage.fetchedAt, now, WEEK_MS) : null;
    const showMeters = hasWindows(a);
    setHidden(r.meters, !showMeters);
    if (usage && showMeters) {
      updateMeter(r.a, five, tr('Sessão de 5 horas'));
      updateMeter(r.b, week, tr('Semana'));
    }
    r.meters.classList.toggle('is-dim', state !== 'ok');

    // Idade dos números antigos no cabeçalho (na versão compacta, um selo no chip faz esse papel). No Codex a idade fica
    // sempre à mostra (os números só se renovam enquanto alguma sessão roda), discreta enquanto são recentes.
    const stale = state === 'stale';
    const showAge = showsUsageAge(a);
    setHidden(r.state, !showAge);
    setHidden(r.flag, !stale);
    r.state.classList.toggle('is-fresh', showAge && a.usageStatus === 'ok');
    if (showAge && usage) {
      const age = relativeTime(usage.fetchedAt, now);
      setText(r.stateText, age);
      setTitle(
        r.state,
        codex
          ? tr('Atualizado {0}: o Codex só grava o uso enquanto alguma sessão roda.', [age])
          : tr('Números de {0}: podem não refletir o uso atual.', [age]),
      );
    }

    // Sem números: "sem dados" + "Ativar" (no Codex, "Saber": não há o que instalar). Sem cota: a mensagem, sem
    // botão. Com tokens de hoje, o texto inteiro ("214,3 k tokens hoje") cabe na linha (sem reticências).
    const [, msgShort] = usageMessage(a);
    const split = codex ? codexTokenSplit(this.codexTokens, this.external) : null;
    const tk = state === 'empty' ? split : null;
    setText(r.msgText, tk ? tr('{0} tokens hoje', [formatTokens(tk.total)]) : msgShort);
    setHidden(r.msg, state !== 'empty' && state !== 'noquota');
    setHidden(r.how, state === 'noquota' || (codex && state === 'empty'));
    r.msg.classList.toggle('is-noquota', state === 'noquota');
    setTitle(
      r.msg,
      state === 'noquota'
        ? codexUsageNote(a, now)
        : tk
          ? tr('CLI {0} · agentes (API) {1} · chat {2}. Sem janelas de 5 h/semana: este Codex não informa o uso do plano.', [formatTokens(tk.cli), formatTokens(tk.api), formatTokens(tk.chat)])
          : '',
    );
    setText(r.how, codex ? tr('Saber') : tr('Ativar'));
    r.how.dataset.help = codex ? 'codex' : 'usage';
    setTitle(r.how, codex ? tr('Como o uso do Codex chega ao Habblaud (abre a ajuda em “Codex”)') : tr('Como mostrar o uso desta conta (abre a ajuda em “Contas e uso”)'));
    setText(r.mini, usageMini(a, five, week, tk ? tk.total : null));
    this.updateTip(r, a, state, five, week, now);
  }

  private updateTip(r: CardShell, a: AccountInfo, state: CardState, five: UsageWindowView | null, week: UsageWindowView | null, now: number): void {
    const codex = isCodex(a);
    setText(r.tipTitle, `${a.name}${codex && !/codex/i.test(a.name) ? ' · Codex' : ''}${a.plan ? tr(' · plano {0}', [a.plan]) : ''}`);
    const rows: [string, string][] = [];
    if (codex) rows.push([tr('Ferramenta'), 'Codex']);
    if (a.email) rows.push(['E-mail', a.email]);
    if (a.organization) rows.push([tr('Organização'), a.organization]);
    if (a.plan) rows.push([tr('Plano'), a.plan]);
    rows.push([tr('Pasta'), a.configDir]);
    rows.push([tr('Sessões abertas'), String(a.sessions)]);
    if (codex) rows.push(...codexUsageRows(this.codexTokens, this.external));
    const u = a.usage;
    if (u && (u.fiveHour || u.sevenDay)) {
      rows.push([tr('Sessão de 5 h'), five?.summary ?? '—']);
      rows.push([tr('Semana'), week?.summary ?? '—']);
      // Opus e Sonnet são janelas do Claude: no Codex não existem.
      const opus = codex ? null : usageWindowView(u.sevenDayOpus, u.fetchedAt, now, WEEK_MS);
      const sonnet = codex ? null : usageWindowView(u.sevenDaySonnet, u.fetchedAt, now, WEEK_MS);
      if (opus) rows.push([tr('Opus (semana)'), opus.summary]);
      if (sonnet) rows.push([tr('Sonnet (semana)'), sonnet.summary]);
    }
    if (u && state === 'noquota') rows.push([tr('Cota'), tr('sem cota nem créditos agora')]);
    if (u && (state !== 'empty' || codex)) {
      rows.push([tr('Origem'), sourceLabel(u)]);
      rows.push([tr('Atualizado'), relativeTime(u.fetchedAt, now)]);
    }
    syncRows(r.tipRows, rows);

    // Codex: a explicação dele, sem o passo a passo do Claude Code (não há o que instalar para o uso).
    if (codex) {
      const note = codexUsageNote(a, now);
      setText(r.tipNote, note);
      setHidden(r.tipNote, !note);
      setHidden(r.tipSetup, true);
      return;
    }

    let note = '';
    if (state === 'empty')
      note = u ? tr('A última leitura ({0}, {1}) não trouxe números de 5 h nem da semana.', [sourceLabel(u), relativeTime(u.fetchedAt, now)]) : tr('Ainda não há números de uso para esta conta.');
    else if (state === 'stale') note = tr('Números antigos: refletem a última leitura, não o uso de agora.');
    else if (u?.source === 'cache') note = tr('Cache do /usage: atualiza quando alguém roda /usage nesta conta.');
    else if (five?.renewed || week?.renewed) note = tr('Uma das janelas já reiniciou depois da última leitura.');
    setText(r.tipNote, note);
    setHidden(r.tipNote, !note);
    // O passo a passo aparece sempre que os números não são ao vivo.
    const live = u?.source === 'statusline' && state === 'ok';
    setHidden(r.tipSetup, live);
  }
}

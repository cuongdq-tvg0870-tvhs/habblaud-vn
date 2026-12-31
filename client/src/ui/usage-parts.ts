// Peças do cartão de uso da barra superior, das contas (ui/usage.ts):
// o cartão (chip, cabeçalho, duas barras, linha de mensagem, versão compacta e dica) e as barras.
import { tr } from '../../../shared/i18n';
import { h, setAttr, setStyleVar, setText, setTitle, setVariant } from './dom';
import { usageLevel, type UsageWindowView } from './format';
import { ICONS } from './icons';
import { createAccountChip, createProviderTag } from './widgets';

export interface Meter {
  el: HTMLElement;
  bar: HTMLElement;
  pct: HTMLElement;
  reset: HTMLElement;
  resetLong: HTMLElement;
  resetShort: HTMLElement;
}

export function createMeter(long: string, short: string, title: string): Meter {
  const bar = h('span', { class: 'ui-meter__bar' }, h('span', { class: 'ui-meter__fill' }));
  const pct = h('span', { class: 'ui-meter__pct' });
  const resetLong = h('span', { class: 'ui-meter__reset-long' });
  const resetShort = h('span', { class: 'ui-meter__reset-short' });
  const reset = h('span', { class: 'ui-meter__reset' }, resetLong, resetShort);
  const label = h(
    'span',
    { class: 'ui-meter__label' },
    h('span', { class: 'ui-meter__label-long', text: long }),
    h('span', { class: 'ui-meter__label-short', text: short, attrs: { 'aria-hidden': 'true' } }),
  );
  const el = h('div', { class: 'ui-meter', role: 'img', attrs: { 'aria-label': title } }, label, bar, pct, reset);
  return { el, bar, pct, reset, resetLong, resetShort };
}

/** `prefix`: o que vem antes do texto do reinício (↻ nas janelas que reiniciam; vazio quando não é um reinício). */
export function updateMeter(m: Meter, view: UsageWindowView | null, windowName: string, prefix = '↻ '): void {
  if (!view || view.pct === null) {
    setVariant(m.el, 'is-', 'none');
    m.el.classList.remove('is-zero');
    m.el.classList.toggle('is-renewed', !!view?.renewed);
    setStyleVar(m.bar, '--pct', '0');
    setText(m.pct, '—');
    setText(m.resetLong, view?.renewed ? tr('↻ renovada') : '');
    setText(m.resetShort, view?.renewed ? tr('↻ renovada') : '');
    const text = view ? `${windowName}: ${view.summary}` : tr('{0}: sem dados', [windowName]);
    setAttr(m.el, 'aria-label', text);
    setTitle(m.el, view?.renewed ? tr('{0}: a janela já renovou depois da última leitura; o uso atual é desconhecido.', [windowName]) : text);
    return;
  }
  const p = view.pct;
  m.el.classList.remove('is-renewed');
  setVariant(m.el, 'is-', usageLevel(p));
  m.el.classList.toggle('is-zero', p === 0);
  setStyleVar(m.bar, '--pct', String(p));
  setText(m.pct, `${p}%`);
  setText(m.resetLong, view.reset ? `${prefix}${view.reset}` : '');
  setText(m.resetShort, view.resetShort ? `${prefix}${view.resetShort}` : '');
  setAttr(m.el, 'aria-label', `${windowName}: ${view.summary}`);
  setTitle(m.el, `${windowName}: ${view.summary}`);
}

/** Preenche uma lista <dl> com pares chave/valor, reaproveitando os nós. */
export function syncRows(dl: HTMLElement, rows: [string, string][]): void {
  while (dl.children.length > rows.length * 2) dl.lastElementChild!.remove();
  rows.forEach(([k, v], i) => {
    let dt = dl.children[i * 2] as HTMLElement | undefined;
    let dd = dl.children[i * 2 + 1] as HTMLElement | undefined;
    if (!dt || !dd) {
      dt = h('dt');
      dd = h('dd');
      dl.append(dt, dd);
    }
    setText(dt, k);
    setText(dd, v);
  });
}

export interface MeterDef {
  /** Rótulo da coluna (ex.: "5h", "Semana"). */
  label: string;
  /** Rótulo curto (usado só se a coluna encolher). */
  short: string;
  /** Nome da janela para leitores de tela. */
  title: string;
}

export interface CardShell {
  el: HTMLElement;
  chip: HTMLElement;
  flag: HTMLElement;
  name: HTMLElement;
  prov: HTMLElement;
  state: HTMLElement;
  stateText: HTMLElement;
  meters: HTMLElement;
  a: Meter;
  b: Meter;
  /** Linha no lugar das barras (estados sem números). */
  msg: HTMLElement;
  msgText: HTMLElement;
  how: HTMLButtonElement;
  /** Versão compacta (janelas estreitas): o número principal ao lado do chip. */
  mini: HTMLElement;
  tip: HTMLElement;
  tipTitle: HTMLElement;
  tipRows: HTMLElement;
  tipNote: HTMLElement;
  tipSetup: HTMLElement;
}

let tipSeq = 0;

/**
 * Esqueleto do cartão: o mesmo para as contas do Claude/Codex (tamanho, chip, barras, dica).
 * `setup` entra na dica (passo a passo do uso); `onHow` é o clique do botão "Ativar/Saber" (sem ele o botão some).
 */
export function createUsageCardShell(defs: [MeterDef, MeterDef], setup: HTMLElement | null, onHow: (() => void) | null): CardShell {
  const tipId = `ui-usage-tip-${++tipSeq}`;
  const chip = createAccountChip('lg');
  const flag = h('span', { class: 'ui-usage-card__flag', hidden: true, attrs: { 'aria-hidden': 'true' } });
  flag.innerHTML = ICONS.clock;
  const name = h('span', { class: 'ui-usage-card__name' });
  const prov = createProviderTag('ui-prov--xs');
  const stateIcon = h('span', { class: 'ui-usage-card__state-icon', attrs: { 'aria-hidden': 'true' } });
  stateIcon.innerHTML = ICONS.clock;
  const stateText = h('span');
  const state = h('span', { class: 'ui-usage-card__state' }, stateIcon, stateText);
  const a = createMeter(defs[0].label, defs[0].short, defs[0].title);
  const b = createMeter(defs[1].label, defs[1].short, defs[1].title);
  const meters = h('div', { class: 'ui-usage-card__meters' }, a.el, b.el);
  const msgText = h('span', { class: 'ui-usage-card__msg-text' });
  const how = h('button', { class: 'ui-usage-card__how', type: 'button', hidden: !onHow, on: { click: () => onHow?.() } });
  const msg = h('div', { class: 'ui-usage-card__msg', hidden: true }, msgText, how);
  const mini = h('span', { class: 'ui-usage-card__mini' });
  const tipTitle = h('div', { class: 'ui-usage-tip__title' });
  const tipRows = h('dl', { class: 'ui-kv' });
  const tipNote = h('p', { class: 'ui-usage-tip__note' });
  const tipSetup = h('div', { class: 'ui-usage-tip__setup', hidden: !setup }, setup ? h('p', { class: 'ui-usage-tip__setup-title', text: tr('Como ter o uso ao vivo') }) : null, setup);
  const tip = h('div', { class: 'ui-usage-tip', role: 'tooltip', attrs: { id: tipId } }, tipTitle, tipRows, tipNote, tipSetup);
  const el = h(
    'div',
    { class: 'ui-usage-card', tabIndex: 0, attrs: { 'aria-describedby': tipId } },
    chip,
    flag,
    h('div', { class: 'ui-usage-card__body' }, h('div', { class: 'ui-usage-card__head' }, name, prov, state), meters, msg),
    mini,
    tip,
  );
  return { el, chip, flag, name, prov, state, stateText, meters, a, b, msg, msgText, how, mini, tip, tipTitle, tipRows, tipNote, tipSetup };
}

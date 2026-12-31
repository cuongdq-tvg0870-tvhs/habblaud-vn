// Peças de tela do agrupamento por projeto (Chat e Entregas): chips de filtro e o cabeçalho de grupo (dinâmico,
// recolhível). A lógica está em ui/groups.ts; aqui só DOM (textContent, nada de innerHTML).
import { tr } from '../../../shared/i18n';
import { h } from './dom';
import type { ProjectGroup } from './groups';

/** Selo "N precisam de você". */
export function needLabel(n: number): string {
  return n === 1 ? tr('1 espera você') : tr('{0} esperam você', [n]);
}

/** Linha de chips: "Todos" e um por projeto (com o total e o selo de quem espera). Esconde se há só um projeto. */
export function projectChips(groups: readonly Pick<ProjectGroup<unknown>, 'project' | 'items' | 'need'>[], selected: string | null, onPick: (project: string | null) => void): HTMLElement {
  const row = h('div', { class: 'ui-grp-chips', role: 'group', attrs: { 'aria-label': tr('Filtrar por projeto') } });
  if (groups.length < 2) {
    row.hidden = true;
    return row;
  }
  const chip = (label: string, count: number, need: number, value: string | null) =>
    h(
      'button',
      { class: `ui-grp-chip${selected === value ? ' is-on' : ''}${need ? ' has-need' : ''}`, type: 'button', attrs: { 'aria-pressed': String(selected === value) }, on: { click: () => onPick(value) } },
      h('span', { class: 'ui-grp-chip__name', text: label }),
      h('span', { class: 'ui-grp-chip__n', text: String(count) }),
      need ? h('span', { class: 'ui-grp-chip__need', text: String(need), attrs: { title: needLabel(need), 'aria-label': needLabel(need) } }) : null,
    );
  row.append(chip(tr('Todos'), groups.reduce((n, g) => n + g.items.length, 0), groups.reduce((n, g) => n + g.need, 0), null));
  for (const g of groups) row.append(chip(g.project, g.items.length, g.need, g.project));
  return row;
}

/** Cabeçalho do grupo (fica colado no topo ao rolar); o toque recolhe/abre. */
export function groupHeader(group: Pick<ProjectGroup<unknown>, 'project' | 'items' | 'need'>, collapsed: boolean, onToggle: () => void): HTMLButtonElement {
  return h(
    'button',
    { class: `ui-grp__head${collapsed ? ' is-collapsed' : ''}${group.need ? ' has-need' : ''}`, type: 'button', attrs: { 'aria-expanded': String(!collapsed) }, on: { click: onToggle } },
    h('span', { class: 'ui-grp__chev', text: '▾', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-grp__name', text: group.project }),
    h('span', { class: 'ui-grp__count', text: String(group.items.length) }),
    group.need ? h('span', { class: 'ui-grp__need', text: needLabel(group.need) }) : null,
  );
}

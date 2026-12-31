// Agrupamento por projeto e por sessão (lista do Chat e caixa "Entregas"), parte pura e testada em ui/groups.test.ts:
// o nome do projeto, os grupos (atividade mais recente primeiro), as sessões dentro do
// projeto e a lembrança de grupos recolhidos (localStorage, por quem vê).
import { tr } from '../../../shared/i18n';

/** Nome do projeto: o `repo` do office.json ou a última pasta do caminho; sem nenhum dos dois, "Sem projeto". */
export function projectName(repo?: string, path?: string): string {
  const r = repo?.trim();
  if (r) return r;
  const last = (path ?? '').split(/[\\/]/).filter(Boolean).pop();
  return last ?? tr('Sem projeto');
}

export interface ProjectGroup<T> {
  project: string;
  items: T[];
  /** Itens que esperam você (`need`). */
  need: number;
  /** Atividade mais recente do grupo. */
  at: number;
  /** Chave de ordenação do grupo: o `order` mais novo dos itens (sem `order`, o `at`). */
  order: number;
}

/**
 * Grupos por projeto: maior `order` primeiro (sem `order` no item, vale o `at`); empate pelo nome. `at` continua sendo a
 * atividade mais recente (para exibir). Com `order` fixo (ex.: início da sessão) a ordem dos grupos não pula. A ordem
 * dos itens é mantida.
 */
export function groupByProject<T extends { project: string; at: number; order?: number; need?: boolean }>(items: readonly T[]): ProjectGroup<T>[] {
  const map = new Map<string, ProjectGroup<T>>();
  for (const it of items) {
    let g = map.get(it.project);
    if (!g) map.set(it.project, (g = { project: it.project, items: [], need: 0, at: 0, order: 0 }));
    g.items.push(it);
    if (it.need) g.need++;
    if (it.at > g.at) g.at = it.at;
    const o = it.order ?? it.at;
    if (o > g.order) g.order = o;
  }
  return [...map.values()].sort((a, b) => b.order - a.order || a.project.localeCompare(b.project));
}

export interface SessionGroup<T> {
  session: string;
  title: string;
  items: T[];
  at: number;
  need: number;
}

/** Sessões de um projeto (a mais recente primeiro); dentro de cada uma, o mais novo em cima. */
export function groupBySession<T extends { session: string; sessionTitle: string; at: number; need?: boolean }>(items: readonly T[]): SessionGroup<T>[] {
  const map = new Map<string, SessionGroup<T>>();
  for (const it of [...items].sort((a, b) => b.at - a.at)) {
    let g = map.get(it.session);
    if (!g) map.set(it.session, (g = { session: it.session, title: it.sessionTitle, items: [], at: it.at, need: 0 }));
    g.items.push(it);
    if (it.need) g.need++;
  }
  return [...map.values()].sort((a, b) => b.at - a.at);
}

/** Filtro por chip de projeto: null = todos. */
export function filterByProject<T extends { project: string }>(items: readonly T[], project: string | null): T[] {
  return project === null ? [...items] : items.filter((i) => i.project === project);
}

/** O chip escolhido deixou de existir (o projeto sumiu da lista): volta para "todos". */
export function validProject(selected: string | null, projects: readonly string[]): string | null {
  return selected !== null && projects.includes(selected) ? selected : null;
}

export function loadCollapsed(storageKey: string): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(storageKey: string, set: ReadonlySet<string>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...set].slice(0, 200)));
  } catch {
    // sem armazenamento: o estado só vale até recarregar
  }
}

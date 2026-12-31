// Thẻ trạng thái của thread (phiên Lead) trong màn Chat: kiểu dùng chung giữa server (server/model/thread-tags.ts,
// /api/thread-tags) và client (ui/thread-tags.ts).
export const THREAD_TAGS = ['DONE', 'DOING', 'PENDING', 'CANCEL'] as const;
export type ThreadTag = (typeof THREAD_TAGS)[number];

export interface ThreadTagEntry {
  tag: ThreadTag;
  at: number;
}

export const MAX_TAG_IDS = 500;
/** Id de sessão seguro: letras, números, '-', '_', '.', ':' (uuid e afins), até 200. */
export const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export function isThreadTag(v: unknown): v is ThreadTag {
  return typeof v === 'string' && (THREAD_TAGS as readonly string[]).includes(v);
}

export type ParsedTagRequest = { ids: string[]; tag: ThreadTag | null } | { error: string };

/** Valida o corpo de POST /api/thread-tags: {ids: string[] (1..500, seguros), tag: enum|null}. Puro. */
export function parseTagRequest(body: unknown): ParsedTagRequest {
  const b = body as { ids?: unknown; tag?: unknown } | null;
  if (!b || typeof b !== 'object' || !Array.isArray(b.ids)) return { error: 'ids: array esperado' };
  if (b.ids.length === 0) return { error: 'ids vazio' };
  if (b.ids.length > MAX_TAG_IDS) return { error: `ids: no máximo ${MAX_TAG_IDS}` };
  const ids: string[] = [];
  for (const id of b.ids) {
    if (typeof id !== 'string' || !SAFE_ID.test(id)) return { error: 'ids: id inválido' };
    ids.push(id);
  }
  if (b.tag !== null && !isThreadTag(b.tag)) return { error: 'tag: DONE, DOING, PENDING, CANCEL ou null' };
  return { ids: [...new Set(ids)], tag: b.tag };
}

export const MAX_TITLE = 120;

/** Normaliza um nome digitado: tira caracteres de controle/quebras de linha (viram espaço), junta espaços e apara. */
export function cleanTitle(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export type ParsedTitleRequest = { id: string; title: string } | { error: string };

/** Valida o corpo de POST /api/thread-tags/title: {id seguro, title: string}. `title` vazio = remove o nome. Puro. */
export function parseTitleRequest(body: unknown): ParsedTitleRequest {
  const b = body as { id?: unknown; title?: unknown } | null;
  if (!b || typeof b !== 'object') return { error: 'corpo inválido' };
  if (typeof b.id !== 'string' || !SAFE_ID.test(b.id)) return { error: 'id: id inválido' };
  if (typeof b.title !== 'string') return { error: 'title: string esperada' };
  if (b.title.length > MAX_TITLE * 4) return { error: `title: no máximo ${MAX_TITLE} caracteres` };
  const title = cleanTitle(b.title);
  if ([...title].length > MAX_TITLE) return { error: `title: no máximo ${MAX_TITLE} caracteres` };
  return { id: b.id, title };
}

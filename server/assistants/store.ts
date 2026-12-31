// Conversas de cada contato de IA de fora: <dados>/assistants/<contato>/index.json (lista) + <conversa>.json (mensagens,
// no máximo 200). Gravação atômica (tmp + rename). Os ids de conversa são uuid gerados aqui e só valem se estão no índice:
// nome vindo da rede nunca vira caminho. O formato antigo (<contato>.json, uma conversa só) é migrado uma vez.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASSISTANT_HISTORY_MAX, CONV_ID_RE, makeTitle, TITLE_RENAME_MAX, type AssistantMessage } from '../../shared/assistants';

export interface ConvMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validMessage(v: unknown): v is AssistantMessage {
  return (
    isObj(v) &&
    typeof v.id === 'string' &&
    typeof v.text === 'string' &&
    typeof v.at === 'number' &&
    (v.role === 'user' || v.role === 'assistant' || v.role === 'system')
  );
}

function validMeta(v: unknown): v is ConvMeta {
  return (
    isObj(v) &&
    typeof v.id === 'string' &&
    CONV_ID_RE.test(v.id) &&
    typeof v.title === 'string' &&
    typeof v.createdAt === 'number' &&
    typeof v.updatedAt === 'number'
  );
}

/** Título de uma lista de mensagens já existente (migração): primeira mensagem do usuário. */
export function titleOf(list: readonly AssistantMessage[]): string {
  const i = list.findIndex((m) => m.role === 'user');
  if (i < 0) return '';
  return makeTitle(list[i].text);
}

export class ConversationStore {
  private index = new Map<string, ConvMeta[]>();
  private msgs = new Map<string, AssistantMessage[]>();

  constructor(
    /** <dados>/assistants */
    private dir: string,
    private opts: { now?: () => number; newId?: () => string } = {},
  ) {}

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private adir(aid: string): string {
    return join(this.dir, aid);
  }

  private writeJson(file: string, data: unknown): void {
    try {
      mkdirSync(join(file, '..'), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      renameSync(tmp, file);
    } catch {
      // sem disco: a conversa continua na memória
    }
  }

  private saveIndex(aid: string): void {
    this.writeJson(join(this.adir(aid), 'index.json'), this.index.get(aid) ?? []);
  }

  private readMessages(aid: string, conv: string): AssistantMessage[] {
    try {
      const raw: unknown = JSON.parse(readFileSync(join(this.adir(aid), `${conv}.json`), 'utf8'));
      return Array.isArray(raw) ? raw.filter(validMessage).slice(-ASSISTANT_HISTORY_MAX) : [];
    } catch {
      return [];
    }
  }

  /**
   * Carrega o índice do contato (uma vez). Sem pasta do contato e com o arquivo antigo <contato>.json: vira a primeira conversa
   * e o antigo fica como .migrated.bak.
   */
  ensure(aid: string): void {
    if (this.index.has(aid)) return;
    const indexFile = join(this.adir(aid), 'index.json');
    if (existsSync(indexFile)) {
      let list: ConvMeta[] = [];
      try {
        const raw: unknown = JSON.parse(readFileSync(indexFile, 'utf8'));
        list = Array.isArray(raw) ? raw.filter(validMeta) : [];
      } catch {
        list = [];
      }
      this.index.set(aid, list);
      return;
    }
    this.index.set(aid, []);
    const legacy = join(this.dir, `${aid}.json`);
    if (!existsSync(legacy)) return;
    let old: AssistantMessage[] = [];
    try {
      const raw: unknown = JSON.parse(readFileSync(legacy, 'utf8'));
      old = Array.isArray(raw) ? raw.filter(validMessage).slice(-ASSISTANT_HISTORY_MAX) : [];
    } catch {
      old = [];
    }
    if (old.length) {
      const id = (this.opts.newId ?? randomUUID)();
      const meta: ConvMeta = { id, title: titleOf(old), createdAt: old[0].at, updatedAt: old[old.length - 1].at };
      this.index.set(aid, [meta]);
      this.msgs.set(`${aid}/${id}`, old);
      this.writeJson(join(this.adir(aid), `${id}.json`), old);
      this.saveIndex(aid);
    }
    try {
      renameSync(legacy, `${legacy}.migrated.bak`);
    } catch {
      // não conseguiu renomear: sem índice gravado ela seria migrada de novo; com índice, não
    }
  }

  /** Mais recente primeiro. */
  list(aid: string): ConvMeta[] {
    return [...(this.index.get(aid) ?? [])].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  }

  get(aid: string, conv: string): ConvMeta | undefined {
    return CONV_ID_RE.test(conv) ? this.index.get(aid)?.find((c) => c.id === conv) : undefined;
  }

  create(aid: string): ConvMeta {
    const id = (this.opts.newId ?? randomUUID)();
    const t = this.now();
    const meta: ConvMeta = { id, title: '', createdAt: t, updatedAt: t };
    this.index.set(aid, [...(this.index.get(aid) ?? []), meta]);
    this.msgs.set(`${aid}/${id}`, []);
    this.writeJson(join(this.adir(aid), `${id}.json`), []);
    this.saveIndex(aid);
    return meta;
  }

  messages(aid: string, conv: string): AssistantMessage[] {
    if (!this.get(aid, conv)) return [];
    const key = `${aid}/${conv}`;
    let list = this.msgs.get(key);
    if (!list) this.msgs.set(key, (list = this.readMessages(aid, conv)));
    return list;
  }

  /** Grava as mensagens (já cortadas em 200) e marca a conversa como atualizada agora. */
  save(aid: string, conv: string, list: AssistantMessage[]): void {
    const meta = this.get(aid, conv);
    if (!meta) return;
    this.msgs.set(`${aid}/${conv}`, list);
    meta.updatedAt = this.now();
    this.writeJson(join(this.adir(aid), `${conv}.json`), list);
    this.saveIndex(aid);
  }

  setTitleIfEmpty(aid: string, conv: string, title: string): void {
    const meta = this.get(aid, conv);
    if (!meta || meta.title || !title) return;
    meta.title = title;
    this.saveIndex(aid);
  }

  /** Renomeia (uma linha, até 80 caracteres). false = conversa inexistente ou nome vazio. */
  rename(aid: string, conv: string, title: string): boolean {
    const meta = this.get(aid, conv);
    const t = Array.from(title.replace(/\s+/g, ' ').trim()).slice(0, TITLE_RENAME_MAX).join('');
    if (!meta || !t) return false;
    meta.title = t;
    this.saveIndex(aid);
    return true;
  }

  /** Apaga a conversa e devolve as mensagens; undefined se não existe. */
  remove(aid: string, conv: string): AssistantMessage[] | undefined {
    if (!this.get(aid, conv)) return undefined;
    const list = this.messages(aid, conv);
    this.index.set(aid, (this.index.get(aid) ?? []).filter((c) => c.id !== conv));
    this.msgs.delete(`${aid}/${conv}`);
    this.saveIndex(aid);
    try {
      rmSync(join(this.adir(aid), `${conv}.json`), { force: true });
    } catch {
      // já não existe
    }
    return list;
  }
}

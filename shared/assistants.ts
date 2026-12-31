// Contatos de IA de fora (Codex) no Chat: tipos e limites comuns ao servidor (server/assistants/) e à página
// (client/src/ui/assistant-chat.ts). Só nomes, textos da conversa e códigos: nunca a URL nem a chave de cada serviço.

export type AssistantId = 'codex';

/** Contato mostrado na lista do Chat (GET /api/assistants). */
export interface AssistantInfo {
  id: AssistantId;
  name: string;
  /** Letra do chip ("X"). */
  chip: string;
  /** Cor do chip (a mesma do cartão do serviço na barra superior). */
  color: string;
  model: string;
}

export type AssistantRole = 'user' | 'assistant' | 'system';

export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  text: string;
  /** Epoch em ms. */
  at: number;
  /** Só em role=system: o serviço não respondeu. */
  error?: boolean;
}

/** Por que o servidor recusou a mensagem antes de mandá-la para fora (422). */
export type ScreenCode = 'token' | 'private-key' | 'db-url' | 'password' | 'people' | 'too-long' | 'empty';

/** Corpo do 200 de POST /api/assistants/:id/messages: as mensagens novas (a sua e a resposta ou o aviso). */
export interface AssistantSendResult {
  messages: AssistantMessage[];
  /** true = o serviço não respondeu (a última mensagem é um aviso do sistema). */
  failed: boolean;
}

/** Corpo do 422 (bloqueio): `error` é o texto do servidor; `code` deixa a página escolher o texto no idioma dela. */
export interface AssistantBlocked {
  error: string;
  code: ScreenCode;
}

/** Uma conversa na lista de um contato (GET /api/assistants/:id/conversations): a mais recente primeiro. */
export interface ConversationInfo {
  id: string;
  /** Título (vazio = ainda sem mensagem: a página mostra "Conversa nova"). */
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Quantas mensagens (sem contar avisos do sistema). */
  messages: number;
  /** Texto da última mensagem e a hora dela; vazio/0 sem mensagens. */
  lastText: string;
  lastAt: number;
  /** Esperando resposta agora. */
  busy?: boolean;
}

/** Id de conversa: uuid minúsculo gerado pelo servidor (nada de caminho). */
export const CONV_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const TITLE_MAX = 48;
export const TITLE_RENAME_MAX = 80;

/** Título de conversa a partir da primeira mensagem do usuário: uma linha, até 48 caracteres, cortado por palavra ("…"). */
export function makeTitle(text: string, max = TITLE_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const chars = Array.from(flat);
  if (chars.length <= max) return chars.join('');
  const cut = chars.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const head = space >= 15 ? cut.slice(0, space) : cut;
  return head.join('').trimEnd() + '…';
}

/** Quantas mensagens recentes seguem como contexto para o serviço. */
export const ASSISTANT_CONTEXT = 30;
/** Quantas mensagens ficam guardadas por contato. */
export const ASSISTANT_HISTORY_MAX = 200;
/** Tamanho máximo de uma mensagem (caracteres). */
export const ASSISTANT_TEXT_MAX = 20_000;

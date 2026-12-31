// Contatos de IA de fora no Chat (ui/assistant-chat.ts), parte pura e testada em ui/assistants-model.test.ts.
import type { AssistantInfo, AssistantMessage, ConversationInfo, ScreenCode } from '../../../shared/assistants';
import { CONV_ID_RE } from '../../../shared/assistants';
import { tr } from '../../../shared/i18n';

/** Aviso fixo no topo de toda conversa com um contato de fora. */
export const OUTSIDE_NOTICE = () => tr('O Codex é um serviço de fora: não envie segredos, .env nem dados reais.');

/** Texto mostrado sob a caixa quando o servidor recusa a mensagem (no idioma da página). */
export function blockedText(code: ScreenCode): string {
  switch (code) {
    case 'token':
      return tr('Mensagem NÃO enviada: parece ter uma chave ou token de acesso. Tire esse valor e envie de novo.');
    case 'private-key':
      return tr('Mensagem NÃO enviada: tem uma chave privada. Tire esse trecho e envie de novo.');
    case 'db-url':
      return tr('Mensagem NÃO enviada: tem uma URL de banco de dados com senha. Tire a senha e envie de novo.');
    case 'password':
      return tr('Mensagem NÃO enviada: tem uma senha ou segredo escrito no texto. Tire esse valor e envie de novo.');
    case 'people':
      return tr('Mensagem NÃO enviada: parece ter dados de pessoas (vários e-mails ou telefones). Tire esses dados e envie de novo.');
    case 'too-long':
      return tr('Mensagem NÃO enviada: longa demais. Encurte e envie de novo.');
    case 'empty':
      return tr('Escreva uma mensagem antes de enviar.');
  }
}

/** Falha de rede/servidor ao mandar (não é bloqueio): a mensagem fica na caixa. */
export function sendErrorText(status: number): string {
  return status === 0 ? tr('Sem conexão com o Habblaud: a mensagem não foi enviada.') : tr('Não foi possível enviar (erro {0}).', [status]);
}

/** Última linha da lista: o começo da última mensagem (uma linha só). */
export function lastLine(messages: readonly AssistantMessage[], max = 90): string {
  const m = messages.at(-1);
  if (!m) return tr('Sem mensagens ainda');
  const flat = m.text.replace(/\s+/g, ' ').trim();
  const text = flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
  return m.role === 'user' ? tr('Você: {0}', [text]) : text;
}

/** Título mostrado de uma conversa (vazio = ainda sem mensagem). */
export const convTitle = (c: Pick<ConversationInfo, 'title'>): string => c.title.trim() || tr('Conversa nova');

/** Última linha de uma conversa na lista (uma linha só, cortada). */
export function convLine(c: Pick<ConversationInfo, 'lastText' | 'messages'>, max = 90): string {
  const flat = c.lastText.replace(/\s+/g, ' ').trim();
  if (!flat) return tr('Sem mensagens ainda');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Conversa aberta guardada no navegador (para voltar a ela ao recarregar). */
export const OPEN_CONV_KEY = 'habblaud.chat.assistant-conv';

export function parseOpenConv(raw: string | null): { id: string; conv: string } | null {
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    if (typeof v === 'object' && v !== null) {
      const o = v as { id?: unknown; conv?: unknown };
      if (o.id === 'codex' && typeof o.conv === 'string' && CONV_ID_RE.test(o.conv)) return { id: o.id, conv: o.conv };
    }
  } catch {
    // guardado ruim: ignora
  }
  return null;
}

/** Assinatura que muda quando algo visível das conversas dos contatos muda (a lista só se refaz então). */
export function assistantKey(list: readonly AssistantInfo[], convs: ReadonlyMap<string, readonly ConversationInfo[]>, busy: ReadonlySet<string>): string {
  return list
    .map((a) => `${a.id}[${(convs.get(a.id) ?? []).map((c) => `${c.id}:${c.title}:${c.updatedAt}:${c.lastText}:${busy.has(c.id) || c.busy ? 1 : 0}`).join(',')}]`)
    .join('|');
}

/** Depois de apagar a conversa aberta: a mais recente que sobrou (a lista vem da mais recente para a mais antiga). */
export const nextConv = (list: readonly ConversationInfo[], removed: string): string | null => list.find((c) => c.id !== removed)?.id ?? null;

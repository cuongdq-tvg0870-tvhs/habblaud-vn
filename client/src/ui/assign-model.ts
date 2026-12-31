// "Passar tarefa" (ui/assign.ts), parte pura e testada em ui/assign-model.test.ts: quem pode receber a mensagem (sessões
// principais com o plugin conectado, abertas), em que ordem aparecem e qual vem escolhida.
import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { statusLabel } from './model';

/** Valor da opção "Tarefa nova" (não é id de sessão). */
export const NEW_TASK = '__new__';

type Candidate = Pick<AgentInfo, 'id' | 'kind' | 'status' | 'canMessage' | 'lastEventAt'> & { origin?: AgentInfo['origin']; provider?: AgentInfo['provider'] };

/** Sessão principal aberta (Claude Code ou Codex). */
function isOpenMain(a: Candidate | undefined): a is Candidate {
  return !!a && a.origin !== 'desktop' && a.kind === 'main' && a.status !== 'offline' && a.status !== 'done';
}

/** Sessão que recebe mensagem agora: principal, aberta e com o plugin conectado. */
export function canReceive(a: Candidate | undefined): boolean {
  return isOpenMain(a) && !!a.canMessage;
}

/**
 * Sessão do Claude Code aberta que ainda não "se apresentou" (o plugin pergunta de 2 em 2 s só onde a sessão desenha e
 * pode demorar depois do /reload-plugins): aparece na lista, com a nota de que pode ser preciso ativar.
 */
export function maybeReceive(a: Candidate | undefined): boolean {
  return isOpenMain(a) && !a.canMessage && a.provider !== 'codex';
}

/** Quem espera você vem primeiro; depois quem já recebe; depois a atividade mais recente. As sem presença entram no fim do seu grupo. */
export function assignRecipients<T extends Candidate>(sessions: readonly T[]): T[] {
  return sessions
    .filter((a) => canReceive(a) || maybeReceive(a))
    .sort(
      (a, b) =>
        Number(b.status === 'waiting') - Number(a.status === 'waiting') ||
        Number(!!b.canMessage) - Number(!!a.canMessage) ||
        (b.lastEventAt ?? 0) - (a.lastEventAt ?? 0),
    );
}

/** Mantém a escolha atual se ainda vale; senão, o primeiro da lista; sem lista, "tarefa nova". */
export function pickRecipient(current: string, list: readonly Pick<AgentInfo, 'id'>[], canSpawn: boolean): string {
  if (current === NEW_TASK && canSpawn) return NEW_TASK;
  if (list.some((a) => a.id === current)) return current;
  return list[0]?.id ?? (canSpawn ? NEW_TASK : '');
}

/** Rótulo da opção: título da sessão · repositório · situação. */
export function recipientLabel(a: Pick<AgentInfo, 'name' | 'title' | 'repo' | 'status'> & { canMessage?: boolean; kind?: AgentInfo['kind']; provider?: AgentInfo['provider'] }): string {
  const idle = a.kind === 'main' && !a.canMessage && a.provider !== 'codex';
  const parts = [a.title || a.name, a.repo, statusLabel(a.status), idle ? tr('sem sinal do plugin') : null].filter((p): p is string => !!p);
  return parts.join(' · ');
}

export const NO_RECIPIENT_HINT = () => tr('Nenhuma sessão do Claude Code pode receber mensagem agora. Abra uma sessão nova ou digite /reload-plugins numa sessão aberta.');

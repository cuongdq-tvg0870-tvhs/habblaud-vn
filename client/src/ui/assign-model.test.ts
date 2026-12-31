import { describe, expect, it } from 'vitest';
import { assignRecipients, canReceive, maybeReceive, NEW_TASK, pickRecipient, recipientLabel } from './assign-model';

const s = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: 'main', status: 'idle', canMessage: true, lastEventAt: 0, ...over }) as { id: string; kind: 'main'; status: 'idle'; canMessage: boolean; lastEventAt: number };

describe('assignRecipients', () => {
  it('principais abertas: esperando primeiro, depois as com plugin, depois o mais recente; sem presença entra com nota (Codex sem entregador, não)', () => {
    const list = assignRecipients([
      s('a', { lastEventAt: 5 }),
      s('b', { lastEventAt: 9 }),
      s('c', { status: 'waiting', lastEventAt: 1 }),
      s('d', { canMessage: false, lastEventAt: 99 }),
      s('x', { canMessage: false, provider: 'codex' }),
      s('e', { kind: 'sub' }),
      s('f', { status: 'offline' }),
      s('g', { status: 'done' }),
    ]);
    expect(list.map((x) => x.id)).toEqual(['c', 'b', 'a', 'd']);
    expect(maybeReceive(s('d', { canMessage: false }))).toBe(true);
    expect(canReceive(s('d', { canMessage: false }))).toBe(false);
    expect(canReceive(undefined)).toBe(false);
  });

  it('bỏ phiên desktop khỏi người nhận (cả canMessage lẫn chưa có tín hiệu)', () => {
    const list = assignRecipients([s('a'), s('d', { origin: 'desktop' }), s('e', { origin: 'desktop', canMessage: false }), s('c', { origin: 'cli' })]);
    expect(list.map((x) => x.id).sort()).toEqual(['a', 'c']);
  });
});

describe('pickRecipient', () => {
  const list = [{ id: 'x' }, { id: 'y' }];
  it('mantém a escolha válida, senão o primeiro, senão tarefa nova', () => {
    expect(pickRecipient('y', list, true)).toBe('y');
    expect(pickRecipient('zzz', list, true)).toBe('x');
    expect(pickRecipient(NEW_TASK, list, true)).toBe(NEW_TASK);
    expect(pickRecipient(NEW_TASK, list, false)).toBe('x');
    expect(pickRecipient('', [], true)).toBe(NEW_TASK);
    expect(pickRecipient('', [], false)).toBe('');
  });
});

describe('recipientLabel', () => {
  it('título, repo e situação', () => {
    expect(recipientLabel({ name: 'N', title: 'Corrigir bug', repo: 'api', status: 'waiting' })).toContain('Corrigir bug · api · ');
    expect(recipientLabel({ name: 'N', status: 'idle' })).toMatch(/^N · /);
  });
});

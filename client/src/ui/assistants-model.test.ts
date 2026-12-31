import { describe, expect, it } from 'vitest';
import type { AssistantMessage, ConversationInfo, ScreenCode } from '../../../shared/assistants';
import { assistantKey, blockedText, convLine, convTitle, lastLine, nextConv, parseOpenConv, sendErrorText } from './assistants-model';

const conv = (o: Partial<ConversationInfo> = {}): ConversationInfo => ({ id: 'c1', title: 't', createdAt: 1, updatedAt: 1, messages: 1, lastText: 'x', lastAt: 1, ...o });
const m = (role: AssistantMessage['role'], text: string): AssistantMessage => ({ id: text, role, text, at: 1 });

describe('blockedText', () => {
  it('um texto claro e diferente para cada código', () => {
    const codes: ScreenCode[] = ['token', 'private-key', 'db-url', 'password', 'people', 'too-long', 'empty'];
    const texts = codes.map(blockedText);
    expect(new Set(texts).size).toBe(codes.length);
    for (const c of codes.filter((c) => c !== 'empty')) expect(blockedText(c)).toMatch(/NÃO enviada/);
  });
});

describe('lastLine', () => {
  it('vazio, resposta, sua mensagem e texto longo', () => {
    expect(lastLine([])).toMatch(/Sem mensagens/);
    expect(lastLine([m('assistant', 'oi\n  tudo   bem')])).toBe('oi tudo bem');
    expect(lastLine([m('user', 'olá')])).toBe('Você: olá');
    const long = lastLine([m('assistant', 'x'.repeat(500))]);
    expect(long).toHaveLength(90);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('sendErrorText / assistantKey', () => {
  it('sem rede vs erro do servidor', () => {
    expect(sendErrorText(0)).toMatch(/conexão/);
    expect(sendErrorText(500)).toContain('500');
  });
  it('a chave muda com título, linha, hora e "respondendo"', () => {
    const list = [{ id: 'codex' as const, name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'x' }];
    const a = assistantKey(list, new Map([['codex', [conv({ lastText: 'a' })]]]), new Set());
    expect(assistantKey(list, new Map([['codex', [conv({ lastText: 'b' })]]]), new Set())).not.toBe(a);
    expect(assistantKey(list, new Map([['codex', [conv({ title: 'outro' })]]]), new Set())).not.toBe(a);
    expect(assistantKey(list, new Map([['codex', [conv({ updatedAt: 9 })]]]), new Set())).not.toBe(a);
    expect(assistantKey(list, new Map([['codex', [conv({ lastText: 'a' })]]]), new Set(['c1']))).not.toBe(a);
    expect(assistantKey(list, new Map([['codex', [conv({ lastText: 'a', busy: true })]]]), new Set())).not.toBe(a);
    expect(assistantKey(list, new Map(), new Set())).toBe('codex[]');
  });
});

describe('conversas', () => {
  it('convTitle: vazio vira "Conversa nova"', () => {
    expect(convTitle(conv({ title: 'Meu assunto' }))).toBe('Meu assunto');
    expect(convTitle(conv({ title: '  ' }))).toMatch(/Conversa nova/);
  });
  it('convLine: uma linha, cortada, e texto de sem mensagens', () => {
    expect(convLine(conv({ lastText: 'oi\n  tudo   bem' }))).toBe('oi tudo bem');
    expect(convLine(conv({ lastText: '', messages: 0 }))).toMatch(/Sem mensagens/);
    const long = convLine(conv({ lastText: 'y'.repeat(300) }));
    expect(long).toHaveLength(90);
    expect(long.endsWith('…')).toBe(true);
  });
  it('parseOpenConv: só contato conhecido + uuid; o resto é lixo', () => {
    const id = '123e4567-e89b-12d3-a456-426614174000';
    expect(parseOpenConv(JSON.stringify({ id: 'codex', conv: id }))).toEqual({ id: 'codex', conv: id });
    expect(parseOpenConv(JSON.stringify({ id: 'outro', conv: id }))).toBeNull();
    expect(parseOpenConv(JSON.stringify({ id: 'codex', conv: '../x' }))).toBeNull();
    expect(parseOpenConv('{ruim')).toBeNull();
    expect(parseOpenConv(null)).toBeNull();
    expect(parseOpenConv('7')).toBeNull();
  });
  it('nextConv: a mais recente que não é a apagada', () => {
    const list = [conv({ id: 'a' }), conv({ id: 'b' })];
    expect(nextConv(list, 'a')).toBe('b');
    expect(nextConv(list, 'zzz')).toBe('a');
    expect(nextConv([conv({ id: 'a' })], 'a')).toBeNull();
    expect(nextConv([], 'a')).toBeNull();
  });
});

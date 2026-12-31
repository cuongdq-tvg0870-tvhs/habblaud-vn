import { describe, expect, it } from 'vitest';
import { EMPTY_EXTERNAL_USAGE, type ExternalUsage } from '../../../shared/external-usage';
import { codexTokenSplit, codexUsageRows, parseExternalUsage } from './external-usage';

const ext: ExternalUsage = { codex: { apiTokens: 1500, apiCalls: 2, chatTokens: 250, chatCalls: 1 } };

describe('parseExternalUsage', () => {
  it('lê o corpo, campo faltando ou ruim = 0, não-objeto = null', () => {
    expect(parseExternalUsage(ext)).toEqual(ext);
    expect(parseExternalUsage({})).toEqual(EMPTY_EXTERNAL_USAGE);
    expect(parseExternalUsage({ codex: { apiTokens: -1, apiCalls: 'x', chatTokens: 2.9 }, outro: 5 })).toEqual({ codex: { apiTokens: 0, apiCalls: 0, chatTokens: 2, chatCalls: 0 } });
    for (const v of [null, 5, 'x', [], undefined]) expect(parseExternalUsage(v)).toBeNull();
  });
});

describe('codexTokenSplit', () => {
  it('soma CLI + API + Chat', () => {
    expect(codexTokenSplit({ in: 1000, out: 500 }, ext)).toEqual({ total: 3250, cli: 1500, api: 1500, chat: 250 });
  });
  it('só uma fonte respondeu', () => {
    expect(codexTokenSplit({ in: 10, out: 5 }, null)).toEqual({ total: 15, cli: 15, api: 0, chat: 0 });
    expect(codexTokenSplit(null, ext)).toEqual({ total: 1750, cli: 0, api: 1500, chat: 250 });
    expect(codexTokenSplit(null, null)).toBeNull();
  });
});

describe('codexUsageRows', () => {
  it('uma linha por origem, com as chamadas', () => {
    const rows = codexUsageRows({ in: 1000, out: 500 }, ext);
    expect(rows.map(([k]) => k)).toEqual(['Tokens hoje', 'Sessões do CLI', 'Agentes (API)', 'Chat']);
    expect(rows[2][1]).toContain('2 chamadas');
    expect(rows[3][1]).toContain('1 chamada');
    expect(rows[3][1]).not.toContain('1 chamadas');
  });
  it('sem CLI ou sem externo, some a linha daquela origem; sem nada, vazio', () => {
    expect(codexUsageRows(null, ext).map(([k]) => k)).toEqual(['Tokens hoje', 'Agentes (API)', 'Chat']);
    expect(codexUsageRows({ in: 1, out: 1 }, null).map(([k]) => k)).toEqual(['Tokens hoje', 'Sessões do CLI']);
    expect(codexUsageRows(null, null)).toEqual([]);
  });
});

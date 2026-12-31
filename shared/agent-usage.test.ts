import { describe, expect, it } from 'vitest';
import { isHeavy, sortAgentRows, type AgentUsageRow } from './agent-usage';

const row = (key: string, total: number, calls = 1, share = 0): AgentUsageRow => ({ key, label: key, calls, tokensIn: 0, cacheRead: 0, tokensOut: 0, total, ms: 0, share, avgPerCall: total / calls });

describe('agent-usage', () => {
  it('ordena por tokens decrescente por padrão e por nome crescente', () => {
    const rows = [row('b', 5), row('a', 5), row('c', 9)];
    expect(sortAgentRows(rows).map((r) => r.key)).toEqual(['c', 'a', 'b']);
    expect(sortAgentRows(rows, 'label').map((r) => r.key)).toEqual(['a', 'b', 'c']);
    expect(sortAgentRows(rows, 'total', false).map((r) => r.key)).toEqual(['a', 'b', 'c']);
    expect(rows[0].key).toBe('b');
  });
  it('alerta só acima de 40% e com mais de um agente', () => {
    expect(isHeavy({ share: 41 }, 2)).toBe(true);
    expect(isHeavy({ share: 40 }, 2)).toBe(false);
    expect(isHeavy({ share: 100 }, 1)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { countAgentLog, emptyLedger, logStampToMs, parseLedger, recordChat, sumChat, todayRange, LEDGER_RETENTION_DAYS } from './external-usage';
import { dayStart } from './daystats';

const SAIGON = 'Asia/Saigon';
const DAY = (tz: string, key: string) => ({ from: dayStart(key, tz), to: dayStart(key.replace(/\d+$/, (d) => String(Number(d) + 1).padStart(2, '0')), tz) });

describe('logStampToMs', () => {
  it('hora do log é local do host (logTz)', () => {
    expect(logStampToMs('2026-12-06T00:00:00', SAIGON)).toBe(Date.UTC(2026, 11, 5, 17, 0, 0));
    expect(logStampToMs('2026-12-06T00:00:00', 'UTC')).toBe(Date.UTC(2026, 11, 6));
    expect(logStampToMs('2026-12-06T23:59:59', 'UTC')).toBe(Date.UTC(2026, 11, 6, 23, 59, 59));
  });
  it('rejeita hora impossível ou fora do formato', () => {
    for (const s of ['', 'x', '2026-12-06 00:44:55', '2026-13-06T00:00:00', '2026-02-30T00:00:00', '2026-12-06T24:00:00', '2026-12-06T00:60:00', '2026-12-06T00:44:55Z']) expect(logStampToMs(s, 'UTC'), s).toBeNull();
  });
});

describe('countAgentLog', () => {
  const { from, to } = DAY(SAIGON, '2026-12-06');
  const log = [
    '2026-12-05T21:58:06\tread-only\t/tmp/x\t3122', // ontem
    '2026-12-06T00:44:55\tread-only\t/tmp/x\t1000',
    '2026-12-06T10:00:00\tworkspace-write\t/tmp/y\t2500',
    '2026-12-06T11:00:00\tread-only\t/tmp/x\tUNAVAILABLE:429',
    '2026-12-06T12:00:00\tread-only\t/tmp/x\t', // sem token
    '2026-12-06T13:00:00\tread-only\t/tmp/x', // CLI antigo: 3 colunas
    '2026-12-06T14:00:00\tread-only\t/tmp/x\tabc',
    'lixo sem tab',
    '2026-12-06T15:00:00',
    '\tx\ty\t5',
    '2026-12-06T16:00:00\tread-only\t/tmp/x\t99999999999', // absurdo
    '2026-12-06T17:00:00\tUNAVAILABLE:rede',
    '2026-12-07T00:00:00\tread-only\t/tmp/x\t777', // amanhã (exclusivo)
  ].join('\n');
  it('soma só hoje, ignora quebradas e UNAVAILABLE; linha antiga conta chamada com 0 token', () => {
    // contam: 00:44:55, 10:00, 12:00 (sem token), 13:00 (3 col), 14:00 (abc), 16:00 (absurdo, 0 token)
    expect(countAgentLog(log, from, to, SAIGON)).toEqual({ calls: 6, tokens: 3500 });
  });
  it('limites: início inclusivo, fim exclusivo; CRLF', () => {
    expect(countAgentLog('2026-12-06T00:00:00\tm\tp\t5\r\n2026-12-07T00:00:00\tm\tp\t7\r\n', from, to, SAIGON)).toEqual({ calls: 1, tokens: 5 });
  });
  it('passa da meia-noite: o mesmo log em outro fuso do cliente muda o "hoje"', () => {
    const text = '2026-12-05T23:30:00\tm\tp\t100\n2026-12-06T00:30:00\tm\tp\t200\n';
    // host em Saigon (UTC+7); cliente em UTC: "hoje" 05/12 UTC = 05/12 07:00..06/12 07:00 Saigon -> as duas linhas
    const utc = DAY('UTC', '2026-12-05');
    expect(countAgentLog(text, utc.from, utc.to, SAIGON)).toEqual({ calls: 2, tokens: 300 });
    // cliente em Saigon, 06/12: só a segunda
    expect(countAgentLog(text, from, to, SAIGON)).toEqual({ calls: 1, tokens: 200 });
    // cliente em Los_Angeles, 05/12 (UTC-8): 05/12 08:00Z..06/12 08:00Z -> as duas
    const la = DAY('America/Los_Angeles', '2026-12-05');
    expect(countAgentLog(text, la.from, la.to, SAIGON).calls).toBe(2);
    // LA 04/12: nenhuma
    const la4 = DAY('America/Los_Angeles', '2026-12-04');
    expect(countAgentLog(text, la4.from, la4.to, SAIGON).calls).toBe(0);
  });
  it('texto vazio', () => {
    expect(countAgentLog('', from, to, SAIGON)).toEqual({ calls: 0, tokens: 0 });
  });
});

describe('diário do Chat', () => {
  it('recordChat soma por hora, descarta passado da retenção', () => {
    const l = emptyLedger();
    const t0 = Date.UTC(2026, 11, 6, 3, 10);
    recordChat(l, 120, t0);
    recordChat(l, 30, t0 + 60_000);
    recordChat(l, Number.NaN, t0);
    expect(sumChat(l, t0 - 3_600_000, t0 + 3_600_000)).toEqual({ codexTokens: 150, codexCalls: 3 });
    recordChat(l, 0, t0 + (LEDGER_RETENTION_DAYS + 1) * 86_400_000);
    expect(Object.keys(l.hours)).toHaveLength(1);
  });
  it('sumChat fecha o dia do fuso do cliente', () => {
    const l = emptyLedger();
    recordChat(l, 10, Date.UTC(2026, 11, 5, 16, 30)); // 05/12 23:30 Saigon
    recordChat(l, 20, Date.UTC(2026, 11, 5, 17, 30)); // 06/12 00:30 Saigon
    const r = todayRange(Date.UTC(2026, 11, 6, 5, 0), SAIGON);
    expect(r.day).toBe('2026-12-06');
    expect(sumChat(l, r.from, r.to).codexTokens).toBe(20);
  });
  it('parseLedger descarta lixo', () => {
    expect(parseLedger(null)).toEqual({ hours: {} });
    expect(parseLedger({ hours: { x: {}, '3600000': { codexTokens: -5, codexCalls: 2, outro: 9 } } })).toEqual({ hours: { '3600000': { codexTokens: 0, codexCalls: 2 } } });
  });
});

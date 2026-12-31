import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EMPTY_EXTERNAL_USAGE } from '../../shared/external-usage';
import { AssistantService, replyTokens, type AssistantDef } from './service';
import { ChatUsageLedger, ExternalUsageService } from './usage';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'hab-usage-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const NOW = Date.UTC(2026, 11, 6, 5, 0); // 06/12 12:00 Saigon
const SAIGON = 'Asia/Saigon';

function logs(): string {
  const d = tmp();
  writeFileSync(join(d, 'codex-api.log'), '2026-12-05T21:58:06\tread-only\t/x\t3122\n2026-12-06T00:44:55\tread-only\t/x\t1000\n2026-12-06T09:00:00\tworkspace-write\t/x\t500\n2026-12-06T09:30:00\tread-only\t/x\tUNAVAILABLE:429\n');
  // um arquivo com outro nome nunca é lido
  writeFileSync(join(d, 'segredo.log'), '2026-12-06T03:00:00\tok\t5s\t10 ký tự\n');
  return d;
}

describe('ExternalUsageService', () => {
  it('logs + diário do Chat, no "hoje" do fuso da página', () => {
    const ledger = new ChatUsageLedger(null, () => NOW - 60_000);
    ledger.record(250);
    const svc = new ExternalUsageService({ logsDir: logs(), ledger, now: () => NOW, logTz: SAIGON });
    expect(svc.today(SAIGON)).toEqual({
      codex: { apiTokens: 1500, apiCalls: 2, chatTokens: 250, chatCalls: 1 },
    });
  });
  it('sem pasta, pasta vazia ou arquivo faltando = zeros, sem erro', () => {
    const ledger = new ChatUsageLedger(null, () => NOW);
    expect(new ExternalUsageService({ ledger, now: () => NOW }).today('UTC')).toEqual(EMPTY_EXTERNAL_USAGE);
    expect(new ExternalUsageService({ logsDir: tmp(), ledger, now: () => NOW }).today('UTC')).toEqual(EMPTY_EXTERNAL_USAGE);
    expect(new ExternalUsageService({ logsDir: join(tmp(), 'nao-existe'), ledger, now: () => NOW }).today('UTC')).toEqual(EMPTY_EXTERNAL_USAGE);
  });
  it('cache de 15 s e invalidate()', () => {
    let now = NOW;
    const ledger = new ChatUsageLedger(null, () => now);
    const svc = new ExternalUsageService({ ledger, now: () => now, logTz: SAIGON });
    expect(svc.today(SAIGON).codex.chatCalls).toBe(0);
    ledger.record(5);
    expect(svc.today(SAIGON).codex.chatCalls).toBe(0);
    svc.invalidate();
    expect(svc.today(SAIGON).codex.chatCalls).toBe(1);
    now += 20_000;
    expect(svc.today(SAIGON).codex.chatCalls).toBe(1);
  });
  it('lê só o fim de um log enorme', () => {
    const d = tmp();
    const old = '2026-01-01T00:00:00\tm\tp\t1\n'.repeat(120_000); // > 2 MB
    writeFileSync(join(d, 'codex-api.log'), old + '2026-12-06T09:00:00\tm\tp\t42\n');
    const svc = new ExternalUsageService({ logsDir: d, ledger: new ChatUsageLedger(null), now: () => NOW, logTz: SAIGON });
    expect(svc.today(SAIGON).codex).toMatchObject({ apiTokens: 42, apiCalls: 1 });
  });
});

describe('ChatUsageLedger', () => {
  it('grava em disco (atômico) e uma nova instância lê de volta', () => {
    const file = join(tmp(), 'assistants', 'usage.json');
    new ChatUsageLedger(file, () => NOW).record(77);
    expect(JSON.parse(readFileSync(file, 'utf8')).hours).toBeTruthy();
    expect(new ChatUsageLedger(file, () => NOW).sum(NOW - 3_600_000, NOW + 3_600_000)).toEqual({ codexTokens: 77, codexCalls: 1 });
  });
  it('arquivo corrompido = diário vazio', () => {
    const d = tmp();
    mkdirSync(d, { recursive: true });
    const file = join(d, 'usage.json');
    writeFileSync(file, '{nao json');
    expect(new ChatUsageLedger(file, () => NOW).sum(0, NOW * 2)).toEqual({ codexTokens: 0, codexCalls: 0 });
  });
});

describe('AssistantService registra o uso do Chat', () => {
  const DEF: AssistantDef = { id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'm', url: 'http://codex.test', key: 'k', timeoutMs: 1000 };
  const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('replyTokens', () => {
    expect(replyTokens({ usage: { total_tokens: 321 } })).toBe(321);
    expect(replyTokens({ usage: { total_tokens: 'x' } })).toBe(0);
    expect(replyTokens({})).toBe(0);
    expect(replyTokens(null)).toBe(0);
  });
  it('sucesso soma tokens e chamada; falha não soma nada', async () => {
    const ledger = new ChatUsageLedger(null, () => NOW);
    let calls = 0;
    let invalidated = 0;
    const f = (async () => (++calls === 1 ? resp({ choices: [{ message: { content: 'oi' } }], usage: { total_tokens: 90 } }) : resp({}, 429))) as unknown as typeof fetch;
    const svc = new AssistantService([DEF], { dir: tmp(), fetch: f, usage: ledger, onUsage: () => invalidated++ });
    await svc.send('codex', 'a');
    await svc.send('codex', 'b');
    expect(ledger.sum(NOW - 3_600_000, NOW + 3_600_000)).toEqual({ codexTokens: 90, codexCalls: 1 });
    expect(invalidated).toBe(1);
  });
  it('resposta sem usage = chamada com 0 token', async () => {
    const ledger = new ChatUsageLedger(null, () => NOW);
    const f = (async () => resp({ choices: [{ message: { content: 'oi' } }] })) as unknown as typeof fetch;
    await new AssistantService([DEF], { dir: tmp(), fetch: f, usage: ledger }).send('codex', 'a');
    expect(ledger.sum(NOW - 3_600_000, NOW + 3_600_000)).toEqual({ codexTokens: 0, codexCalls: 1 });
  });
});

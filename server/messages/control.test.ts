import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkControl, createControlRunner, findJobOnDisk, resumeArgs, shortId, stopArgs, type Exec } from './control';

const SID = '542caf0b-1fd5-473b-88b1-a6494e118d7b';
const base = { id: 'm1', sessionId: SID, cwd: '/Users/x/proj' };

describe('checkControl', () => {
  it('aceita pedido válido', () => {
    expect(checkControl({ ...base, model: 'sonnet', effort: 'high' })).toEqual({ ...base, model: 'sonnet', effort: 'high' });
    expect(checkControl({ ...base, effort: 'max' })).toEqual({ ...base, effort: 'max' });
  });
  it('recusa id/sessão/pasta/modelo/esforço inválidos e pedido vazio', () => {
    for (const bad of [
      null,
      {},
      { ...base, id: '' },
      { ...base, sessionId: 'abc' },
      { ...base, sessionId: `${SID} --x` },
      { ...base, cwd: 'relativo' },
      { ...base, cwd: '' },
      { ...base, model: '--bg', effort: 'low' },
      { ...base, model: 'sonnet x' },
      { ...base, effort: 'ultra' },
      { ...base },
    ]) {
      expect('error' in checkControl(bad), JSON.stringify(bad)).toBe(true);
    }
  });
});

describe('argumentos do claude (mapa, sem shell)', () => {
  it('stop usa o id curto', () => {
    expect(shortId(SID)).toBe('542caf0b');
    expect(stopArgs({ sessionId: SID })).toEqual(['stop', '542caf0b']);
  });
  it('resume põe --model/--effort só quando pedidos', () => {
    expect(resumeArgs({ ...base, model: 'sonnet', effort: 'high' })).toEqual(['--bg', '--resume', SID, '--model', 'sonnet', '--effort', 'high']);
    expect(resumeArgs({ ...base, effort: 'low' })).toEqual(['--bg', '--resume', SID, '--effort', 'low']);
    expect(resumeArgs({ ...base, model: 'opus' }, true)).toEqual(['--bg', '--resume', SID, '--fork-session', '--model', 'opus']);
  });
});

function fakeExec(script: Array<{ code: number; out?: string; err?: string }>) {
  const calls: Array<{ args: string[]; cwd: string }> = [];
  const exec: Exec = async (_bin, args, cwd) => {
    calls.push({ args, cwd });
    const r = script.shift() ?? { code: 0 };
    return { code: r.code, out: r.out ?? '', err: r.err ?? '' };
  };
  return { exec, calls };
}
const noSleep = async () => {};

const NEW = '8208c154-e873-4039-9057-bc1205b05b50';
const noJob = () => undefined;
const newJob = () => ({ short: '8208c154', sessionId: NEW });

describe('createControlRunner (mock: nunca roda o claude de verdade)', () => {
  it('stop + resume na pasta; o job novo vira sessionShort/sessionId e a antiga sai da lista', async () => {
    const f = fakeExec([{ code: 0 }, { code: 0, out: 'backgrounded · 8208c154 · nome' }, { code: 0 }]);
    const r = await createControlRunner('claude', f.exec, noSleep, newJob)({ ...base, model: 'sonnet', effort: 'high' });
    expect(r).toEqual({ ok: true, forked: true, sessionShort: '8208c154', sessionId: NEW });
    expect(f.calls).toEqual([
      { args: ['stop', '542caf0b'], cwd: base.cwd },
      { args: ['--bg', '--resume', SID, '--model', 'sonnet', '--effort', 'high'], cwd: base.cwd },
      { args: ['rm', '542caf0b'], cwd: base.cwd },
    ]);
  });
  it('sem id impresso e sem job achado: sem cópia detectada (não inventa id)', async () => {
    const f = fakeExec([{ code: 0 }, { code: 0 }]);
    expect(await createControlRunner('claude', f.exec, noSleep, noJob)({ ...base, model: 'haiku' })).toEqual({ ok: true, forked: false });
  });
  it('falha do stop não aborta (sessão já parada)', async () => {
    const f = fakeExec([{ code: 1, err: 'not running' }, { code: 0 }, { code: 0 }]);
    expect(await createControlRunner('claude', f.exec, noSleep, newJob)({ ...base, model: 'haiku' })).toMatchObject({ ok: true, forked: true, sessionShort: '8208c154' });
  });
  it('só o id impresso (job ainda não apareceu): devolve o curto, sem id completo', async () => {
    const f = fakeExec([{ code: 0 }, { code: 0, out: 'backgrounded · aaaa1111 · nome' }, { code: 0 }]);
    expect(await createControlRunner('claude', f.exec, noSleep, noJob)({ ...base, model: 'opus' })).toEqual({ ok: true, forked: true, sessionShort: 'aaaa1111' });
  });
  it('resume falhou: tenta --fork-session; stop falhou + resume falhou = erro sem fork', async () => {
    const f = fakeExec([{ code: 0 }, { code: 1, err: 'boom' }, { code: 0, out: 'backgrounded · bbbb2222' }, { code: 0 }]);
    expect(await createControlRunner('claude', f.exec, noSleep, noJob)({ ...base, model: 'opus' })).toMatchObject({ ok: true, forked: true, sessionShort: 'bbbb2222' });
    expect(f.calls[2].args).toContain('--fork-session');
    const g = fakeExec([{ code: 0 }, { code: 1, err: 'boom' }, { code: 1, err: 'ruim\noutra' }]);
    expect(await createControlRunner('claude', g.exec, noSleep, noJob)({ ...base, model: 'opus' })).toEqual({ ok: false, error: 'ruim' });
    const h = fakeExec([{ code: 1, err: 'não parou' }, { code: 1, err: 'boom' }]);
    expect(await createControlRunner('claude', h.exec, noSleep, noJob)({ ...base, model: 'opus' })).toEqual({ ok: false, error: 'não parou' });
    expect(h.calls).toHaveLength(2);
  });
});

describe('findJobOnDisk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobs-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const job = (short: string, sessionId: string, over: Record<string, unknown> = {}) => {
    mkdirSync(join(dir, short));
    writeFileSync(join(dir, short, 'state.json'), JSON.stringify({ sessionId, cwd: base.cwd, createdAt: new Date(10_000).toISOString(), respawnFlags: ['--model', 'haiku'], ...over }));
  };
  job('542caf0b', SID);
  job('8208c154', NEW);
  job('cccc3333', 'cccc3333-e873-4039-9057-bc1205b05b50', { cwd: '/outra' });
  job('dddd4444', 'dddd4444-e873-4039-9057-bc1205b05b50', { respawnFlags: ['--model', 'opus'] });
  job('eeee5555', 'eeee5555-e873-4039-9057-bc1205b05b50', { createdAt: new Date(1_000).toISOString() });
  const req = { ...base, model: 'haiku' };

  it('pelo id impresso, ou varrendo: mesma pasta, flags do pedido, criado depois do resume, id diferente', () => {
    expect(findJobOnDisk(req, '8208c154', 10_000, dir)).toEqual({ short: '8208c154', sessionId: NEW });
    expect(findJobOnDisk(req, undefined, 10_000, dir)).toEqual({ short: '8208c154', sessionId: NEW });
    expect(findJobOnDisk(req, '542caf0b', 10_000, dir)).toEqual({ short: '8208c154', sessionId: NEW });
    expect(findJobOnDisk({ ...req, model: 'sonnet' }, undefined, 10_000, dir)).toBeUndefined();
    expect(findJobOnDisk(req, undefined, 60_000, dir)).toBeUndefined();
    expect(findJobOnDisk(req, undefined, 10_000, join(dir, 'nao-existe'))).toBeUndefined();
  });
});

import { appendFileSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../test/fixtures';
import { AgentUsageService } from './agent-usage';

const MIN = 60_000;
const H = 60 * MIN;
/** 08/10/2026 10:00 UTC. */
const T0 = Date.UTC(2026, 9, 8, 10);

function msg(at: number, id: string, model: string, u: { i?: number; cr?: number; cc?: number; o?: number }): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    message: { id, model, role: 'assistant', content: [], usage: { input_tokens: u.i ?? 0, cache_read_input_tokens: u.cr ?? 0, cache_creation_input_tokens: u.cc ?? 0, output_tokens: u.o ?? 0 } },
  });
}

function setup() {
  const t = tempDir();
  const acc = join(t.dir, 'acc');
  const proj = join(acc, 'projects', '-p-loja');
  const subs = join(proj, 'sess1', 'subagents');
  mkdirSync(subs, { recursive: true });
  const touch = (p: string, at: number) => utimesSync(p, at / 1000, at / 1000);
  const main = join(proj, 'sess1.jsonl');
  writeFileSync(
    main,
    [
      msg(T0, 'm1', 'claude-opus-5-5', { i: 100, cr: 1000, o: 50 }),
      // linhas repetidas da mesma mensagem: só o acréscimo conta
      msg(T0 + MIN, 'm1', 'claude-opus-5-5', { i: 100, cr: 1000, o: 80 }),
      msg(T0 + 2 * MIN, 'm2', 'claude-opus-5-5', { cc: 200, o: 20 }),
      'lixo que não é json',
      msg(T0 + 3 * H, 'm3', 'claude-opus-5-5', { o: 10 }),
    ].join('\n') + '\n',
  );
  touch(main, T0 + 3 * H);
  const sub = (id: string, type: string | null, lines: string[]) => {
    writeFileSync(join(subs, `agent-${id}.jsonl`), lines.join('\n') + '\n');
    if (type) writeFileSync(join(subs, `agent-${id}.meta.json`), JSON.stringify({ agentType: type }));
    touch(join(subs, `agent-${id}.jsonl`), T0 + 3 * H);
  };
  sub('a1', 'coder', [msg(T0 + 5 * MIN, 's1', 'claude-sonnet-5-5', { i: 300, o: 100 }), msg(T0 + 8 * MIN, 's2', 'claude-sonnet-5-5', { i: 200, o: 100 })]);
  sub('a2', 'junior-dev', [msg(T0 + 6 * MIN, 'j1', 'claude-haiku-5', { i: 10, o: 5 })]);
  return { ...t, acc, main, subs };
}

const svc = (acc: string, now = T0 + 4 * H, declared: string[] = ['coder', 'planner', 'reviewer']) =>
  new AgentUsageService({
    dirs: () => [acc],
    labelOf: (k) => (k === 'lead' ? 'Project Lead' : k === 'coder' ? 'Dev' : k),
    declared: () => declared,
    now: () => now,
  });

describe('AgentUsageService', () => {
  it('agrupa tokens por agente: sessão principal + 2 subagentes, % e média', async () => {
    const s = setup();
    try {
      const r = await svc(s.acc).query('2026-10-08', 'UTC', 1);
      const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
      expect(r.rows.map((x) => x.key)).toEqual(['lead', 'coder', 'junior-dev']);
      // lead: m1 (100+1000+80) + m2 (200+20) + m3 (10) = 1410; mensagem repetida não duplica
      expect(by.lead).toMatchObject({ label: 'Project Lead', calls: 1, tokensIn: 300, cacheRead: 1000, tokensOut: 110, total: 1410, model: 'claude-opus-5-5' });
      expect(by.coder).toMatchObject({ label: 'Dev', calls: 1, total: 700, model: 'claude-sonnet-5-5', avgPerCall: 700, ms: 3 * MIN });
      expect(by['junior-dev'].total).toBe(15);
      expect(r.total).toBe(1410 + 700 + 15);
      expect(by.lead.share).toBeCloseTo(66.4, 1);
      // intervalos > 5 min não contam como tempo ativo (m2 -> m3 tem 3 h)
      expect(by.lead.ms).toBe(2 * MIN);
      expect(r.truncated).toBe(false);
    } finally {
      s.cleanup();
    }
  });

  it('lista agentes declarados com 0 chamadas', async () => {
    const s = setup();
    try {
      const r = await svc(s.acc).query('2026-10-08', 'UTC', 1);
      expect(r.unused.map((u) => u.key)).toEqual(['planner', 'reviewer']);
    } finally {
      s.cleanup();
    }
  });

  it('respeita o período: outro dia fica vazio e 7 dias inclui o dia anterior', async () => {
    const s = setup();
    try {
      const sv = svc(s.acc);
      const other = await sv.query('2026-10-07', 'UTC', 1);
      expect(other.rows).toEqual([]);
      expect(other.unused).toHaveLength(3);
      const week = await sv.query('2026-10-09', 'UTC', 7);
      expect(week.total).toBe(1410 + 700 + 15);
      const next = await sv.query('2026-10-09', 'UTC', 1);
      expect(next.rows).toEqual([]);
    } finally {
      s.cleanup();
    }
  });

  it('lê só o que cresceu e usa o fuso na janela do dia', async () => {
    const s = setup();
    try {
      let now = T0 + 4 * H;
      const sv = new AgentUsageService({ dirs: () => [s.acc], labelOf: (k) => k, declared: () => [], now: () => now });
      expect((await sv.query('2026-10-08', 'UTC', 1)).total).toBe(1410 + 700 + 15);
      appendFileSync(s.main, msg(T0 + 3 * H + MIN, 'm4', 'claude-opus-5-5', { o: 1000 }) + '\n');
      utimesSync(s.main, (T0 + 4 * H) / 1000, (T0 + 4 * H) / 1000);
      now += 5 * 60_000; // passa o cache de 15 s e a listagem de 20 s
      const r = await sv.query('2026-10-08', 'UTC', 1);
      expect(r.rows.find((x) => x.key === 'lead')!.total).toBe(1410 + 1000);
    } finally {
      s.cleanup();
    }
  });

  it('subagente sem meta vira "subagent"; sem contas devolve vazio sem erro', async () => {
    const s = setup();
    try {
      writeFileSync(join(s.subs, 'agent-zz.jsonl'), msg(T0 + 9 * MIN, 'z1', 'claude-haiku-5', { o: 1 }) + '\n');
      utimesSync(join(s.subs, 'agent-zz.jsonl'), (T0 + 3 * H) / 1000, (T0 + 3 * H) / 1000);
      const r = await svc(s.acc).query('2026-10-08', 'UTC', 1);
      expect(r.rows.some((x) => x.key === 'subagent')).toBe(true);
      const none = await new AgentUsageService({ dirs: () => [join(s.dir, 'nao-existe')], labelOf: (k) => k, declared: () => [], now: () => T0 }).query('2026-10-08', 'UTC', 1);
      expect(none.rows).toEqual([]);
      expect(none.total).toBe(0);
    } finally {
      s.cleanup();
    }
  });
});

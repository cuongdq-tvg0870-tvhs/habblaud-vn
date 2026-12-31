import { describe, expect, it } from 'vitest';
import { setQuiet } from '../log';
import { NameStore } from './names';
import { DAY_MS, HOUR_MS, OfficeLayout, parseOfficeConfig } from './office-config';
import { Office } from './office';
import { agentNames, characterZone, TASKS_PER_AGENT } from './agents';
import { sessionsOf } from '../../shared/agents-view';

setQuiet(true);

const rooms = [
  { id: 'lead', name: 'Điều phối' },
  { id: 'pm', name: 'PM', match: ['planner*', 'Plan'] },
  { id: 'dev', name: 'Dev', match: ['coder*', 'general-purpose'] },
  { id: 'resort', name: 'Resort' },
  { id: 'layoff', name: 'Layoff' },
];
const raw = {
  agentMode: 'per-agent',
  rooms,
  roomForMain: 'lead',
  defaultRoom: 'dev',
  lifecycle: { resortAfterIdleHours: 6, layoffAfterDays: 15 },
  roles: { 'planner*': 'Planner', Plan: 'Planner', 'coder*': 'Coder', 'general-purpose': 'Trợ lý' },
};
const T0 = 100 * DAY_MS;

function make(cfg: unknown = raw) {
  let clock = T0;
  const names = new NameStore(null);
  const office = new Office({
    names,
    layout: new OfficeLayout(parseOfficeConfig(cfg)),
    version: 't',
    startedAt: clock,
    accounts: () => [],
    sources: () => [],
    accountName: () => undefined,
    now: () => clock,
  });
  const advance = (ms: number) => {
    clock += ms;
    office.tick();
  };
  return { office, names, advance, now: () => clock };
}
const main = (id: string, at: number, status: 'idle' | 'working' | 'waiting' = 'working') => ({
  id,
  sessionId: `s-${id}`,
  cwd: '/x/p',
  account: 'acc',
  role: 'Agente principal',
  startedAt: at,
  status,
});
const sub = (id: string, parentId: string, role: string, at: number) => ({ id, parentId, sessionId: `s-${parentId}`, role, title: `job ${id}`, background: false, startedAt: at });
const chars = (o: Office) => o.commit().snapshot.agents;
const char = (o: Office, key: string) => chars(o).find((a) => a.id === `agent:${key}`);

describe('config: agentMode', () => {
  it('sem a chave, o modo é o de antes; com a chave só vale com salas por papel', () => {
    expect(new OfficeLayout(parseOfficeConfig({ rooms })).perAgent).toBe(false);
    expect(new OfficeLayout(parseOfficeConfig(raw)).perAgent).toBe(true);
    expect(new OfficeLayout(parseOfficeConfig({ agentMode: 'per-agent' })).perAgent).toBe(false);
    expect(new OfficeLayout(parseOfficeConfig(raw)).nameStyle).toBe('agent');
    expect(new OfficeLayout(parseOfficeConfig({ ...raw, nameStyle: 'anime' })).nameStyle).toBe('anime');
  });
});

describe('nomes dos personagens', () => {
  it('nome = rótulo do papel; colisões ficam com (tipo), quem tem o nome do rótulo guarda o nome simples', () => {
    const l = new OfficeLayout(parseOfficeConfig(raw));
    const n = agentNames(l, ['lead', 'planner', 'planner-shopify', 'Plan', 'coder', 'Explore', 'xyz']);
    expect(n.get('lead')).toBe('Lead');
    expect(n.get('planner')).toBe('Planner');
    expect(n.get('Plan')).toBe('Planner (Plan)');
    expect(n.get('planner-shopify')).toBe('Planner (planner-shopify)');
    expect(n.get('coder')).toBe('Coder');
    expect(n.get('Explore')).toBe('Explore');
    expect(n.get('xyz')).toBe('xyz');
  });

  it('nameStyle anime: nome fixo do pool, guardado em names.json sob "agent:<tipo>"', () => {
    const { office, names } = make({ ...raw, nameStyle: 'anime' });
    office.addMain(main('a:1', T0));
    office.addSub(sub('a:1:s1', 'a:1', 'coder', T0));
    const a = char(office, 'coder')!;
    expect(a.name).not.toBe('Coder');
    expect(a.nameIsRole).toBeUndefined();
    expect(names.get('agent:coder')?.name).toBe(a.name);
    expect(char(office, 'coder')!.name).toBe(a.name);
  });
});

describe('Office per-agent: gộp trạng thái và đếm task', () => {
  it('mọi phiên chính = một nhân vật "Lead"; agents chỉ có nhân vật, sessions có phiên thật', () => {
    const { office } = make();
    office.addMain(main('a:1', T0));
    office.addMain(main('a:2', T0, 'idle'));
    const snap = office.commit().snapshot;
    const lead = snap.agents.filter((a) => a.id.startsWith('agent:'));
    expect(lead).toHaveLength(1);
    expect(lead[0]).toMatchObject({ name: 'Lead', roomId: 'role:lead', taskRunning: 1, nameIsRole: true, status: 'working' });
    expect(lead[0].taskList).toHaveLength(2);
    expect(snap.sessions?.map((s) => s.id).sort()).toEqual(['a:1', 'a:2']);
    expect(snap.meta.office?.agentMode).toBe('per-agent');
    // lista gốc cho các nơi theo phiên
    expect(sessionsOf(snap).filter((s) => !s.npc).map((s) => s.id).sort()).toEqual(['a:1', 'a:2']);
  });

  it('subagent cùng loại gộp vào một nhân vật; trạng thái waiting thắng working; idle khi hết task', () => {
    const { office } = make();
    office.addMain(main('a:1', T0, 'idle'));
    office.addSub(sub('s1', 'a:1', 'coder', T0));
    office.addSub(sub('s2', 'a:1', 'coder', T0));
    let c = char(office, 'coder')!;
    expect(c).toMatchObject({ name: 'Coder', roomId: 'role:dev', status: 'working', taskRunning: 2, deliverTo: 'agent:lead' });
    expect(c.taskList!.every((t) => t.callerId === 'a:1')).toBe(true);
    expect(char(office, 'lead')!.status).toBe('idle');
    // một task chờ bạn
    office.setStatus('s2', 'waiting', 'permissão');
    c = char(office, 'coder')!;
    expect(c).toMatchObject({ status: 'waiting', waitingFor: 'permissão', taskRunning: 2 });
    expect(c.taskList!.find((t) => t.id === 's2')).toMatchObject({ status: 'waiting' });
    // hoàn thành cả hai
    office.completeSub('s1');
    office.completeSub('s2');
    c = char(office, 'coder')!;
    expect(c.status).toBe('idle');
    expect(c.taskRunning).toBe(0);
    expect(c.taskList!.every((t) => t.status === 'done')).toBe(true);
  });

  it('task xong vẫn xem được sau khi phiên rời (retire), giới hạn 20 + "+N cũ hơn"', () => {
    const { office, advance } = make();
    office.addMain(main('a:1', T0, 'idle'));
    for (let i = 0; i < 25; i++) {
      office.addSub(sub(`s${i}`, 'a:1', 'coder', T0 + i));
      office.completeSub(`s${i}`, { notify: false });
    }
    advance(60_000); // sai thời gian ân hạn: các sub rời Office, sang lịch sử
    expect(office.has('s0')).toBe(false);
    const c = char(office, 'coder')!;
    expect(c.taskList).toHaveLength(TASKS_PER_AGENT);
    expect(c.taskMore).toBe(5);
    expect(c.taskToday).toBe(25);
    const snap = office.commit().snapshot;
    expect(snap.sessions!.filter((s) => s.role === 'coder')).toHaveLength(TASKS_PER_AGENT);
    expect(office.detail('s24')?.agent.status).toBe('done');
  });

  it('feed: tên nhân vật + (tiêu đề task); id feed là nhân vật', () => {
    const { office } = make();
    office.addMain(main('a:1', T0, 'idle'));
    office.addSub(sub('s1', 'a:1', 'coder', T0));
    office.addActivity('s1', { id: 'x1', at: T0, kind: 'respond', icon: '🔧', text: 'Edit foo' }, true);
    const f = office.recentFeed(1)[0];
    expect(f.agentName).toBe('Coder (job s1)');
    expect(f.agentId).toBe('agent:coder');
  });

  it('Đại ca giao việc cho nhân vật Lead (toId = id nhân vật)', () => {
    const { office } = make();
    office.addMain(main('a:1', T0, 'idle'));
    office.delegate('a:1', 'Làm việc X');
    const boss = chars(office).find((a) => a.id === 'boss')!;
    expect(boss.activity).toMatchObject({ kind: 'delegate', toId: 'agent:lead', text: expect.stringContaining('Lead') });
  });

  it('quyền gắn vào task: nhân vật waiting, phiên thật có permission', () => {
    const perms = new Map([['a:1', { id: 'p1', tool: 'Bash', summary: 'ls', at: T0 }]]);
    let clock = T0;
    const office = new Office({
      names: new NameStore(null),
      layout: new OfficeLayout(parseOfficeConfig(raw)),
      version: 't',
      startedAt: clock,
      accounts: () => [],
      sources: () => [],
      accountName: () => undefined,
      permissions: () => perms as never,
      now: () => clock,
    });
    office.addMain(main('a:1', T0, 'waiting'));
    const snap = office.commit().snapshot;
    expect(snap.agents.find((a) => a.id === 'agent:lead')!.status).toBe('waiting');
    expect(snap.sessions!.find((s) => s.id === 'a:1')?.permission).toBeDefined();
  });
});

describe('Office per-agent: vòng đời theo nhân vật', () => {
  it('không có task chạy quá 6h → resort; task mới → về phòng; 15 ngày không dùng → layoff', () => {
    const { office, advance } = make();
    office.addMain(main('a:1', T0, 'idle'));
    office.addSub(sub('s1', 'a:1', 'coder', T0));
    office.completeSub('s1', { notify: false });
    advance(5 * HOUR_MS);
    expect(char(office, 'coder')!.roomId).toBe('role:dev');
    advance(2 * HOUR_MS);
    const c = char(office, 'coder')!;
    expect(c.roomId).toBe('role:resort');
    expect(c.rest?.zone).toBe('resort');
    // task mới: về phòng vai trò
    office.addSub(sub('s2', 'a:1', 'coder', T0 + 8 * HOUR_MS));
    expect(char(office, 'coder')).toMatchObject({ roomId: 'role:dev', status: 'working' });
    expect(char(office, 'coder')!.rest).toBeUndefined();
    office.completeSub('s2', { notify: false });
    advance(16 * DAY_MS);
    expect(char(office, 'coder')).toMatchObject({ roomId: 'role:layoff', rest: { zone: 'layoff' } });
  });

  it('lần dùng cuối nạp lúc boot giữ nhân vật (không cần task trong bộ nhớ)', () => {
    const { office, now } = make();
    office.noteAgentUse('ux-auditor', now() - 20 * DAY_MS);
    office.noteAgentUse('reviewer', now() - 2 * HOUR_MS);
    expect(char(office, 'ux-auditor')).toMatchObject({ roomId: 'role:layoff', taskList: [] });
    expect(char(office, 'reviewer')!.roomId).toBe('role:dev'); // defaultRoom, chưa quá 6h
    expect(char(office, 'ux-auditor')!.name).toBe('ux-auditor');
  });

  it('characterZone thuần', () => {
    const l = new OfficeLayout(parseOfficeConfig(raw));
    expect(characterZone(l, 1, T0 - 99 * DAY_MS, T0)).toBeNull();
    expect(characterZone(l, 0, T0 - 7 * HOUR_MS, T0)).toBe('resort');
    expect(characterZone(l, 0, T0 - 16 * DAY_MS, T0)).toBe('layoff');
  });
});

describe('không có agentMode: giữ nguyên', () => {
  it('mỗi phiên một nhân vật, không có sessions', () => {
    const { office } = make({ ...raw, agentMode: undefined });
    office.addMain(main('a:1', T0));
    office.addMain(main('a:2', T0));
    const snap = office.commit().snapshot;
    expect(snap.agents.filter((a) => !a.npc && a.kind === 'main')).toHaveLength(2);
    expect(snap.sessions).toBeUndefined();
  });
});

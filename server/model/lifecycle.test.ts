import { describe, expect, it } from 'vitest';
import { setQuiet } from '../log';
import { NameStore } from './names';
import { DAY_MS, HOUR_MS, LIFECYCLE_DEFAULTS, OfficeLayout, parseOfficeConfig, restZoneOf } from './office-config';
import { DONE_GRACE_MS, OFFLINE_GRACE_MS, Office } from './office';

setQuiet(true);

const rooms = [
  { id: 'lead', name: 'Lead' },
  { id: 'dev', name: 'Dev', match: ['coder*'] },
  { id: 'resort', name: 'Khu nghỉ dưỡng 🏖' },
  { id: 'layoff', name: 'Khu Layoff 📦' },
];
const raw = { rooms, roomForMain: 'lead', defaultRoom: 'dev', lifecycle: { resortMax: 2, layoffMax: 1 } };
const T0 = 100 * DAY_MS;

function make(cfg: unknown = raw) {
  let clock = T0;
  const office = new Office({
    names: new NameStore(null),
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
  return { office, advance };
}
const main = (id: string, at: number) => ({ id, sessionId: `s-${id}`, cwd: '/x/p', account: 'acc', role: 'Agente principal', startedAt: at, status: 'idle' as const });
const agent = (o: Office, id: string) => o.commit().snapshot.agents.find((a) => a.id === id);

describe('lifecycle: parse e zona pura', () => {
  it('sem as salas resort/layoff ou sem a chave, fica desligado; com a chave, usa os padrões', () => {
    expect(parseOfficeConfig({ rooms: rooms.slice(0, 2), lifecycle: {} }).lifecycle).toBeNull();
    expect(parseOfficeConfig({ rooms }).lifecycle).toBeNull();
    expect(parseOfficeConfig({ rooms, lifecycle: {} }).lifecycle).toEqual(LIFECYCLE_DEFAULTS);
    expect(parseOfficeConfig({ rooms, lifecycle: { resortMax: -5, layoffAfterDays: 'x' } }).lifecycle).toMatchObject({ resortMax: 0, layoffAfterDays: 15 });
  });

  it('restZoneOf', () => {
    const c = LIFECYCLE_DEFAULTS;
    const base = { kind: 'main' as const, retired: false, idle: true, lastActiveAt: T0 };
    expect(restZoneOf(c, base, T0 + 5 * HOUR_MS)).toBeNull();
    expect(restZoneOf(c, base, T0 + 6 * HOUR_MS)).toBe('resort');
    expect(restZoneOf(c, { ...base, idle: false }, T0 + 7 * HOUR_MS)).toBeNull();
    expect(restZoneOf(c, { ...base, retired: true }, T0 + 1000)).toBe('resort');
    expect(restZoneOf(c, { ...base, retired: true }, T0 + 15 * DAY_MS)).toBe('layoff');
    expect(restZoneOf(c, { ...base, kind: 'sub', retired: true }, T0 + 99 * DAY_MS)).toBe('resort');
    expect(restZoneOf(c, { ...base, kind: 'sub' }, T0 + 99 * DAY_MS)).toBeNull();
  });
});

describe('lifecycle: Office', () => {
  it('principal ocioso há 6h vai ao resort e volta ao trabalhar; só o snapshot muda (list() fica real)', () => {
    const { office, advance } = make();
    office.addMain(main('acc:1', T0));
    expect(agent(office, 'acc:1')!.roomId).toBe('role:lead');
    advance(6 * HOUR_MS);
    const a = agent(office, 'acc:1')!;
    expect(a.roomId).toBe('role:resort');
    expect(a.rest).toMatchObject({ zone: 'resort' });
    expect(office.list()[0].roomId).toBe('role:lead');
    expect(office.recentFeed(5).some((f) => f.activity.text.includes('resort'))).toBe(true);
    office.setStatus('acc:1', 'working');
    const b = agent(office, 'acc:1')!;
    expect(b.roomId).toBe('role:lead');
    expect(b.rest).toBeUndefined();
  });

  it('sessão encerrada, depois da graça, vira personagem do resort e depois do layoff', () => {
    const { office, advance } = make();
    office.addMain(main('acc:1', T0));
    office.closeMain('acc:1');
    advance(OFFLINE_GRACE_MS + 1);
    expect(office.list()).toHaveLength(0);
    let a = agent(office, 'acc:1')!;
    expect(a).toMatchObject({ roomId: 'role:resort', status: 'idle' });
    advance(15 * DAY_MS);
    a = agent(office, 'acc:1')!;
    expect(a.roomId).toBe('role:layoff');
    expect(a.rest?.zone).toBe('layoff');
    expect(office.recentFeed(10).some((f) => f.activity.text.includes('demitido'))).toBe(true);
  });

  it('retomar a mesma sessão tira do resort', () => {
    const { office, advance } = make();
    office.addMain(main('acc:1', T0));
    office.closeMain('acc:1');
    advance(OFFLINE_GRACE_MS + 1);
    expect(office.restCount()).toBe(1);
    office.addMain({ ...main('acc:2', T0), sessionId: 's-acc:1', status: 'working' });
    expect(office.restCount()).toBe(0);
    expect(office.commit().snapshot.agents.filter((a) => a.sessionId === 's-acc:1')).toHaveLength(1);
  });

  it('subagente entregue vai ao resort e some após subagentResortHours (sem layoff)', () => {
    const { office, advance } = make({ rooms, lifecycle: { subagentResortHours: 24 } });
    office.addMain({ ...main('acc:1', T0), status: 'working' });
    office.addSub({ id: 'sub1', parentId: 'acc:1', sessionId: 's', role: 'coder-be', background: false, startedAt: T0 });
    office.completeSub('sub1');
    advance(DONE_GRACE_MS + 1);
    expect(agent(office, 'sub1')).toMatchObject({ roomId: 'role:resort', status: 'idle' });
    expect(agent(office, 'sub1')!.parentId).toBeUndefined();
    advance(23 * HOUR_MS);
    expect(agent(office, 'sub1')?.rest?.zone).toBe('resort');
    advance(2 * HOUR_MS);
    expect(agent(office, 'sub1')).toBeUndefined();
  });

  it('subagente que não entregou some como antes', () => {
    const { office, advance } = make();
    office.addMain({ ...main('acc:1', T0), status: 'working' });
    office.addSub({ id: 'sub1', parentId: 'acc:1', sessionId: 's', role: 'coder-be', background: false, startedAt: T0 });
    office.closeMain('acc:1');
    advance(OFFLINE_GRACE_MS + 1);
    expect(agent(office, 'sub1')).toBeUndefined();
  });

  it('limite por zona: os mais recentes aparecem, o resto fica hidden e a sala mostra +N', () => {
    const { office } = make();
    for (let i = 0; i < 4; i++) {
      expect(office.addRetired({ id: `h:${i}`, account: 'acc', sessionId: `old-${i}`, lastAt: T0 - (i + 1) * HOUR_MS })).toBe(true);
    }
    expect(office.addRetired({ id: 'h:l', account: 'acc', sessionId: 'old-l', lastAt: T0 - 20 * DAY_MS })).toBe(true);
    expect(office.addRetired({ id: 'h:l2', account: 'acc', sessionId: 'old-l2', lastAt: T0 - 21 * DAY_MS })).toBe(true);
    const s = office.commit().snapshot;
    const hidden = (z: string) => s.agents.filter((a) => a.rest?.zone === z && a.rest.hidden).map((a) => a.id);
    expect(s.agents.filter((a) => a.rest?.zone === 'resort')).toHaveLength(4);
    expect(hidden('resort').sort()).toEqual(['h:2', 'h:3']);
    expect(hidden('layoff')).toEqual(['h:l2']);
    expect(s.rooms.find((r) => r.id === 'role:resort')!.more).toBe(2);
    expect(s.rooms.find((r) => r.id === 'role:layoff')!.more).toBe(1);
    expect(office.addRetired({ id: 'h:dup', account: 'acc', sessionId: 'old-0', lastAt: T0 })).toBe(false);
  });

  it('sem lifecycle: comportamento original (remove, sem resort)', () => {
    const { office, advance } = make({ rooms });
    office.addMain(main('acc:1', T0));
    office.closeMain('acc:1');
    advance(OFFLINE_GRACE_MS + 1);
    expect(agent(office, 'acc:1')).toBeUndefined();
    expect(office.addRetired({ id: 'x', account: 'acc', sessionId: 'z', lastAt: T0 })).toBe(false);
  });
});

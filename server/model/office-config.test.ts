import { describe, expect, it } from 'vitest';
import { ROLE_NAME_POOLS } from '../../shared/anime-names';
import { setQuiet } from '../log';
import { touchesOfTool } from '../sources/touch';
import { NameStore } from './names';
import { globMatch, OfficeLayout, parseAgentFrontmatter, parseOfficeConfig } from './office-config';
import { Office } from './office';

setQuiet(true);

const P = '/Users/x/new';
const rawCfg = {
  officeName: 'Dev Office',
  parentDirs: [`${P}/`],
  rooms: [
    { id: 'lead', name: 'Phòng Điều phối' },
    { id: 'pm', name: 'PM Room', match: ['planner*', 'Plan'] },
    { id: 'dev', name: 'Dev Room', match: ['coder*', 'general-purpose'] },
    { id: 'qa', name: 'QA Room', match: ['reviewer*', 'tester*', 'ads-verifier'] },
    { id: 'research', name: 'Research Room', match: ['Explore', 'web-fetch'] },
  ],
  roomForMain: 'lead',
  defaultRoom: 'dev',
  zones: [
    { name: 'Loja', match: ['loja-*', 'painel'] },
    { name: 'Khác', match: ['*'] },
  ],
  roles: { 'planner*': 'Planner', 'coder*': 'Coder', Explore: 'Tìm kiếm' },
};
const layout = new OfficeLayout(parseOfficeConfig(rawCfg));

describe('office.json', () => {
  it('glob sem diferenciar caixa', () => {
    expect(globMatch('loja-*', 'LOJA-api')).toBe(true);
    expect(globMatch('a?c', 'abc')).toBe(true);
    expect(globMatch('loja-*', 'xloja-a')).toBe(false);
    expect(globMatch('a.c', 'abc')).toBe(false);
  });

  it('parse tolerante', () => {
    const c = parseOfficeConfig({ parentDirs: 'x', zones: [{ name: '', match: [] }, 3], roles: { a: 1 }, rooms: [{ id: 'a' }] });
    expect(c).toMatchObject({ parentDirs: [], zones: [], roles: [], rooms: [], leadLabel: 'Lead', boss: null });
    expect(parseOfficeConfig(null).officeName).toBeUndefined();
    expect(parseOfficeConfig(rawCfg).boss).toEqual({ name: 'Đại ca', title: 'Đại ca' });
    expect(parseOfficeConfig({ ...rawCfg, boss: null }).boss).toBeNull();
  });

  it('salas por papel', () => {
    expect(layout.fixedRooms().map((r) => r.id)).toEqual(['role:boss', 'role:lead', 'role:pm', 'role:dev', 'role:qa', 'role:research']);
    expect(layout.mainRoom()).toBe('role:lead');
    expect(layout.subRoom('planner-be')).toBe('role:pm');
    expect(layout.subRoom('Plan')).toBe('role:pm');
    expect(layout.subRoom('coder-fe')).toBe('role:dev');
    expect(layout.subRoom('reviewer')).toBe('role:qa');
    expect(layout.subRoom('Explore')).toBe('role:research');
    expect(layout.subRoom('algo-novo')).toBe('role:dev');
    expect(layout.namePool('role:lead')).toBe(ROLE_NAME_POOLS.lead);
  });

  it('repositório pelas pastas-mãe, worktrees e zona', () => {
    expect(layout.repoOf(`${P}/loja-api/src/a.ts`)).toBe('loja-api');
    expect(layout.repoOf(`${P}/loja-api/.claude/worktrees/x/a.ts`)).toBe('loja-api');
    expect(layout.repoOf(`${P}/loja-api-wt-fix/a.ts`)).toBe('loja-api');
    expect(layout.repoOf(`${P}/CLAUDE.md`)).toBeUndefined();
    expect(layout.repoOf(`${P}/loja-api`, true)).toBe('loja-api');
    expect(layout.repoOf('/other/x/y.ts')).toBeUndefined();
    expect(layout.repoOfCwd(P)).toBeUndefined();
    expect(layout.repoOfCwd('/Users/x')).toBeUndefined();
    expect(layout.repoOfCwd(`${P}/habblaud/.claude/worktrees/w`)).toBe('habblaud');
    expect(layout.repoOfCwd('/other/app')).toBe('app');
    expect(layout.zoneOf('loja-db')).toBe('Loja');
    expect(layout.zoneOf('habblaud')).toBe('Khác');
    expect(layout.zoneOf(undefined)).toBeUndefined();
    expect(layout.roleOf('planner-be')).toBe('Planner');
    expect(layout.roleOf('desconhecido')).toBe('desconhecido');
  });

  it('toques das ferramentas', () => {
    expect(touchesOfTool('Edit', { file_path: '/a/b.ts' })).toEqual([{ path: '/a/b.ts', write: true, dir: false }]);
    expect(touchesOfTool('Read', { file_path: 'rel.ts' })).toEqual([]);
    expect(touchesOfTool('Bash', { command: 'cd /a/repo && ls "/b/c"' }).map((t) => t.path)).toEqual(['/a/repo', '/b/c']);
  });
});

function makeOffice(cfg = layout) {
  let clock = 1_000_000;
  const office = new Office({
    names: new NameStore(null),
    layout: cfg,
    version: 't',
    startedAt: clock,
    accounts: () => [{ id: 'acc', short: 'C', name: 'Conta C', color: '#f08a3c', configDir: '/x', sessions: 0, usageStatus: 'disabled' }],
    sources: () => [],
    accountName: () => undefined,
    now: () => clock,
  });
  return { office, tick: (ms: number) => (clock += ms) };
}
const edit = (path: string) => [{ path, write: true, dir: false }];
const read = (path: string) => [{ path, write: false, dir: false }];
const main = { account: 'acc', role: 'Agente principal', startedAt: 0, status: 'working' as const };

describe('Office com office.json', () => {
  it('salas fixas existem vazias; principal no Lead, subagentes por papel; nomes de anime por papel', () => {
    const { office } = makeOffice();
    let snap = office.commit().snapshot;
    expect(snap.rooms.map((r) => [r.name, r.fixed])).toEqual([
      ['Sala do Đại ca', true], ['Phòng Điều phối', true], ['PM Room', true], ['Dev Room', true], ['QA Room', true], ['Research Room', true],
    ]);
    expect(snap.rooms.map((r) => r.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: `${P}/loja-api`, ...main });
    office.addSub({ id: 's1:a', parentId: 'acc:1', sessionId: 's1', role: 'planner-be', background: false, startedAt: 0 });
    office.addSub({ id: 's1:b', parentId: 'acc:1', sessionId: 's1', role: 'Subagente', background: false, startedAt: 0 });
    snap = office.commit().snapshot;
    const by = (id: string) => snap.agents.find((a) => a.id === id)!;
    expect(by('acc:1')).toMatchObject({ roomId: 'role:lead', roleLabel: 'Lead', repo: 'loja-api', zone: 'Loja' });
    expect(ROLE_NAME_POOLS.lead).toContain(by('acc:1').name);
    expect(by('s1:a')).toMatchObject({ roomId: 'role:pm', roleLabel: 'Planner', repo: 'loja-api' });
    expect(ROLE_NAME_POOLS.pm).toContain(by('s1:a').name);
    expect(by('s1:b').roomId).toBe('role:dev');
    // o dono é um personagem fixo, fora da lista real (Habblaud World etc.)
    expect(by('boss')).toMatchObject({ npc: true, roomId: 'role:boss', name: 'Đại ca' });
    expect(office.list().some((a) => a.id === 'boss')).toBe(false);
    expect(snap.meta.office?.name).toBe('Dev Office');
    expect(office.agentCwd('s1:a')).toBe(`${P}/loja-api`);
  });

  it('as salas fixas não somem quando esvaziam', () => {
    const { office, tick } = makeOffice();
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: P, ...main });
    office.closeMain('acc:1');
    tick(60_000);
    office.tick();
    expect(office.commit().snapshot.rooms).toHaveLength(6);
  });

  it('repositório pelo que o agente mexe, com folga para trocar', () => {
    const { office } = makeOffice();
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: P, ...main });
    expect(office.get('acc:1')!.repo).toBeUndefined();
    office.noteTouch('acc:1', read(`${P}/loja-api/a.ts`));
    expect(office.get('acc:1')!.repo).toBeUndefined();
    office.noteTouch('acc:1', edit(`${P}/loja-api/a.ts`));
    expect(office.get('acc:1')).toMatchObject({ repo: 'loja-api', zone: 'Loja' });
    office.noteTouch('acc:1', edit(`${P}/loja-db/a.ts`));
    expect(office.get('acc:1')!.repo).toBe('loja-api');
    office.noteTouch('acc:1', edit(`${P}/loja-db/b.ts`));
    office.noteTouch('acc:1', edit(`${P}/loja-db/c.ts`));
    office.noteTouch('acc:1', edit(`${P}/loja-db/d.ts`));
    expect(office.get('acc:1')!.repo).toBe('loja-db');
  });

  it('subagente herda o repositório do pai até ter o próprio', () => {
    const { office } = makeOffice();
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: `${P}/loja-api`, ...main });
    office.addSub({ id: 's1:a', parentId: 'acc:1', sessionId: 's1', role: 'coder-be', background: false, startedAt: 0 });
    expect(office.get('s1:a')!.repo).toBe('loja-api');
    office.noteTouch('s1:a', edit(`${P}/loja-db/x.ts`));
    office.noteTouch('s1:a', read(`${P}/loja-db/y.ts`));
    expect(office.get('s1:a')!.repo).toBe('loja-db');
    expect(office.get('acc:1')!.repo).toBe('loja-api');
  });

  it('Đại ca passa a tarefa: bolha, feed e volta a ficar parado', () => {
    const { office, tick } = makeOffice();
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: `${P}/loja-api`, ...main });
    office.commit();
    office.delegate('acc:1', 'corrige o bug do login na tela de ads', true);
    const c = office.commit();
    const boss = c.snapshot.agents.find((a) => a.id === 'boss')!;
    expect(boss.status).toBe('working');
    expect(boss.activity?.text).toContain(office.get('acc:1')!.name);
    expect(c.feed[0]).toMatchObject({ agentId: 'boss', roomId: 'role:boss' });
    expect(c.feed[0].activity.text).toContain('· loja-api: corrige o bug');
    tick(20_000);
    office.tick();
    expect(office.commit().snapshot.agents.find((a) => a.id === 'boss')!.status).toBe('idle');
    // releitura (boot) não conta
    office.delegate('acc:1', 'antigo', false);
    expect(office.commit().feed).toEqual([]);
  });

  it('sem salas por papel: sala = cwd e sem Đại ca', () => {
    const l = new OfficeLayout(parseOfficeConfig({ officeName: 'X', parentDirs: [P] }));
    const { office } = makeOffice(l);
    office.addMain({ id: 'acc:1', sessionId: 's1', cwd: `${P}/loja-api`, ...main });
    const snap = office.commit().snapshot;
    expect(snap.rooms.map((r) => r.id)).toEqual([`${P}/loja-api`]);
    expect(snap.agents.some((a) => a.npc)).toBe(false);
    expect(snap.agents[0]).toMatchObject({ repo: 'loja-api', roleLabel: 'Lead' });
  });
});

describe('núcleo, kiểu phòng, quy tắc vai trò', () => {
  it('core: ausente/padrão = null; restroom=false e loungeAsResort lidos', () => {
    expect(parseOfficeConfig({}).core).toBeNull();
    expect(parseOfficeConfig({ core: { restroom: true } }).core).toBeNull();
    expect(parseOfficeConfig({ core: { restroom: false, loungeAsResort: true } }).core).toEqual({ restroom: false, loungeAsResort: true });
    expect(parseOfficeConfig({ core: { city: true } }).core).toEqual({ restroom: true, loungeAsResort: false, city: true });
    expect(parseOfficeConfig({ core: { city: 'sim' } }).core).toBeNull();
  });

  it('loungeAsResort só vale com lifecycle ativo; styleOf segue o id ou o override', () => {
    const rooms = [{ id: 'dev', name: 'Dev' }, { id: 'x', name: 'X', style: 'qa' }, { id: 'resort', name: 'R' }, { id: 'layoff', name: 'L' }];
    const off = new OfficeLayout(parseOfficeConfig({ rooms, core: { loungeAsResort: true } }));
    expect(off.core).toEqual({ restroom: true, loungeAsResort: false });
    const on = new OfficeLayout(parseOfficeConfig({ rooms, lifecycle: {}, core: { loungeAsResort: true } }));
    expect(on.core?.loungeAsResort).toBe(true);
    expect(on.styleOf('role:dev')).toBe('dev');
    expect(on.styleOf('role:x')).toBe('qa');
    expect(on.styleOf('role:boss')).toBe('boss');
    expect(on.styleOf('/some/path')).toBeUndefined();
  });

  it('roleRules por glob e frontmatter do agente', () => {
    const l = new OfficeLayout(parseOfficeConfig({ rooms: [{ id: 'dev', name: 'Dev' }], roleRules: { 'coder*': 'Thi công', lead: 'Phiên chính' } }));
    expect(l.ruleOf('coder-be')).toBe('Thi công');
    expect(l.ruleOf('lead')).toBe('Phiên chính');
    expect(l.ruleOf('../etc/passwd')).toBeUndefined();
    expect(parseAgentFrontmatter('---\nname: x\ndescription: "Soát UI"\nmodel: opus\n---\nbody')).toBe('Soát UI (opus)');
    expect(parseAgentFrontmatter('sem frontmatter')).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import type { AgentInfo, DeliveryInfo, TerminalEntry } from '../../../shared/types';
import {
  buildChatBlocks,
  chatList,
  chatState,
  endsWithQuestion,
  matchDeliveries,
  needCount,
  needTarget,
  onlyNeed,
  oneLine,
  pendingKind,
  pickAutoOpen,
  sortChats,
  stepsLabel,
  toolItems,
} from './chat-model';
import { TerminalLog } from './terminal';

function agent(p: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id: 'a1',
    kind: 'main',
    roomId: 'r',
    name: 'Marina',
    look: 'f',
    role: 'Agente principal',
    sessionId: 's',
    account: '.claude',
    status: 'idle',
    recent: [],
    tasks: [],
    startedAt: 1,
    lastEventAt: 1,
    statusSince: 1,
    stats: {} as AgentInfo['stats'],
    seed: 1,
    ...p,
  } as AgentInfo;
}

describe('lista de conversas', () => {
  it('estado: permissão ou waiting = wait; working/shell = work; resto = idle', () => {
    expect(chatState({ status: 'idle' })).toBe('idle');
    expect(chatState({ status: 'idle', permission: {} as never })).toBe('wait');
    expect(chatState({ status: 'waiting' })).toBe('wait');
    expect(chatState({ status: 'shell' })).toBe('work');
    expect(chatState({ status: 'done' })).toBe('idle');
  });

  it('ordem fixa: começo da conversa (mais novo primeiro), empate pelo id; não olha estado, espera nem atividade', () => {
    const items = [
      { id: 'b', started: 100 },
      { id: 'a', started: 100 },
      { id: 'new', started: 900 },
      { id: 'old', started: 5 },
    ];
    const copy = [...items];
    expect(sortChats(items).map((i) => i.id)).toEqual(['new', 'a', 'b', 'old']);
    expect(items).toEqual(copy);
  });

  it('abertura automática: quem espera há mais tempo; sem espera, a de mốc mais recente', () => {
    const it_ = (id: string, state: 'wait' | 'work' | 'idle', waitingSince: number, mark: number) => ({ id, state, waitingSince, mark });
    const list = [it_('idle', 'idle', 0, 900), it_('w-late', 'wait', 500, 100), it_('w-early', 'wait', 200, 50), it_('work', 'work', 0, 700)];
    expect(pickAutoOpen(list)?.id).toBe('w-early');
    expect(pickAutoOpen(list.filter((i) => i.state !== 'wait'))?.id).toBe('idle');
    expect(pickAutoOpen([])).toBeUndefined();
  });

  it('mốc = máximo entre última atividade, mudança de status e gắn thẻ', () => {
    const tags = { s1: { tag: 'DOING' as const, at: 1000 } };
    const list = chatList([
      agent({ id: 'a', sessionId: 's1', lastEventAt: 10, statusSince: 20 }),
      agent({ id: 'b', sessionId: 's2', lastEventAt: 500, statusSince: 900 }),
      agent({ id: 'c', sessionId: 's3', lastEventAt: 600, statusSince: 0 }),
    ], {}, tags);
    expect(list.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(list.map((i) => [i.id, i.mark])).toEqual([['a', 1000], ['b', 900], ['c', 600]]);
  });

  it('só sessões principais abertas, sem NPC, personagem agregado nem subagente', () => {
    const list = chatList([
      agent({ id: 'm1', lastEventAt: 5 }),
      agent({ id: 'sub', kind: 'sub' }),
      agent({ id: 'boss', npc: true }),
      agent({ id: 'char', taskList: [] }),
      agent({ id: 'off', status: 'offline' }),
      agent({ id: 'w', status: 'waiting', lastEventAt: 1 }),
    ]);
    expect(list.map((i) => i.id)).toEqual(['m1', 'w']);
    expect(needCount(list)).toBe(1);
  });

  it('oneLine junta quebras e corta com reticências', () => {
    expect(oneLine('a\n\n  b   c')).toBe('a b c');
    expect(oneLine('x'.repeat(200), 10)).toHaveLength(10);
    expect(oneLine('x'.repeat(200), 10).endsWith('…')).toBe(true);
  });
});

const log = (entries: TerminalEntry[]) => {
  const l = new TerminalLog();
  l.push(entries);
  return buildChatBlocks(l.values());
};
const user = (id: string, at: number, text = 'faça'): TerminalEntry => ({ kind: 'user', id, at, text });
const asst = (id: string, at: number, text: string): TerminalEntry => ({ kind: 'assistant', id, at, text });
const tool = (id: string, at: number, name = 'Bash', title = `${name}(x)`): TerminalEntry => ({ kind: 'tool', id, at, tool: name, title });
const res = (id: string, at: number, toolUseId: string, error = false): TerminalEntry => ({ kind: 'result', id, at, toolUseId, text: 'ok', ...(error ? { error: true } : {}) });

describe('buildChatBlocks', () => {
  it('você, passos recolhidos num bloco só e a resposta final', () => {
    const blocks = log([user('u', 1), tool('t1', 2), res('r1', 3, 't1'), tool('t2', 4, 'Edit'), res('r2', 5, 't2'), tool('t3', 6), asst('a', 7, 'Pronto!')]);
    expect(blocks.map((b) => b.type)).toEqual(['user', 'steps', 'assistant']);
    const steps = blocks[1];
    expect(steps.type === 'steps' && steps.items.length).toBe(3);
    expect(steps.type === 'steps' && steps.running).toBe(true);
  });

  it('texto do agente antes de uma ferramenta do mesmo turno vira nota dos passos; o último fica como resposta', () => {
    const blocks = log([user('u', 1), asst('n', 2, 'Vou ler o arquivo'), tool('t1', 3, 'Read'), res('r', 4, 't1'), asst('f', 5, 'Resumo final')]);
    expect(blocks.map((b) => b.type)).toEqual(['user', 'steps', 'assistant']);
    const steps = blocks[1];
    if (steps.type !== 'steps') throw new Error();
    expect(steps.items.map((i) => i.tool)).toEqual(['note', 'Read']);
    expect(toolItems(steps.items)).toHaveLength(1);
    expect(blocks[2]).toMatchObject({ type: 'assistant', text: 'Resumo final' });
  });

  it('subagente vira uma linha (estado: rodando, feito, erro) e quebra o grupo de passos', () => {
    const blocks = log([
      user('u', 1),
      tool('t1', 2, 'Bash'),
      tool('s1', 3, 'Task', 'Task(Software Engineer: Corrigir o login)'),
      tool('s2', 4, 'Agent', 'Agent(QA: Rodar testes)'),
      res('rs2', 5, 's2', true),
      res('rs1', 6, 's1'),
      tool('t2', 7, 'Edit'),
    ]);
    expect(blocks.map((b) => b.type)).toEqual(['user', 'steps', 'subagent', 'subagent', 'steps']);
    expect(blocks[2]).toMatchObject({ title: 'Software Engineer: Corrigir o login', state: 'done' });
    expect(blocks[3]).toMatchObject({ state: 'error' });
  });

  it('subagente sem resultado está rodando; raciocínio e resultado órfão somem; sistema aparece', () => {
    const blocks = log([
      user('u', 1),
      { kind: 'thinking', id: 'th', at: 2, text: 'hmm' },
      tool('s1', 3, 'Task', 'Task(Plan: x)'),
      res('o', 4, 'inexistente'),
      { kind: 'system', id: 'sy', at: 5, text: 'Interrompido', level: 'warn' },
    ]);
    expect(blocks.map((b) => b.type)).toEqual(['user', 'subagent', 'system']);
    expect(blocks[1]).toMatchObject({ state: 'running' });
  });

  it('turnos separados: passos de turnos diferentes não se juntam', () => {
    const blocks = log([user('u1', 1), tool('t1', 2), asst('a1', 3, 'ok'), user('u2', 4), tool('t2', 5)]);
    expect(blocks.map((b) => b.type)).toEqual(['user', 'steps', 'assistant', 'user', 'steps']);
  });

  it('stepsLabel: contagem e três nomes mais usados', () => {
    const mk = (tool: string, n: number) => Array.from({ length: n }, (_, i) => ({ key: `${tool}${i}`, tool, title: tool, done: true }));
    expect(stepsLabel([...mk('Bash', 8), ...mk('Edit', 2), ...mk('Read', 1), ...mk('Grep', 1)])).toBe('⚙ 12 passos (Bash, Edit, Read…)');
    expect(stepsLabel(mk('Bash', 1))).toBe('⚙ 1 passo (Bash)');
    expect(stepsLabel([{ key: 'n', tool: 'note', title: 'x', done: true }])).toBe('⚙ Notas do agente');
  });
});

describe('pendingKind', () => {
  const answer = (text: string) => log([user('u', 1), asst('a', 2, text)]);
  it('permissão e AskUserQuestion', () => {
    expect(pendingKind(agent({ permission: { id: 'p', tool: 'Bash' } as never }), [])).toBe('perm');
    expect(pendingKind(agent({ permission: { id: 'p', tool: 'AskUserQuestion', questions: [{ index: 0 }] } as never }), [])).toBe('ask');
    expect(pendingKind(agent({ permission: { id: 'p', tool: 'AskUserQuestion', questions: [{ index: 0 }], provider: 'codex' } as never }), [])).toBe('perm');
  });
  it('pergunta no texto só com a sessão parada', () => {
    expect(pendingKind(agent({ status: 'idle' }), answer('Quer que eu faça o deploy?'))).toBe('text');
    expect(pendingKind(agent({ status: 'working' }), answer('Quer que eu faça o deploy?'))).toBeNull();
    expect(pendingKind(agent({ status: 'idle' }), answer('Feito.'))).toBeNull();
    expect(pendingKind(undefined, [])).toBeNull();
  });
  it('endsWithQuestion ignora formatação no fim', () => {
    expect(endsWithQuestion('Continuo? ')).toBe(true);
    expect(endsWithQuestion('**Continuo?**')).toBe(true);
    expect(endsWithQuestion('Continuo (ok?)')).toBe(true);
    expect(endsWithQuestion('Veja a URL ?x=1 agora')).toBe(false);
  });
});

describe('matchDeliveries', () => {
  const d = (id: string, startedAt: number, finishedAt: number, n = 1): DeliveryInfo =>
    ({ id, startedAt, finishedAt, attachments: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, name: 'x.png', kind: 'image' })) }) as unknown as DeliveryInfo;
  const blocks = log([user('u1', 1000), asst('a1', 2000, 'um'), user('u2', 10_000), tool('t', 10_500), asst('a2', 12_000, 'dois')]);

  it('liga à resposta do turno cujo pedido começou junto', () => {
    const m = matchDeliveries(blocks, [d('d1', 10_002, 12_100)]);
    expect([...m.keys()]).toEqual(['assistant:a2']);
  });
  it('sem pedido junto, usa o último pedido anterior ao fim', () => {
    expect([...matchDeliveries(blocks, [d('d1', 500_000, 1_500)]).keys()]).toEqual(['assistant:a1']);
  });
  it('sem anexos ou sem turno anterior: nada; repetida não duplica', () => {
    expect(matchDeliveries(blocks, [d('x', 10_000, 12_000, 0)]).size).toBe(0);
    expect(matchDeliveries(blocks, [d('x', -100_000, 2)]).size).toBe(0);
    expect(matchDeliveries(blocks, [d('d', 10_000, 12_000), d('d', 10_000, 12_000)]).get('assistant:a2')).toHaveLength(1);
  });
});

describe('"Precisa de você" (waiting vindo do transcript)', () => {
  it('pendingKind: waiting com waitingFor e sem permissão = reply', () => {
    expect(pendingKind(agent({ status: 'waiting', waitingFor: 'Posso fazer o merge?' }), [])).toBe('reply');
    expect(pendingKind(agent({ status: 'waiting' }), [])).toBeNull();
  });

  it('chatList conta, filtra e leva ao alvo certo', () => {
    const list = chatList([
      agent({ id: 'a', status: 'waiting', waitingFor: 'q', origin: 'desktop' }),
      agent({ id: 'b', status: 'idle' }),
    ]);
    expect(needCount(list)).toBe(1);
    expect(onlyNeed(list, true).map((i) => i.id)).toEqual(['a']);
    expect(onlyNeed(list, false)).toHaveLength(2);
    expect(needTarget(list)).toEqual({ id: 'a', needOnly: false });
    const two = chatList([agent({ id: 'a', status: 'waiting', waitingFor: 'q' }), agent({ id: 'c', sessionId: 's2', status: 'waiting', waitingFor: 'q2' })]);
    expect(needTarget(two)).toEqual({ needOnly: true });
    expect(needTarget(chatList([agent({ status: 'idle' })]))).toBeNull();
  });
});

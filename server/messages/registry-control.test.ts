// /model e /effort na caixa de mensagem: não vão como texto; esperam a sessão ficar livre e o auxiliar do host reinicia
// a sessão. Qualquer outro `/algo` (skills, /rename...) vai exatamente como veio. Office de mentira, relógio injetado.
import { describe, expect, it } from 'vitest';
import type { Activity, AgentInfo } from '../../shared/types';
import { setQuiet } from '../log';
import {
  CONTROL_QUEUED_TIMEOUT_MS,
  CONTROL_SENT_TIMEOUT_MS,
  ERR_CONTROL_NO_BRIDGE,
  ERR_CONTROL_NOT_CONFIRMED,
  InvalidRequest,
  MessageRegistry,
  NOTE_WAIT_IDLE,
  PRESENCE_MS,
  type OfficeLike,
} from './registry';

setQuiet(true);

const SID = '542caf0b-1fd5-473b-88b1-a6494e118d7b';
const ID = '.claude:39527';

function setup(over: Partial<AgentInfo> = {}) {
  let now = 1_000_000;
  const agents = new Map<string, AgentInfo>();
  const agent = { id: ID, kind: 'main', sessionId: SID, account: '.claude', status: 'idle', origin: 'cli', cwd: '/Users/x/proj', ...over } as AgentInfo;
  agents.set(ID, agent);
  const acts: Activity[] = [];
  const office: OfficeLike = {
    get: (id) => agents.get(id),
    list: () => [...agents.values()],
    markDirty: () => {},
    addActivity: (_id, a) => void acts.push(a),
  };
  const registry = new MessageRegistry({ office, now: () => now });
  return { registry, agent, agents, advance: (ms: number) => (now += ms) };
}

const send = (r: MessageRegistry, text: string) => r.send({ agentId: ID, text });
const idOf = (r: ReturnType<MessageRegistry['send']>) => {
  if (!('message' in r)) throw new Error(JSON.stringify(r));
  return r.message.id;
};

describe('/model e /effort', () => {
  it('sem o auxiliar do host: 409 com o motivo; nada vai à caixa de entrada', () => {
    const { registry } = setup();
    expect(send(registry, '/model sonnet')).toEqual({ error: 'unavailable', reason: ERR_CONTROL_NO_BRIDGE });
    expect(registry.inbox({ session: SID })).toEqual([]);
  });

  it('inválido (valor desconhecido, cờ lạ): 400, sem fila', () => {
    const { registry } = setup();
    registry.controlPoll({});
    expect(() => send(registry, '/model --bg')).toThrow(InvalidRequest);
    expect(() => send(registry, '/model sonnet --effort max')).toThrow(InvalidRequest);
    expect(() => send(registry, '/effort ultra')).toThrow(InvalidRequest);
    expect(() => send(registry, '/model')).toThrow(InvalidRequest);
    expect(registry.size).toBe(0);
  });

  it('recusa sessão do desktop, do Codex, subagente e sem pasta', () => {
    for (const over of [{ origin: 'desktop' }, { provider: 'codex' }, { kind: 'sub' }, { cwd: undefined }] as Array<Partial<AgentInfo>>) {
      const { registry } = setup(over);
      registry.controlPoll({});
      expect(send(registry, '/effort high'), JSON.stringify(over)).toMatchObject({ error: 'unavailable' });
    }
  });

  it('sessão ociosa: o auxiliar busca o pedido com id, pasta, modelo e esforço; ack ok = entregue com o resumo', () => {
    const { registry } = setup();
    registry.controlPoll({});
    const m = idOf(send(registry, '/model Sonnet'));
    expect(registry.get(m)).toMatchObject({ status: 'queued', control: { model: 'sonnet' } });
    expect(registry.inbox({ session: SID })).toEqual([]);
    const polled = registry.controlPoll({});
    expect(polled).toEqual([{ id: m, sessionId: SID, cwd: '/Users/x/proj', model: 'sonnet' }]);
    expect(registry.get(m)?.status).toBe('sent');
    expect(registry.controlPoll({})).toEqual([]);
    registry.controlAck({ results: [{ id: m, ok: true }] });
    const done = registry.get(m)!;
    expect(done.status).toBe('delivered');
    expect(done.note).toBe('Já está em sonnet');
  });

  it('sessão ocupada: avisa "esperando a sessão ficar livre" e só libera quando fica ociosa', () => {
    const { registry, agent, advance } = setup({ status: 'working' });
    registry.controlPoll({});
    const m = idOf(send(registry, '/effort high'));
    expect(registry.get(m)?.note).toBe(NOTE_WAIT_IDLE);
    expect(registry.controlPoll({})).toEqual([]);
    advance(5_000);
    registry.controlPoll({});
    registry.tick();
    expect(registry.get(m)).toMatchObject({ status: 'queued', note: NOTE_WAIT_IDLE });
    agent.status = 'idle';
    registry.tick();
    expect(registry.get(m)?.note).toBeUndefined();
    expect(registry.controlPoll({})).toHaveLength(1);
  });

  it('mensagem de texto mandada antes entra primeiro; o /model espera', () => {
    const { registry } = setup();
    registry.inbox({ session: SID });
    registry.controlPoll({});
    registry.send({ agentId: ID, text: 'faz isso' });
    const m = idOf(send(registry, '/model haiku'));
    expect(registry.controlPoll({})).toEqual([]);
    const out = registry.inbox({ session: SID });
    expect(out).toHaveLength(1);
    expect(registry.controlPoll({})).toEqual([]);
    registry.ack({ session: SID, results: [{ id: out[0].id, ok: true }] });
    expect(registry.controlPoll({})).toEqual([{ id: m, sessionId: SID, cwd: '/Users/x/proj', model: 'haiku' }]);
  });

  it('o agente some enquanto a sessão reinicia (sent): não falha por "saiu"; vale o prazo da confirmação', () => {
    const { registry, agents, advance } = setup();
    registry.controlPoll({});
    const m = idOf(send(registry, '/model opus'));
    registry.controlPoll({});
    agents.delete(ID);
    advance(10_000);
    registry.controlPoll({});
    registry.tick();
    expect(registry.get(m)?.status).toBe('sent');
    advance(CONTROL_SENT_TIMEOUT_MS);
    registry.tick();
    expect(registry.get(m)).toMatchObject({ status: 'failed', error: ERR_CONTROL_NOT_CONFIRMED });
    // a confirmação atrasada ainda corrige
    registry.controlAck({ results: [{ id: m, ok: true }] });
    expect(registry.get(m)?.status).toBe('delivered');
  });

  it('ack com erro = failed com o motivo; cópia (forked) vai no resultado', () => {
    const { registry } = setup();
    registry.controlPoll({});
    const a = idOf(send(registry, '/model opus'));
    registry.controlPoll({});
    registry.controlAck({ results: [{ id: a, ok: false, error: 'not trusted' }] });
    expect(registry.get(a)).toMatchObject({ status: 'failed', error: 'not trusted' });
    const b = idOf(send(registry, '/effort max'));
    registry.controlPoll({});
    registry.controlAck({ results: [{ id: b, ok: true, forked: true, sessionShort: 'aaaa1111' }] });
    expect(registry.get(b)).toMatchObject({ status: 'delivered', control: { effort: 'max', forked: true, sessionShort: 'aaaa1111' } });
    expect(registry.get(b)?.note).toContain('sessão nova');
  });

  it('sessão nova: avisa onSessionMoved com o id completo (só se válido e diferente)', () => {
    const moved: Array<[string, string]> = [];
    let now = 1_000_000;
    const agent = { id: ID, kind: 'main', sessionId: SID, account: '.claude', status: 'idle', origin: 'cli', cwd: '/Users/x/proj' } as AgentInfo;
    const office: OfficeLike = { get: () => agent, list: () => [agent], markDirty: () => {}, addActivity: () => {} };
    const registry = new MessageRegistry({ office, now: () => now, onSessionMoved: (a, b) => void moved.push([a, b]) });
    const NEW = '8208c154-e873-4039-9057-bc1205b05b50';
    for (const sessionId of ['lixo', SID, NEW]) {
      registry.controlPoll({});
      const id = idOf(send(registry, '/model haiku'));
      registry.controlPoll({});
      registry.controlAck({ results: [{ id, ok: true, forked: true, sessionShort: '8208c154', sessionId }] });
      now += 10;
    }
    expect(moved).toEqual([[SID, NEW]]);
  });

  it('ack de id que não é de controle ou de texto qualquer não mexe em nada', () => {
    const { registry } = setup();
    registry.inbox({ session: SID });
    const t = idOf(registry.send({ agentId: ID, text: 'oi' }));
    registry.controlAck({ results: [{ id: t, ok: true }] });
    expect(registry.get(t)?.status).toBe('queued');
  });

  it('esperou demais ou o auxiliar sumiu: falha com o motivo', () => {
    const a = setup({ status: 'working' });
    a.registry.controlPoll({});
    const m = idOf(send(a.registry, '/model opus'));
    a.advance(PRESENCE_MS + 1);
    a.registry.tick();
    expect(a.registry.get(m)).toMatchObject({ status: 'failed', error: ERR_CONTROL_NO_BRIDGE });
    const b = setup({ status: 'working' });
    b.registry.controlPoll({});
    const n = idOf(send(b.registry, '/model opus'));
    for (let t = 0; t < CONTROL_QUEUED_TIMEOUT_MS; t += 2_000) {
      b.advance(2_000);
      b.registry.controlPoll({});
    }
    b.registry.tick();
    expect(b.registry.get(n)?.status).toBe('failed');
  });
});

describe('texto que começa com "/" vai exatamente como veio', () => {
  it('skills e comandos do projeto, /rename, /models: ficam na caixa de entrada do plugin, sem alteração', () => {
    const { registry } = setup();
    registry.inbox({ session: SID });
    const texts = ['/mon corrigir o login', '/be api', '/fe tela', '/mkt post', '/shopify lp', '/rename Novo nome', '/models', '  /mon com espaço  ', '/effortless'];
    const got: string[] = [];
    for (const t of texts) {
      registry.send({ agentId: ID, text: t });
      const batch = registry.inbox({ session: SID });
      got.push(...batch.map((x) => x.text));
      registry.ack({ session: SID, results: batch.map((x) => ({ id: x.id, ok: true })) });
      for (const x of batch) expect(registry.get(x.id)?.status).toBe('delivered');
    }
    expect(got).toEqual(texts);
  });
});

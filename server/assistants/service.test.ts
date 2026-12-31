import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_CONTEXT, ASSISTANT_HISTORY_MAX } from '../../shared/assistants';
import { AssistantService, parseAssistantDefs, replyText, SYSTEM_PROMPT, type AssistantDef } from './service';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'hab-assist-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const KEY = 'chave-de-teste-nao-real';
const DEF: AssistantDef = { id: 'codex', name: 'Codex', chip: 'X', color: '#4aa8e8', model: 'modelo-teste', url: 'http://codex.test', key: KEY, timeoutMs: 1000 };
const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

function make(fetchImpl: typeof fetch, dir = tmp()) {
  let n = 0;
  return { dir, svc: new AssistantService([DEF], { dir, fetch: fetchImpl, now: () => 1000 + n, newId: () => `id${n++}` }) };
}

describe('parseAssistantDefs', () => {
  it('Codex pelas variáveis, com o modelo padrão', () => {
    const defs = parseAssistantDefs({ HABBLAUD_CODEX_CHAT_URL: 'https://codex.test/', HABBLAUD_CODEX_CHAT_KEY: 'k2' });
    expect(defs.map((d) => [d.id, d.url, d.model, d.timeoutMs, d.color])).toEqual([['codex', 'https://codex.test', 'cx/gpt-5.6-terra', 180_000, '#4aa8e8']]);
    expect(parseAssistantDefs({ HABBLAUD_CODEX_CHAT_URL: 'https://o.test', HABBLAUD_CODEX_CHAT_KEY: 'k', HABBLAUD_CODEX_CHAT_MODEL: 'm' })[0].model).toBe('m');
  });
  it('sem configuração (ou pela metade) = nenhum contato', () => {
    expect(parseAssistantDefs({})).toEqual([]);
    expect(parseAssistantDefs({ HABBLAUD_CODEX_CHAT_URL: 'https://o.test' })).toEqual([]);
    expect(parseAssistantDefs({ HABBLAUD_CODEX_CHAT_URL: 'ftp://o.test', HABBLAUD_CODEX_CHAT_KEY: 'k' })).toEqual([]);
  });
  it('a lista pública não traz URL nem chave', () => {
    const svc = new AssistantService([DEF], { dir: tmp() });
    expect(JSON.stringify(svc.list())).not.toMatch(/codex\.test|chave-de-teste/);
    expect(new AssistantService([], { dir: tmp() }).enabled).toBe(false);
  });
});

describe('SYSTEM_PROMPT', () => {
  it('não diz "chủ nhà" (Codex entendia como imóvel) e explica o que é o Habblaud', () => {
    expect(SYSTEM_PROMPT).not.toMatch(/chủ nhà/i);
    expect(SYSTEM_PROMPT).toContain('KHÔNG liên quan nhà ở/bất động sản');
    expect(SYSTEM_PROMPT).toContain('kỹ sư phần mềm');
  });
  it('vai system na chamada', async () => {
    const bodies: any[] = [];
    const f = (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(init.body as string)), ok('r'))) as unknown as typeof fetch;
    const [codex] = parseAssistantDefs({ HABBLAUD_CODEX_CHAT_URL: 'https://o.test', HABBLAUD_CODEX_CHAT_KEY: 'k' });
    await new AssistantService([codex], { dir: tmp(), fetch: f }).send('codex', 'oi');
    expect(bodies.map((b) => b.messages[0])).toEqual([{ role: 'system', content: SYSTEM_PROMPT }]);
  });
});

describe('replyText', () => {
  it('lê string, partes e rejeita o resto', () => {
    expect(replyText({ choices: [{ message: { content: ' oi ' } }] })).toBe('oi');
    expect(replyText({ choices: [{ message: { content: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('ab');
    expect(replyText({ choices: [] })).toBe('');
    expect(replyText(null)).toBe('');
  });
});

describe('AssistantService.send', () => {
  it('manda a chamada certa (URL, chave, modelo, system prompt) e guarda o histórico', async () => {
    const f = vi.fn(async () => ok('resposta'));
    const { svc, dir } = make(f as unknown as typeof fetch);
    const out = await svc.send('codex', '  oi  ');
    expect(out).toMatchObject({ kind: 'ok', failed: false });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://codex.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe('modelo-teste');
    expect(body.messages).toEqual([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: 'oi' },
    ]);
    expect(svc.history('codex')!.map((m) => [m.role, m.text])).toEqual([
      ['user', 'oi'],
      ['assistant', 'resposta'],
    ]);
    const conv = svc.conversations('codex')![0].id;
    expect(JSON.parse(readFileSync(join(dir, 'assistants', 'codex', `${conv}.json`), 'utf8'))).toHaveLength(2);
    // uma nova instância lê do disco
    expect(new AssistantService([DEF], { dir }).history('codex')).toHaveLength(2);
  });

  it('manda só as últimas 30 mensagens (sem avisos do sistema) e guarda no máximo 200', async () => {
    const f = vi.fn(async () => ok('r'));
    const { svc } = make(f as unknown as typeof fetch);
    for (let i = 0; i < 110; i++) await svc.send('codex', `pergunta ${i}`);
    const last = JSON.parse(((f.mock.calls.at(-1) as unknown as [string, RequestInit])[1]).body as string);
    expect(last.messages).toHaveLength(1 + ASSISTANT_CONTEXT);
    expect(last.messages.at(-1)).toEqual({ role: 'user', content: 'pergunta 109' });
    expect(svc.history('codex')).toHaveLength(ASSISTANT_HISTORY_MAX);
    expect(svc.history('codex')!.at(-2)!.text).toBe('pergunta 109');
  });

  it('bloqueia segredo: 0 chamadas, nada gravado', async () => {
    const f = vi.fn(async () => ok('x'));
    const { svc, dir } = make(f as unknown as typeof fetch);
    const out = await svc.send('codex', 'minha chave ' + 'sk-' + 'a1B2c3D4e5F6g7H8i9J0');
    expect(out).toMatchObject({ kind: 'blocked', code: 'token' });
    expect(f).not.toHaveBeenCalled();
    expect(svc.history('codex')).toEqual([]);
    expect(existsSync(join(dir, 'assistants', 'codex'))).toBe(false);
  });

  it('texto que não é string vira "vazio"', async () => {
    const { svc } = make((async () => ok('x')) as typeof fetch);
    expect(await svc.send('codex', 42)).toMatchObject({ kind: 'blocked', code: 'empty' });
  });

  it('contato desconhecido', async () => {
    const { svc } = make((async () => ok('x')) as typeof fetch);
    expect(await svc.send('nada', 'oi')).toEqual({ kind: 'not-found' });
    expect(svc.history('nada')).toBeUndefined();
    expect(svc.reset('nada')).toBeUndefined();
  });

  it('segunda mensagem enquanto espera = busy, e não grava', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = vi.fn(async () => {
      await gate;
      return ok('depois');
    });
    const { svc } = make(f as unknown as typeof fetch);
    const first = svc.send('codex', 'primeira');
    await Promise.resolve();
    expect(svc.isBusy('codex')).toBe(true);
    expect(await svc.send('codex', 'segunda')).toEqual({ kind: 'busy' });
    release();
    expect(await first).toMatchObject({ kind: 'ok' });
    expect(svc.isBusy('codex')).toBe(false);
    expect(svc.history('codex')!.map((m) => m.text)).toEqual(['primeira', 'depois']);
  });

  describe('erro do serviço vira aviso do sistema (sem lançar)', () => {
    const cases: [string, () => Promise<Response>, RegExp][] = [
      ['401', async () => new Response('', { status: 401 }), /401/],
      ['429', async () => new Response('', { status: 429 }), /429/],
      ['502', async () => new Response('', { status: 502 }), /502/],
      ['vazio', async () => ok('   '), /vazia|vazio|empty/i],
      ['json ruim', async () => new Response('<html>', { status: 200 }), /inválida|invalid/i],
      ['rede', async () => Promise.reject(new TypeError('fetch failed http://codex.test ' + KEY)), /conex/i],
      ['timeout', async () => Promise.reject(Object.assign(new Error('t'), { name: 'TimeoutError' })), /esgotado|timed/i],
    ];
    it.each(cases)('%s', async (_n, impl, re) => {
      const { svc } = make(impl as unknown as typeof fetch);
      const out = await svc.send('codex', 'oi');
      expect(out.kind).toBe('ok');
      if (out.kind !== 'ok') return;
      expect(out.failed).toBe(true);
      const sys = out.messages[1];
      expect(sys.role).toBe('system');
      expect(sys.error).toBe(true);
      expect(sys.text).toMatch(re);
      expect(sys.text).not.toContain(KEY);
      expect(sys.text).not.toContain('codex.test');
      expect(svc.isBusy('codex')).toBe(false);
    });
  });

  it('reset agora abre uma conversa NOVA e não apaga a antiga', async () => {
    const { svc } = make((async () => ok('r')) as typeof fetch);
    await svc.send('codex', 'oi');
    const before = svc.conversations('codex')![0].id;
    const fresh = svc.reset('codex')!;
    expect(fresh).not.toBe(before);
    expect(svc.history('codex')).toEqual([]); // a mais recente agora é a nova, vazia
    expect(svc.history('codex', before)).toHaveLength(2);
    expect(svc.conversations('codex')).toHaveLength(2);
  });

  it('não loga o texto nem a chave', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const { svc } = make((async () => Promise.reject(new Error('x'))) as typeof fetch);
    await svc.send('codex', 'texto-privado-xyz');
    for (const s of spies) {
      expect(JSON.stringify(s.mock.calls)).not.toMatch(/texto-privado-xyz|chave-de-teste/);
      s.mockRestore();
    }
  });
});

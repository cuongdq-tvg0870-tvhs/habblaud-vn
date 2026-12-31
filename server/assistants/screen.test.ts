import { describe, expect, it } from 'vitest';
import { screenMessage } from './screen';

const code = (t: string) => {
  const r = screenMessage(t);
  return r.ok ? 'ok' : r.code;
};
// Valores montados em pedaços: nenhum é segredo de verdade.
const fake = {
  sk: 'sk-' + 'a1B2c3D4e5F6g7H8i9J0',
  m2a: 'm2a_' + 'abcdefghij0123456789',
  aws: 'AKIA' + 'ABCDEFGHIJKL',
  gh: 'ghp_' + 'abcdefghijklmnopqrstuv',
  slack: 'xoxb-' + '1234567890-abcdef',
  meta: 'EAA' + 'B'.repeat(35),
  jwt: ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJ' + 'zdWIiOiIxMjM0NTY', 'abcdefghij1234'].join('.'),
};

describe('screenMessage: bloqueia', () => {
  it.each(Object.entries(fake))('token %s', (_n, v) => {
    expect(code(`olha isso: ${v} ok?`)).toBe('token');
  });
  it('chave quebrada/misturada: prefixo conhecido + 8 caracteres de chave já bloqueia', () => {
    expect(code('sk-abcd' + 'XyZ9' + 'fghijklmnopqrstuvwx')).toBe('token');
    expect(code('minha chave: sk-abcdefgh')).toBe('token');
    expect(code('sk-proj-' + 'abcdefgh')).toBe('token');
    expect(code('sk-ant-' + 'api03-abcdefgh')).toBe('token');
    expect(code('github_pat_' + '11ABCDEFG0abcdefgh')).toBe('token');
    expect(code('gho_' + 'abcdefgh1234')).toBe('token');
    expect(code('m2a_' + 'abcdefgh')).toBe('token');
    expect(code('xoxp-' + '12345678')).toBe('token');
    expect(code('AKIA' + 'ABCDEFGH')).toBe('token');
    expect(code('EAA' + 'B'.repeat(20))).toBe('token');
  });
  it('prefixo com poucos caracteres depois não bloqueia', () => {
    expect(code('sk-abcdefg')).toBe('ok');
    expect(code('use sk-learn para ML')).toBe('ok');
    expect(code('EAA' + 'B'.repeat(19))).toBe('ok');
    expect(code('a task-management-tool, ask-someone, disk-based storage, risk-assessment-report')).toBe('ok');
  });
  it('chave privada', () => {
    expect(code('-----BEGIN RSA PRIVATE KEY-----\nabc')).toBe('private-key');
    expect(code('-----BEGIN PRIVATE KEY-----')).toBe('private-key');
  });
  it('URL de banco com senha', () => {
    expect(code('DATABASE_URL=postgres://user:senha123@db:5432/x')).toBe('db-url');
    expect(code('postgresql://u:abcd@host/db')).toBe('db-url');
  });
  it('senha literal longa', () => {
    expect(code('const password = "supersecretvalue1"')).toBe('password');
    expect(code("apiKey: 'abcdefghijklmnop'")).toBe('password');
  });
  it('dados de pessoas: 3 e-mails ou 3 telefones', () => {
    expect(code('a@foo.com, b@foo.com, c@bar.org')).toBe('people');
    expect(code('0912345678 0987654321 +84901234567')).toBe('people');
  });
  it('vazio e longo demais', () => {
    expect(code('   ')).toBe('empty');
    expect(code('x'.repeat(20_001))).toBe('too-long');
  });
  it('o motivo não ecoa o valor', () => {
    const r = screenMessage(fake.sk);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).not.toContain(fake.sk);
  });
});

describe('screenMessage: deixa passar', () => {
  it('texto e código comuns', () => {
    expect(code('Como organizo este módulo? Quero revisar a função abaixo.')).toBe('ok');
    expect(code('```ts\nconst token = process.env.TOKEN;\nfetch(url, { headers: { Authorization: `Bearer ${token}` } });\n```')).toBe('ok');
    expect(code('password = "$SENHA" e secret: ${x}')).toBe('ok');
  });
  it('menciona .env, token e senha sem valor', () => {
    expect(code('Não commite o .env; o token fica na variável de ambiente e a senha no cofre.')).toBe('ok');
  });
  it('palavras que terminam em "sk-" não são chave', () => {
    expect(code('open the task-management-dashboard-component-list please')).toBe('ok');
  });
  it('até 2 e-mails, 2 telefones; e-mails de exemplo não contam', () => {
    expect(code('a@foo.com e b@foo.com')).toBe('ok');
    expect(code('0912345678 e 0987654321')).toBe('ok');
    expect(code('x@example.com y@example.org z@test.dev w@localhost.lan')).toBe('ok');
  });
});

describe('screenMessage: casos da revisão externa (06/12)', () => {
  const code = (t: string) => {
    const r = screenMessage(t);
    return r.ok ? 'ok' : r.code;
  };
  it.each([
    ['sk_live_51HxAbCdEfGh12345678', 'token'],
    ['pk_test_abcdEFGH12345678', 'token'],
    ['HF token hf_abcdefghijklmnop1234', 'token'],
    ['npm_abcdefghijklmnop1234 ở .npmrc', 'token'],
    ['Authorization: Bearer 3f9a8c7d6e5b4a39281706f5e4d3c2b1', 'token'],
    ['mysql://root:matkhau123@db:3306/app', 'db-url'],
    ['mongodb+srv://u:p4ss@cluster0.x.mongodb.net', 'db-url'],
    ['redis://:s3cret@cache:6379', 'db-url'],
    ['API_KEY=a1b2c3d4e5f6g7h8i9', 'password'],
    ['password: matkhau-dai-123', 'password'],
    ['key: "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC"', 'private-key'],
    ['a@gmail.com, b@yahoo.com, 0912345678', 'people'],
    ['+84912345678 và 0987654321 và x@gmail.com', 'people'],
  ])('bloqueia %s', (t, c) => expect(code(t)).toBe(c));
  it.each([
    'const apiKey = process.env.API_KEY;',
    'token = getToken()',
    'password: string;',
    'Authorization: `Bearer ${token}`',
    'task-management-service v2',
    'gửi mail cho a@gmail.com và gọi 0912345678',
    'dùng Redis làm cache, kết nối redis://cache:6379',
  ])('deixa passar %s', (t) => expect(code(t)).toBe('ok'));
});

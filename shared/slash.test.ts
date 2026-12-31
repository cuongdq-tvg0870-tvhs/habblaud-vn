import { describe, expect, it } from 'vitest';
import { controlSummary, isEffort, isModel, parseSlash, suggestFor } from './slash';

describe('parseSlash', () => {
  it('/model com apelido ou nome completo', () => {
    expect(parseSlash('/model sonnet')).toEqual({ kind: 'control', model: 'sonnet' });
    expect(parseSlash('  /MODEL  Opus  ')).toEqual({ kind: 'control', model: 'opus' });
    expect(parseSlash('/model claude-sonnet-5-5')).toEqual({ kind: 'control', model: 'claude-sonnet-5-5' });
    expect(parseSlash('/model opus[1m]')).toEqual({ kind: 'control', model: 'opus[1m]' });
  });

  it('/effort com os níveis do enum', () => {
    for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) expect(parseSlash(`/effort ${e}`)).toEqual({ kind: 'control', effort: e });
    expect(parseSlash('/effort HIGH')).toEqual({ kind: 'control', effort: 'high' });
  });

  it('inválidos: sem argumento, modelo/esforço desconhecido, mais de uma palavra', () => {
    for (const t of ['/model', '/model ', '/effort', '/model foo', '/model claude', '/effort ultra', '/effort high low', '/model sonnet opus']) {
      expect(parseSlash(t).kind, t).toBe('invalid');
    }
  });

  it('chèn cờ/ký tự lạ: nunca vira control', () => {
    for (const t of [
      '/model --dangerously-skip-permissions',
      '/model -p',
      '/model sonnet --effort max',
      '/model sonnet;ls',
      '/model $(id)',
      '/model `id`',
      '/model claude-x"y',
      "/model claude-x'y",
      '/model claude--help',
      '/model claude-sonnet-5-5\n--bg',
      '/model sonnet\n/effort max',
      '/effort high\n--model x',
      '/model claude-' + 'a'.repeat(80),
    ]) {
      expect(parseSlash(t).kind, t).toBe('invalid');
    }
    expect(isModel('-x')).toBe(false);
    expect(isModel('claude-../x')).toBe(false);
    expect(isEffort('high ')).toBe(false);
  });

  it('o resto vai como texto: skills, comandos do projeto, /rename, /models, texto comum', () => {
    for (const t of ['/mon fazer X', '/be', '/fe tela', '/shopify lp', '/mkt post', '/rename Novo nome', '/models', '/modelx a', '/effortless', 'model sonnet', 'olá /model sonnet', '']) {
      expect(parseSlash(t), t).toEqual({ kind: 'none' });
    }
  });
});

describe('controlSummary e sugestões', () => {
  it('resumo', () => {
    expect(controlSummary({ model: 'sonnet', effort: 'high' })).toBe('sonnet · effort high');
    expect(controlSummary({ effort: 'low' })).toBe('effort low');
  });

  it('"/" lista tudo (model, effort, mon, be, fe, mkt, shopify, rename); "/mo" filtra; com espaço some', () => {
    expect(suggestFor('/').map((s) => s.name)).toEqual(['model', 'effort', 'mon', 'be', 'fe', 'mkt', 'shopify', 'rename']);
    expect(suggestFor('/mo').map((s) => s.name)).toEqual(['model', 'mon']);
    expect(suggestFor('/MO').map((s) => s.name)).toEqual(['model', 'mon']);
    expect(suggestFor('/model ')).toEqual([]);
    expect(suggestFor('oi /')).toEqual([]);
    expect(suggestFor('')).toEqual([]);
    expect(suggestFor('/zzz')).toEqual([]);
  });
});

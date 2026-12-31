import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../test/fixtures';
import { parseAgentFrontmatter, parseSubagentMeta, readAgentDefinition } from './subagents';

describe('definição de agente (frontmatter)', () => {
  it('lê model e effort; ignora o resto', () => {
    expect(parseAgentFrontmatter('---\nname: x\nmodel: haiku\neffort: High\n---\ncorpo\nmodel: opus')).toEqual({ model: 'haiku', effort: 'high' });
    expect(parseAgentFrontmatter('---\nname: x\nmodel: "claude-opus-5-5" # nota\n---\n')).toEqual({ model: 'claude-opus-5-5' });
  });
  it('sem frontmatter, sem campos ou effort inválido -> undefined', () => {
    expect(parseAgentFrontmatter('model: haiku')).toBeUndefined();
    expect(parseAgentFrontmatter('---\nname: x\n---\n')).toBeUndefined();
    expect(parseAgentFrontmatter('---\neffort: a b; c\n---\n')).toBeUndefined();
  });
  it('readAgentDefinition procura nas pastas em ordem e recusa nomes com caminho', () => {
    const a = tempDir().dir;
    const b = tempDir().dir;
    writeFileSync(join(b, 'coder.md'), '---\nmodel: sonnet\neffort: medium\n---\n');
    expect(readAgentDefinition('coder', [a, b])).toEqual({ model: 'sonnet', effort: 'medium' });
    expect(readAgentDefinition('../coder', [b])).toBeUndefined();
    expect(readAgentDefinition('nada', [a, b])).toBeUndefined();
    expect(readAgentDefinition(undefined, [b])).toBeUndefined();
  });
  it('meta.json do subagente traz o model pedido', () => {
    expect(parseSubagentMeta('{"agentType":"general-purpose","model":"haiku"}')).toMatchObject({ agentType: 'general-purpose', model: 'haiku' });
  });
});

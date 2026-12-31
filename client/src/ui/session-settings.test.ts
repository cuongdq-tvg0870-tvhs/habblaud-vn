import { beforeEach, describe, expect, it } from 'vitest';
import { followedSession, rememberSessionSettings, resetSessionSettings, sessionSettings } from './session-settings';

beforeEach(() => resetSessionSettings());

describe('session-settings', () => {
  it('guarda modelo e esforço por sessão e junta pedidos sucessivos', () => {
    rememberSessionSettings('s1-aaaa-bbbb', { model: 'sonnet' });
    rememberSessionSettings('s1-aaaa-bbbb', { effort: 'high' });
    expect(sessionSettings('s1-aaaa-bbbb')).toEqual({ model: 'sonnet', effort: 'high' });
    expect(sessionSettings('outra')).toEqual({});
  });

  it('sessão que virou cópia: guarda o id curto novo para o Chat seguir e as configurações dele', () => {
    rememberSessionSettings('542caf0b-1fd5', { model: 'opus', forked: true, sessionShort: 'aaaa1111' });
    expect(followedSession('542caf0b-1fd5')).toBe('aaaa1111');
    expect(sessionSettings('aaaa1111-0000-1111')).toEqual({ model: 'opus' });
    expect(followedSession('x')).toBeUndefined();
  });
});

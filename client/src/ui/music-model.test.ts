import { describe, expect, it } from 'vitest';
import { loadMusicPos, loadMusicPrefs, MUSIC_POS_KEY, MUSIC_POS_MAX_AGE_MS, MUSIC_STORAGE_KEY, normalizeMusicPos, normalizeMusicPrefs, parseYouTubeLink, saveMusicPos, saveMusicPrefs, youTubeErrorText } from './music-model';

const V = 'dQw4w9WgXcQ';
const L = 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf';

describe('parseYouTubeLink', () => {
  it('aceita formatos válidos', () => {
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${V}`)).toEqual({ video: V });
    expect(parseYouTubeLink(`https://youtu.be/${V}?t=10`)).toEqual({ video: V });
    expect(parseYouTubeLink(`youtube.com/watch?v=${V}&list=${L}`)).toEqual({ video: V, list: L });
    expect(parseYouTubeLink(`https://music.youtube.com/playlist?list=${L}`)).toEqual({ list: L });
    expect(parseYouTubeLink(`https://m.youtube.com/shorts/${V}`)).toEqual({ video: V });
    expect(parseYouTubeLink(`https://www.youtube.com/embed/${V}`)).toEqual({ video: V });
    expect(parseYouTubeLink(`  http://youtube.com/live/${V}  `)).toEqual({ video: V });
  });
  it('recusa outros sites, esquemas e ids malformados', () => {
    for (const bad of [
      '',
      'oi',
      `https://vimeo.com/watch?v=${V}`,
      `https://youtube.com.evil.com/watch?v=${V}`,
      `https://evil.com/youtube.com/watch?v=${V}`,
      `https://youtube.com@evil.com/watch?v=${V}`,
      `https://user:pw@youtube.com/watch?v=${V}`,
      `javascript:alert(1)//youtube.com/watch?v=${V}`,
      `data:text/html,youtube.com/watch?v=${V}`,
      `ftp://youtube.com/watch?v=${V}`,
      'https://www.youtube.com/watch?v=curto',
      'https://www.youtube.com/watch?v="><script>alert(1)</script>',
      `https://www.youtube.com/watch?v=${V}x`,
      'https://www.youtube.com/',
      `https://notyoutube.com/watch?v=${V}`,
      'a'.repeat(600),
    ]) {
      expect(parseYouTubeLink(bad), bad).toBeNull();
    }
  });
  it('ignora list inválida mas mantém o vídeo', () => {
    expect(parseYouTubeLink(`https://youtube.com/watch?v=${V}&list=<x>`)).toEqual({ video: V });
  });
});

describe('preferências da música', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('normaliza: link inválido some, volume limitado, "off" marca desligado pelo usuário', () => {
    expect(normalizeMusicPrefs({ link: 'lixo', volume: 500, off: false })).toEqual({ link: '', volume: 100, off: true });
    expect(normalizeMusicPrefs({ link: `https://youtu.be/${V}`, volume: -3, off: false })).toEqual({ link: `https://youtu.be/${V}`, volume: 0, off: false });
    expect(normalizeMusicPrefs({ link: `https://youtu.be/${V}`, on: false })).toMatchObject({ off: false });
    expect(normalizeMusicPrefs({ link: `https://youtu.be/${V}`, on: true })).toMatchObject({ off: false });
    expect(normalizeMusicPrefs(null)).toEqual({ link: '', volume: 50, off: true });
  });
  it('salva e lê; JSON quebrado ou storage que lança -> padrão', () => {
    const s = mem();
    saveMusicPrefs({ link: `https://youtu.be/${V}`, volume: 30, off: false }, s);
    expect(loadMusicPrefs(s)).toEqual({ link: `https://youtu.be/${V}`, volume: 30, off: false });
    s.setItem(MUSIC_STORAGE_KEY, '{x');
    expect(loadMusicPrefs(s).link).toBe('');
    const boom = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadMusicPrefs(boom).volume).toBe(50);
    expect(() => saveMusicPrefs({ link: '', volume: 1, off: true }, boom)).not.toThrow();
  });
  it('textos de erro', () => {
    expect(youTubeErrorText(150)).toContain('YouTube');
    expect(youTubeErrorText(100)).not.toBe(youTubeErrorText(2));
    expect(youTubeErrorText(999)).toContain('999');
  });
});

describe('posição da música (F5 continua de onde parou)', () => {
  const link = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const now = 1_000_000_000_000;
  const mem = () => {
    const d = new Map<string, string>();
    return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, v) };
  };

  it('grava e lê de volta (mesmo link, recente)', () => {
    const st = mem();
    saveMusicPos({ link, index: 3, t: 125, at: now - 1000 }, st);
    expect(loadMusicPos(link, st, now)).toEqual({ link, index: 3, t: 125, at: now - 1000 });
    expect(st.getItem(MUSIC_POS_KEY)).toBeTruthy();
  });

  it('descarta: link trocado, velha demais, do futuro, lixo', () => {
    expect(normalizeMusicPos({ link, index: 0, t: 5, at: now }, 'https://youtu.be/outroVideo01', now)).toBeNull();
    expect(normalizeMusicPos({ link, index: 0, t: 5, at: now - MUSIC_POS_MAX_AGE_MS - 1 }, link, now)).toBeNull();
    expect(normalizeMusicPos({ link, index: 0, t: 5, at: now + 3_600_000 }, link, now)).toBeNull();
    expect(normalizeMusicPos({ link, index: -1, t: 5, at: now }, link, now)).toBeNull();
    expect(normalizeMusicPos({ link, index: 0, t: 'x', at: now }, link, now)).toBeNull();
    expect(normalizeMusicPos(null, link, now)).toBeNull();
    expect(normalizeMusicPos({ link, index: 0, t: 5, at: now }, '', now)).toBeNull();
  });

  it('arredonda para baixo e tolera armazenamento quebrado', () => {
    expect(normalizeMusicPos({ link, index: 2.9, t: 61.7, at: now }, link, now)).toEqual({ link, index: 2, t: 61, at: now });
    const broken = { getItem: () => '{nao e json', setItem: () => { throw new Error('cheio'); } };
    expect(loadMusicPos(link, broken, now)).toBeNull();
    expect(() => saveMusicPos({ link, index: 0, t: 1, at: now }, broken)).not.toThrow();
  });
});

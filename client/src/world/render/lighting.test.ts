// Resort de praia: sempre iluminado (cor de multiplicação quase de dia à noite, tom quente leve).
import { describe, expect, it } from 'vitest';
import { resortColor } from './lighting';
import { ambientAt } from './daylight';

const lum = (c: readonly [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('resortColor', () => {
  it('à noite fica quase tão claro quanto o dia', () => {
    const night = resortColor(ambientAt(23));
    const day = resortColor(ambientAt(12));
    expect(lum(night)).toBeGreaterThan(lum(day) * 0.9);
    expect(lum(ambientAt(23).outside)).toBeLessThan(lum(night) * 0.5);
  });

  it('à noite tem tông quente (vermelho acima do azul)', () => {
    const [r, , b] = resortColor(ambientAt(23));
    expect(r).toBeGreaterThan(b);
  });

  it('de dia continua branco (sem tom escuro)', () => {
    const [r, g, b] = resortColor(ambientAt(12));
    expect(Math.min(r, g, b)).toBeGreaterThanOrEqual(254);
  });
});

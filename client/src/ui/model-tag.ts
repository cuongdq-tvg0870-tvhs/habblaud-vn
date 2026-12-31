// Etiqueta de modelo + esforço ("opus 5.5 · high", "haiku"): nome curto em minúsculas, cor leve por família.
import { prettyModel } from './format';

export type ModelFamily = 'haiku' | 'sonnet' | 'opus' | 'fable' | 'other';

export function modelFamily(model: string | undefined): ModelFamily {
  const m = (model ?? '').toLowerCase();
  if (m.includes('haiku')) return 'haiku';
  if (m.includes('sonnet')) return 'sonnet';
  if (m.includes('opus')) return 'opus';
  if (m.includes('fable')) return 'fable';
  return 'other';
}

/** "claude-opus-5-5" -> "opus 5.5"; alias ("haiku") fica como está; vazio -> "". */
export function shortModel(model: string | undefined): string {
  const m = model?.trim();
  if (!m) return '';
  return prettyModel(m).toLowerCase();
}

/** "opus 5.5 · high" (sem esforço, só o modelo; sem modelo, só o esforço ou vazio). */
export function modelLabel(model: string | undefined, effort?: string): string {
  const e = effort?.trim().toLowerCase();
  return [shortModel(model), e].filter(Boolean).join(' · ');
}

/** Cria/atualiza o <span> da etiqueta (escondido quando não há o que mostrar). */
export function updateModelTag(el: HTMLElement, model: string | undefined, effort?: string): void {
  const label = modelLabel(model, effort);
  if (el.textContent !== label) el.textContent = label;
  el.hidden = !label;
  const cls = `ui-mtag ui-mtag--${modelFamily(model)}`;
  if (el.className !== cls) el.className = cls;
  const full = [model, effort].filter(Boolean).join(' · ');
  if (el.title !== full) el.title = full;
}

export function createModelTag(model?: string, effort?: string): HTMLSpanElement {
  const el = document.createElement('span');
  updateModelTag(el, model, effort);
  return el;
}

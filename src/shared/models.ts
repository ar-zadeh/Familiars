// Model choice: ids, credit rates, effort levels and the lines that name a model on screen.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import type { ModelInfo, Session } from './types';

/** The effort levels kiro-cli takes for --effort, weakest first. */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const AUTO_MODEL = 'auto';

/** What a demo agent shows in place of a model. */
export const DEMO_MODEL_LABEL = 'demo (no model, no credits)';

/** A model id as kiro-cli prints it. Anything else is not passed to --model. */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export function isModelId(value: unknown): value is string {
  return typeof value === 'string' && MODEL_ID.test(value);
}

export function isEffort(value: unknown): value is (typeof EFFORT_LEVELS)[number] {
  return typeof value === 'string' && (EFFORT_LEVELS as readonly string[]).includes(value);
}

/** A model id from outside, or '' when it is not a usable id. */
export function cleanModelId(value: unknown): string {
  return typeof value === 'string' && isModelId(value.trim()) ? value.trim() : '';
}

/** An effort level from outside, or '' when it is not one. */
export function cleanEffort(value: unknown): string {
  return isEffort(value) ? value : '';
}

/**
 * Effort levels kiro-cli reports for models that take one. The list command does not say which
 * models take effort, so this seed (from a recorded session config) covers the first run. A real
 * stream's config replaces it.
 */
export const EFFORT_SEED: Readonly<Record<string, readonly string[]>> = {
  'claude-opus-5.5': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-sonnet-5.5': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-haiku-5.5': ['low', 'medium', 'high', 'xhigh', 'max'],
  'gpt-5.6-sol': ['low', 'medium', 'high', 'xhigh', 'max'],
  'gpt-5.6-terra': ['low', 'medium', 'high', 'xhigh', 'max'],
  'gpt-5.6-luna': ['low', 'medium', 'high', 'xhigh', 'max'],
  'grok-4.7': ['low', 'medium', 'high', 'xhigh'],
  'kimi-k3': ['low', 'high', 'max'],
  'claude-opus-5': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-sonnet-5': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-opus-4.8': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-opus-4.7': ['low', 'medium', 'high', 'xhigh', 'max'],
  'claude-opus-4.6': ['low', 'medium', 'high', 'max'],
  'claude-sonnet-4.6': ['low', 'medium', 'high', 'max'],
};

/** The effort levels the UI offers for a model: its levels that --effort accepts. */
export function effortOptions(models: readonly ModelInfo[], id: string): string[] {
  const found = models.find((model) => model.id === id);
  return found === undefined ? [] : found.effort.filter(isEffort);
}

/** An effort level the model really takes, or '' so the flag is left out. */
export function effortFor(models: readonly ModelInfo[], id: string, effort: string): string {
  return effort !== '' && effortOptions(models, id).includes(effort) ? effort : '';
}

/** "1.3×" for a credit rate. */
export function formatRate(rate: number): string {
  const text = Number.isInteger(rate) ? String(rate) : String(Math.round(rate * 1000) / 1000);
  return `${text}\u00d7`;
}

/** "claude-sonnet-5.5 · 1.3×", or the bare id when the model is not in the list. */
export function modelOptionLabel(models: readonly ModelInfo[], id: string): string {
  const found = models.find((model) => model.id === id);
  return found === undefined ? id : `${id} \u00b7 ${formatRate(found.rate)}`;
}

/** Keeps the entries of a model list that have an id and a usable rate. */
export function cleanModels(list: unknown): ModelInfo[] {
  if (!Array.isArray(list)) return [];
  const out: ModelInfo[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (!isModelId(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({
      id: r.id,
      description: typeof r.description === 'string' ? r.description.slice(0, 200) : '',
      rate: typeof r.rate === 'number' && Number.isFinite(r.rate) && r.rate >= 0 ? r.rate : 1,
      effort: Array.isArray(r.effort) ? r.effort.filter((level): level is string => typeof level === 'string') : [],
    });
  }
  return out;
}

/**
 * Merges what a stream reported into the known list. A reported model replaces the rate and the
 * effort levels of the one with its id, and an unknown one is added.
 */
export function mergeModels(known: readonly ModelInfo[], reported: readonly ModelInfo[]): ModelInfo[] {
  const byId = new Map(reported.map((model): [string, ModelInfo] => [model.id, model]));
  const merged = known.map((model) => {
    const fresh = byId.get(model.id);
    byId.delete(model.id);
    return fresh === undefined ? model : { ...model, rate: fresh.rate, effort: fresh.effort, description: model.description || fresh.description };
  });
  return [...merged, ...byId.values()];
}

/**
 * The line that names the model of a session, or undefined when nothing is known. A demo agent has
 * no model. A Kiro IDE chat is not run by this extension, so it has none to show.
 * The stream reports only "auto" when Kiro picks, so that is said plainly.
 */
export function sessionModelLine(session: Session, models: readonly ModelInfo[]): string | undefined {
  if (session.runner === 'demo') return DEMO_MODEL_LABEL;
  if (session.runner !== 'kiro-cli' || session.crew !== undefined) return undefined;
  const id = session.actualModel ?? session.model;
  if (id === undefined || id === '') return undefined;
  let base = id === AUTO_MODEL ? 'auto (picked by Kiro)' : modelOptionLabel(models, id);
  // The stream's model wins, but a difference from what was asked for is said, so it is never a mystery.
  const asked = session.model;
  if (session.actualModel !== undefined && asked !== undefined && asked !== '' && asked !== session.actualModel) {
    base += asked === AUTO_MODEL ? ' (picked by auto)' : `(you asked for ${asked})`;
  }
  return session.effort !== undefined && session.effort !== '' ? `${base} \u00b7 ${session.effort}` : base;
}

/** The short form for a canvas chip: the id and rate, or "auto", or "demo". */
export function sessionModelChip(session: Session, models: readonly ModelInfo[]): string | undefined {
  if (session.runner === 'demo') return 'demo';
  if (session.runner !== 'kiro-cli' || session.crew !== undefined) return undefined;
  const id = session.actualModel ?? session.model;
  if (id === undefined || id === '') return undefined;
  return id === AUTO_MODEL ? 'auto' : modelOptionLabel(models, id);
}

/** A model name for a tooltip: the id and rate, "auto (picked by Kiro)", or "model not known yet". */
export function stageModelText(models: readonly ModelInfo[], id: string | undefined, demo: boolean): string {
  if (demo) return DEMO_MODEL_LABEL;
  if (id === undefined || id === '') return 'model not known yet';
  return id === AUTO_MODEL ? 'auto (picked by Kiro)' : modelOptionLabel(models, id);
}

/** The made-up list the browser preview shows, marked as a demo. */
export const DEMO_MODELS: readonly ModelInfo[] = [
  { id: 'auto', description: 'Models chosen by task for optimal usage and consistent quality', rate: 1, effort: [] },
  { id: 'claude-sonnet-5.5', description: 'Claude Sonnet 5.5', rate: 1.3, effort: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { id: 'claude-opus-5.5', description: 'Claude Opus 5.5', rate: 2, effort: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { id: 'claude-haiku-4.5', description: 'Claude Haiku 4.5', rate: 0.4, effort: [] },
];

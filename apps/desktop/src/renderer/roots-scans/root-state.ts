import { atom } from 'jotai';

export type RootFormValues = { label: string; serverPath: string; exclusions: string };
export type NewRootDraft = RootFormValues;
export const newRootDraftAtom = atom<NewRootDraft>({ label: '', serverPath: '', exclusions: '' });
export type RootEditValues = RootFormValues;

export type RootEditDraft = { id: string; overrides: Partial<RootEditValues> };
export type RootEditPending = { id: string; values: RootEditValues };
export type RootEditPatch = { label?: string; serverPath?: string; exclusions?: Array<string> };

export const rootEditDraftAtom = atom<RootEditDraft | null>(null);
export const rootEditPendingAtom = atom<RootEditPending | null>(null);

export function rootEditValues(
  server: RootEditValues,
  overrides: Partial<RootEditValues>,
  pending: RootEditValues | null,
): RootEditValues {
  return { ...server, ...pending, ...overrides };
}

export function rootEditOverrides(
  values: RootEditValues,
  baseline: RootEditValues,
): Partial<RootEditValues> {
  const overrides: Partial<RootEditValues> = {};
  if (values.label !== baseline.label) {
    overrides.label = values.label;
  }
  if (values.serverPath !== baseline.serverPath) {
    overrides.serverPath = values.serverPath;
  }
  if (values.exclusions !== baseline.exclusions) {
    overrides.exclusions = values.exclusions;
  }
  return overrides;
}

export function rootEditPatch(overrides: Partial<RootEditValues>): RootEditPatch {
  const patch: RootEditPatch = {};
  if (overrides.label !== undefined) {
    patch.label = overrides.label;
  }
  if (overrides.serverPath !== undefined) {
    patch.serverPath = overrides.serverPath;
  }
  if (overrides.exclusions !== undefined) {
    patch.exclusions = overrides.exclusions
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return patch;
}

export function remainingRootEditOverrides(
  overrides: Partial<RootEditValues>,
  submitted: RootEditValues,
): Partial<RootEditValues> {
  const remaining: Partial<RootEditValues> = {};
  if (overrides.label !== undefined && overrides.label !== submitted.label) {
    remaining.label = overrides.label;
  }
  if (overrides.serverPath !== undefined && overrides.serverPath !== submitted.serverPath) {
    remaining.serverPath = overrides.serverPath;
  }
  if (overrides.exclusions !== undefined && overrides.exclusions !== submitted.exclusions) {
    remaining.exclusions = overrides.exclusions;
  }
  return remaining;
}

export function rootEditOverridesAfterFailure(
  submitted: Partial<RootEditValues>,
  current: Partial<RootEditValues>,
  server: RootEditValues,
): Partial<RootEditValues> {
  return rootEditOverrides(rootEditValues(server, { ...submitted, ...current }, null), server);
}

export function sameRootFormValues(current: RootFormValues, submitted: RootFormValues): boolean {
  return (
    current.label === submitted.label &&
    current.serverPath === submitted.serverPath &&
    current.exclusions === submitted.exclusions
  );
}

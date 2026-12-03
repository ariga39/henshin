import { atom } from 'jotai';
import type { EhSettingsValues } from '../domain/library-state.js';

export type EhEdits = Partial<EhSettingsValues>;

export const ehDefaults: EhSettingsValues = {
  site: 'e-hentai.org',
  language: '',
  useThumbnails: false,
  searchGid: false,
  preferOriginalTitle: false,
  additionalTags: false,
  includeExpunged: false,
  interval: 4,
  sendCookiesToEHentai: false,
};

export const ehSettingFields = [
  'site',
  'language',
  'useThumbnails',
  'searchGid',
  'preferOriginalTitle',
  'additionalTags',
  'includeExpunged',
  'interval',
  'sendCookiesToEHentai',
] as const satisfies ReadonlyArray<keyof EhSettingsValues>;

export const ehDraftAtom = atom<EhEdits>({});
export const ehPendingAtom = atom<EhEdits | null>(null);

export function ehValues(
  server: Partial<EhSettingsValues> | undefined,
  pending: EhEdits | null,
  draft: EhEdits,
): EhSettingsValues {
  return { ...ehDefaults, ...server, ...pending, ...draft };
}

export function ehEdits(values: EhSettingsValues, baseline: EhSettingsValues): EhEdits {
  const edits: EhEdits = {};
  for (const field of ehSettingFields) {
    if (values[field] !== baseline[field]) {
      Object.assign(edits, { [field]: values[field] });
    }
  }
  return edits;
}

export function remainingEhEdits(draft: EhEdits, submitted: EhEdits): EhEdits {
  const remaining: EhEdits = {};
  for (const field of ehSettingFields) {
    if (!(field in draft) || (field in submitted && draft[field] === submitted[field])) {
      continue;
    }
    Object.assign(remaining, { [field]: draft[field] });
  }
  return remaining;
}

export function ehEditsAfterFailure(
  submitted: EhEdits,
  current: EhEdits,
  server: EhSettingsValues,
): EhEdits {
  return ehEdits(ehValues(server, null, { ...submitted, ...current }), server);
}

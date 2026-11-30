import { atom } from 'jotai';
import type { EhSettingsValues } from '../domain/library-state.js';
import { rebaseEhSettingsDraft } from '../domain/library-state.js';

export type EhDraft = {
  ehSettings: EhSettingsValues;
  ehBaseline: EhSettingsValues;
  ehOrigin: string;
};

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

export const ehDraftAtom = atom<EhDraft>({
  ehSettings: ehDefaults,
  ehBaseline: ehDefaults,
  ehOrigin: '',
});

export function resetEhDraftForOrigin(origin: string, values = ehDefaults): EhDraft {
  return { ehSettings: values, ehBaseline: values, ehOrigin: origin };
}

export function ehSettingsDraftIsDirty(current: EhDraft): boolean {
  return !sameValues(current.ehSettings, current.ehBaseline);
}

export function adoptEhSettingsQuery(current: EhDraft, origin: string, values: EhSettingsValues): EhDraft {
  if ((current.ehOrigin && current.ehOrigin !== origin) || ehSettingsDraftIsDirty(current)) { return current; }
  return resetEhDraftForOrigin(origin, values);
}

export function reconcileEhSaveResult(
  current: EhDraft,
  activeOrigin: string,
  resultOrigin: string,
  submitted: EhSettingsValues,
  updated: EhSettingsValues,
  clearCredentials = false,
): EhDraft {
  if (clearCredentials || activeOrigin !== resultOrigin || current.ehOrigin !== resultOrigin) { return current; }
  const ehSettings = rebaseEhSettingsDraft(current.ehSettings, submitted, updated);
  if (sameValues(ehSettings, current.ehSettings) && sameValues(updated, current.ehBaseline)) { return current; }
  return { ehSettings, ehBaseline: updated, ehOrigin: resultOrigin };
}

function sameValues(left: EhSettingsValues, right: EhSettingsValues): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

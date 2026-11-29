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

export function resetEhDraftForOrigin(_current: EhDraft, origin: string): EhDraft {
  return { ehSettings: ehDefaults, ehBaseline: ehDefaults, ehOrigin: origin };
}

export function rebaseEhDraftForOrigin(current: EhDraft, activeOrigin: string, resultOrigin: string, updated: EhSettingsValues): EhDraft {
  if (activeOrigin !== resultOrigin) { return current; }
  if (current.ehOrigin !== resultOrigin) {
    return {
      ...current,
      ehSettings: current.ehOrigin
        ? updated
        : rebaseEhSettingsDraft(current.ehSettings, current.ehBaseline, updated),
      ehBaseline: updated,
      ehOrigin: resultOrigin,
    };
  }
  if (JSON.stringify(current.ehBaseline) === JSON.stringify(updated)) { return current; }
  return {
    ...current,
    ehSettings: rebaseEhSettingsDraft(current.ehSettings, current.ehBaseline, updated),
    ehBaseline: updated,
  };
}

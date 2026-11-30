import { atom } from 'jotai';
import type { EhSettingsValues } from '../domain/library-state.js';

export type EhDraft = {
  ehOrigin: string;
  ehBaseline: EhSettingsValues;
  ehDirty: Partial<EhSettingsValues>;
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

export const ehDraftAtom = atom<EhDraft>({
  ehOrigin: '',
  ehBaseline: ehDefaults,
  ehDirty: {},
});

export function resetEhDraftForOrigin(origin: string, baseline = ehDefaults): EhDraft {
  return { ehOrigin: origin, ehBaseline: baseline, ehDirty: {} };
}

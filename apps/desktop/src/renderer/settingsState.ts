import { atom } from 'jotai';
import type { ReaderProfile } from '../shared/ipc.js';
import type { EhSettingsValues } from './libraryState.js';

export type SettingsDraft = {
  connectionUrl: string;
  connectionInitialized: boolean;
  ehSettings: EhSettingsValues;
  ehBaseline: EhSettingsValues;
  ehOrigin: string;
  reader: ReaderProfile;
  readerArgs: string;
  readerInitialized: boolean;
};

const initialSettings: SettingsDraft = {
  connectionUrl: '',
  connectionInitialized: false,
  ehSettings: {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  },
  ehBaseline: {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  },
  ehOrigin: '',
  reader: { id: '', name: '', mode: 'executable', executable: '', args: [], isDefault: true },
  readerArgs: '',
  readerInitialized: false,
};

export const settingsDraftAtom = atom(initialSettings);

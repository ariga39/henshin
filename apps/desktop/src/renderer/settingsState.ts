import { atom } from 'jotai';
import type { ReaderProfile } from '../shared/ipc.js';
import type { EhSettingsValues } from './libraryState.js';
import { rebaseEhSettingsDraft, sameServerOrigin } from './libraryState.js';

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

export function createInitialSettingsDraft(): SettingsDraft {
  const initialEhSettings: EhSettingsValues = {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  };
  return {
    connectionUrl: '',
    connectionInitialized: false,
    ehSettings: initialEhSettings,
    ehBaseline: initialEhSettings,
    ehOrigin: '',
    reader: { id: crypto.randomUUID(), name: '', mode: 'executable', executable: '', args: [], isDefault: true },
    readerArgs: '',
    readerInitialized: false,
  };
}

export const settingsDraftAtom = atom(createInitialSettingsDraft());

export function canChangeServer(
  currentUrl: string,
  nextUrl: string,
  confirmDraftDiscard: () => boolean,
): boolean {
  return sameServerOrigin(currentUrl, nextUrl) || confirmDraftDiscard();
}

export function resetEhDraftForOrigin(current: SettingsDraft, origin: string): SettingsDraft {
  const defaults: EhSettingsValues = {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  };
  return {
    ...current,
    ehSettings: defaults,
    ehBaseline: defaults,
    ehOrigin: origin,
  };
}

export async function refreshOptionalEhSettings(refresh: () => Promise<void>): Promise<void> {
  try { await refresh(); } catch { /* Older servers may not expose this endpoint. */ }
}

export function rebaseEhDraftForOrigin(
  current: SettingsDraft,
  activeOrigin: string,
  resultOrigin: string,
  updated: EhSettingsValues,
): SettingsDraft {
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

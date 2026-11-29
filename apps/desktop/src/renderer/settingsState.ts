import { atom } from 'jotai';
import type { ReaderProfile } from '../shared/ipc.js';
import type { EhSettingsValues } from './libraryState.js';
import { rebaseEhSettingsDraft, sameServerOrigin } from './libraryState.js';

export type ConnectionDraft = {
  connectionUrl: string;
  connectionInitialized: boolean;
};

export type EhDraft = {
  ehSettings: EhSettingsValues;
  ehBaseline: EhSettingsValues;
  ehOrigin: string;
};

export type ReaderDraft = {
  reader: ReaderProfile;
  readerArgs: string;
  readerInitialized: boolean;
};

export type SettingsDraft = ConnectionDraft & EhDraft & ReaderDraft;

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

const initialDraft = createInitialSettingsDraft();
export const connectionDraftAtom = atom<ConnectionDraft>({
  connectionUrl: initialDraft.connectionUrl,
  connectionInitialized: initialDraft.connectionInitialized,
});
export const ehDraftAtom = atom<EhDraft>({
  ehSettings: initialDraft.ehSettings,
  ehBaseline: initialDraft.ehBaseline,
  ehOrigin: initialDraft.ehOrigin,
});
export const readerDraftAtom = atom<ReaderDraft>({
  reader: initialDraft.reader,
  readerArgs: initialDraft.readerArgs,
  readerInitialized: initialDraft.readerInitialized,
});

export function canChangeServer(
  currentUrl: string,
  nextUrl: string,
  confirmDraftDiscard: () => boolean,
): boolean {
  return sameServerOrigin(currentUrl, nextUrl) || confirmDraftDiscard();
}

export function resetEhDraftForOrigin(current: EhDraft, origin: string): EhDraft {
  const defaults: EhSettingsValues = {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  };
  return {
    ehSettings: defaults,
    ehBaseline: defaults,
    ehOrigin: origin,
  };
}

export async function refreshOptionalEhSettings(refresh: () => Promise<void>): Promise<void> {
  try { await refresh(); } catch { /* Older servers may not expose this endpoint. */ }
}

export function rebaseEhDraftForOrigin(
  current: EhDraft,
  activeOrigin: string,
  resultOrigin: string,
  updated: EhSettingsValues,
): EhDraft {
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

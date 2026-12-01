import { atom } from 'jotai';
import { sameServerOrigin } from '../domain/library-state.js';

export type ConnectionDraft = {
  connectionUrl: string;
  connectionInitialized: boolean;
};

export const connectionDraftAtom = atom<ConnectionDraft>({
  connectionUrl: '',
  connectionInitialized: false,
});

export const connectionSavePendingAtom = atom(false);

export function canChangeServer(
  currentUrl: string,
  nextUrl: string,
  confirmDraftDiscard: () => boolean,
): boolean {
  return sameServerOrigin(currentUrl, nextUrl) || confirmDraftDiscard();
}

export async function refreshOptionalEhSettings(refresh: () => Promise<void>): Promise<void> {
  try {
    await refresh();
  } catch {
    /* Older servers may not expose this endpoint. */
  }
}

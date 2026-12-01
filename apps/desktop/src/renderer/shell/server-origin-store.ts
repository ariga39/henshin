import { createStore } from 'jotai';

export const createServerOriginStore = createStore;

export function serverOriginFromUrl(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

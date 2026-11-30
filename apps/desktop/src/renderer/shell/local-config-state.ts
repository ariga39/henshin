import { atom } from 'jotai';
import type { DesktopConfigView } from '../../shared/ipc.js';

export const emptyDesktopConfig: DesktopConfigView = {
  connection: { url: '', tokenConfigured: false },
  mappings: {},
  readers: [],
};

export const desktopConfigAtom = atom<DesktopConfigView>(emptyDesktopConfig);
export const desktopConfigStatusAtom = atom<'loading' | 'ready' | 'error'>('loading');

export const loadDesktopConfig = () => window.henshin.getConfig();

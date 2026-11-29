import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider as JotaiProvider } from 'jotai';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { ConnectionSettings } from './connection-settings.js';
import { EhSettings } from './eh-settings.js';
import { ReaderSettings } from './reader-settings.js';
import { RootMappings } from './root-mappings.js';
import type { DesktopBridge, DesktopConfigView, ReaderProfile } from '../shared/ipc.js';
import type { EhSettings as EhSettingsData, Root } from './queryOptions.js';

const config: DesktopConfigView = {
  connection: { url: 'http://127.0.0.1:4317', tokenConfigured: true },
  mappings: { 'demo-root': '/media/demo-comics' },
  readers: [{ id: 'demo-reader', name: 'Demo Reader', mode: 'executable', executable: '/usr/bin/demo-reader', args: ['--open'], isDefault: true }],
};
const root: Root = { id: 'demo-root', label: 'Comics', serverPath: '/srv/comics', exclusions: ['.staging'] };
const eh: EhSettingsData = {
  site: 'e-hentai.org', credentialsConfigured: true, language: 'English', useThumbnails: true,
  searchGid: true, preferOriginalTitle: false, additionalTags: true, includeExpunged: false,
  interval: 4, sendCookiesToEHentai: false,
};

function StoryHarness({ children }: { children: ReactNode }) {
  const client = useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }), []);
  let currentConfig = config;
  let currentEh = { ...eh };
  const bridge = {
    getConfig: async () => currentConfig,
    saveConfig: async (next: DesktopConfigView) => { currentConfig = next; return next; },
    saveReaders: async (readers: Array<ReaderProfile>) => { currentConfig = { ...currentConfig, readers }; return readers; },
    mapRoot: async (_id: string, folder: string) => { currentConfig = { ...currentConfig, mappings: { ...currentConfig.mappings, 'demo-root': folder } }; return currentConfig.mappings; },
    chooseDirectory: async () => '/media/demo-comics',
    chooseExecutable: async () => '/usr/bin/demo-reader',
    request: async (path: string, method?: string, body?: unknown) => {
      if (path === '/api/roots') return { roots: [root] };
      if (path === '/api/settings/eh' && method === 'PUT') {
        const update = body as Partial<EhSettingsData> & { cookieHeader?: string; clearCredentials?: boolean };
        currentEh = { ...currentEh, ...update, credentialsConfigured: update.clearCredentials ? false : Boolean(update.cookieHeader) || currentEh.credentialsConfigured };
        return currentEh;
      }
      if (path === '/api/settings/eh') return currentEh;
      if (path === '/api/health') return { serverId: 'demo-server', version: '1.0.0' };
      return {};
    },
  } as unknown as DesktopBridge;
  Object.assign(window, { henshin: bridge });
  return <QueryClientProvider client={client}><JotaiProvider>{children}</JotaiProvider></QueryClientProvider>;
}

const meta = { title: 'Settings/Sections', parameters: { layout: 'fullscreen' } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Connection: Story = { render: () => <StoryHarness><div className="content"><ConnectionSettings confirmDraftDiscard={() => true} /></div></StoryHarness> };
export const GalleryPreferencesAndCredentials: Story = { render: () => <StoryHarness><div className="content max-w-2xl"><EhSettings /></div></StoryHarness> };
export const Reader: Story = { render: () => <StoryHarness><div className="content"><ReaderSettings /></div></StoryHarness> };
export const Mapping: Story = { render: () => <StoryHarness><div className="content"><RootMappings /></div></StoryHarness> };

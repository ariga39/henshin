import type { Meta, StoryObj } from '@storybook/react';
import { SettingsPageView } from './settings-page.js';
import type { SettingsPageViewProps } from './settings-page.js';

const base: SettingsPageViewProps = {
  config: {
    connection: { url: 'http://127.0.0.1:4317', tokenConfigured: true },
    mappings: { 'demo-root': '/media/demo-comics' },
    readers: [{ id: 'demo-reader', name: 'Demo Reader', mode: 'executable', executable: '/usr/bin/demo-reader', args: ['--open'], isDefault: true }],
  },
  roots: [{ id: 'demo-root', label: 'Comics', serverPath: '/srv/comics', exclusions: ['.staging'] }],
  connectionUrl: 'http://127.0.0.1:4317', setConnectionUrl: () => undefined,
  token: '', setToken: () => undefined, health: 'Connected to demo-server · v1.0.0', onTestConnection: () => undefined,
  ehSettings: {
    site: 'e-hentai.org', credentialsConfigured: true, language: 'English', useThumbnails: true,
    searchGid: true, preferOriginalTitle: false, additionalTags: true, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  },
  setEhValue: () => undefined, ehCookieHeader: '', setEhCookieHeader: () => undefined,
  ehMessage: '', onSaveEh: () => undefined, onClearCredentials: () => undefined,
  onChooseLocalFolder: () => undefined,
  reader: { id: 'demo-reader', name: 'Demo Reader', mode: 'executable', executable: '/usr/bin/demo-reader', args: ['--open'], isDefault: true },
  setReader: () => undefined, readerArgs: '--open', setReaderArgs: () => undefined,
  onChooseExecutable: () => undefined, onSaveReader: () => undefined, onAddReader: () => undefined,
  onSaveReaderList: () => undefined, readerMessage: '',
};

const meta = {
  title: 'Settings/Page',
  component: SettingsPageView,
  parameters: { layout: 'fullscreen' },
  args: base,
} satisfies Meta<typeof SettingsPageView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {};

export const Disconnected: Story = {
  args: {
    ...base,
    config: { connection: { url: '', tokenConfigured: false }, mappings: {}, readers: [] },
    roots: [], connectionUrl: '', health: '',
    ehSettings: { ...base.ehSettings, credentialsConfigured: false },
    reader: { id: 'draft-reader', name: 'Unfinished reader', mode: 'system', args: [], isDefault: true },
    readerArgs: '',
  },
};

export const SystemReaderAndUnmappedRoot: Story = {
  args: {
    ...base,
    config: { ...base.config, mappings: {} },
    reader: { id: 'system-reader', name: 'System Viewer', mode: 'system', args: [], isDefault: true },
    readerArgs: '',
  },
};

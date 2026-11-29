import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore, useAtom } from 'jotai';
import { createHashHistory, createRoute, createRouter, createRootRoute, Outlet, redirect, RouterProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { BatchSummary } from './batch-summary.js';
import { batchNavigationLockAtom, errorAtom, noticeAtom } from './appState.js';
import { canAttachSingleVersionSource, clampLibraryOffset, currentRefreshPoll, effectiveTagOrigins, effectiveTitle, ehBatchLookupBody, ehBatchResultMessage, ehLookupBody, ehLookupMessage, ehSettingsUpdateBody, entryDraft, entryPatch, entryPath, isComposingEnter, isCurrentConnectionRequest, isCurrentSelection, libraryQuery, nextConnectionRequestIdentity, personalEditorDisabled, rebaseEhSettingsDraft, refreshEntryDraft, runEhLookupBatch, sameServerOrigin, serverOriginOf, shouldRefreshOnTabChange, shouldRemoveVersionFromAutoFilter, updateEntryDraft } from './libraryState.js';
import type { ConnectionRequestIdentity, EhBatchProgress, EntryDraft, EhSettingsValues, View } from './libraryState.js';
import { attachVersionBody, attachVersionPath, batchEhLookup, defaultVersionId, isCurrentVersionAction, mergeVersionDetails, versionPath } from '../shared/versions.js';
import type { DesktopBridge, DesktopConfigView, ReaderProfile } from '../shared/ipc.js';

declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type Root = {
  id: string;
  label: string;
  serverPath: string;
  exclusions: Array<string>;
};
type Entry = {
  id: string;
  rootId: string;
  relativePath: string;
  status: string;
  title: string;
  customTitle?: string;
  ehTitle?: string;
  ehTitleJpn?: string;
  pageCount: number;
  coverKey?: string;
  openCount: number;
  lastOpenedAt?: number | null;
  note?: string;
  effectiveTitle?: string;
  ehDisplayTitle?: string;
  tags?: Array<string>;
  ehTags?: Array<string>;
  localTags?: Array<string>;
  hiddenTags?: Array<string>;
  ehGid?: string;
  ehToken?: string;
  ehDomain?: string;
  ehBindSource?: 'auto' | 'manual' | null;
  ehRefreshedAt?: number | null;
  ehError?: string | null;
  coverSha1?: string | null;
  indexError?: string | null;
  versionId?: string;
  versions?: Array<Entry>;
};

type EhCandidate = { gid: string; token: string; domain: string; url: string; title: string };
type EhSettings = EhSettingsValues & { credentialsConfigured: boolean };
type Reader = ReaderProfile;
type Config = DesktopConfigView;
type Scan = {
  id: string;
  rootId: string;
  status: string;
  found: number;
  indexed: number;
  errors: number | Array<string>;
};

const desktopConfigQueryKey = ['desktop', 'config'] as const;
const rootsQueryOptions = (serverOrigin: string) => ({
  queryKey: ['server', serverOrigin, 'roots'] as const,
  queryFn: async () => (await window.henshin.request<{ roots: Array<Root> }>('/api/roots')).roots,
});
const scansQueryOptions = (serverOrigin: string) => ({
  queryKey: ['server', serverOrigin, 'scans'] as const,
  queryFn: async () => (await window.henshin.request<{ scans: Array<Scan> }>('/api/scans')).scans,
});

const defaultEhSettings: EhSettings = {
  site: 'e-hentai.org', credentialsConfigured: false, language: '', useThumbnails: false,
  searchGid: false, preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
  interval: 4, sendCookiesToEHentai: false,
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  return window.henshin.request<T>(url, method, body);
}

const formatTimestamp = (seconds?: number | null) =>
  seconds ? new Date(seconds * 1000).toLocaleString() : 'Never';

const scanErrorCount = (errors: Scan['errors']) =>
  typeof errors === 'number' ? errors : errors.length;

const emptyConfig: Config = {
  connection: { url: '', tokenConfigured: false },
  mappings: {},
  readers: [],
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});
const appStateStore = createStore();

const routeByView: Record<View, '/library' | '/roots' | '/settings'> = {
  Library: '/library',
  'Roots & Scans': '/roots',
  Settings: '/settings',
};

const viewByPath = new Map<string, View>([
  ['/library', 'Library'],
  ['/roots', 'Roots & Scans'],
  ['/settings', 'Settings'],
]);

function App() {
  const router = useRouter();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const tab = viewByPath.get(pathname) ?? 'Library';
  const queryClient = useQueryClient();
  const [notice, setNotice] = useAtom(noticeAtom);
  const [error, setError] = useAtom(errorAtom);
  const [batchNavigationLocked, setBatchNavigationLocked] = useAtom(batchNavigationLockAtom);
  const configHydrated = useRef(false);
  const configQuery = useQuery({
    queryKey: desktopConfigQueryKey,
    queryFn: () => window.henshin.getConfig(),
    staleTime: Infinity,
  });
  const config = configQuery.data ?? emptyConfig;
  const [connectionUrl, setConnectionUrl] = useState('');
  const [token, setToken] = useState('');
  const [health, setHealth] = useState('');
  const serverOrigin = serverOriginOf(config.connection.url);
  const connectionRequestIdentity = useRef<ConnectionRequestIdentity>({ origin: serverOrigin, generation: 0 });
  const rootsQuery = useQuery({
    ...rootsQueryOptions(serverOrigin),
    enabled: Boolean(serverOrigin),
  });
  const scansQuery = useQuery({
    ...scansQueryOptions(serverOrigin),
    enabled: Boolean(serverOrigin),
  });
  const roots = rootsQuery.data ?? [];
  const scans = scansQuery.data ?? [];
  const scanStatus = scans.map((scanItem) => `${scanItem.id}:${scanItem.status}`).join(',');
  const [entries, setEntries] = useState<Array<Entry>>([]);
  const [batchSelectedIds, setBatchSelectedIds] = useState<Array<string>>([]);
  const [ehBatchProgress, setEhBatchProgress] = useState<EhBatchProgress | null>(null);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const selectedVersionIdRef = useRef('');
  const versionSelectionGeneration = useRef(0);
  const [attachQuery, setAttachQuery] = useState('');
  const [attachTargets, setAttachTargets] = useState<Array<Entry>>([]);
  const [attachSearched, setAttachSearched] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const selectedEntryId = selected?.id;
  const selectedVersion = selected?.versions?.find((version) => version.versionId === selectedVersionId) ?? selected?.versions?.[0] ?? selected;
  const selectedEntryIdRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const [savingEntryId, setSavingEntryId] = useState<string | null>(null);
  const [attachingEntryId, setAttachingEntryId] = useState<string | null>(null);
  const personalDetailsDisabled = draft ? personalEditorDisabled(draft.entryId, savingEntryId, attachingEntryId) : false;
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [includeTags, setIncludeTags] = useState<Array<string>>([]);
  const [excludeTags, setExcludeTags] = useState<Array<string>>([]);
  const [tagInput, setTagInput] = useState('');
  const [tagMode, setTagMode] = useState<'include' | 'exclude'>('include');
  const [tagSuggestions, setTagSuggestions] = useState<Array<string>>([]);
  const [sort, setSort] = useState('added');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [editTag, setEditTag] = useState('');
  const [rootId, setRootId] = useState('');
  const [status, setStatus] = useState('active');
  const [ehBindSource, setEhBindSource] = useState<'' | 'auto'>('');
  const [readerId, setReaderId] = useState('');
  const [ehQuery, setEhQuery] = useState('');
  const [ehUrl, setEhUrl] = useState('');
  const [ehCandidates, setEhCandidates] = useState<Array<EhCandidate>>([]);
  const [ehBusy, setEhBusy] = useState(false);
  const [ehMessage, setEhMessage] = useState('');
  const [ehSettings, setEhSettings] = useState<EhSettings>(defaultEhSettings);
  const ehSettingsBaseline = useRef<EhSettings>(defaultEhSettings);
  const [ehLookupSite, setEhLookupSite] = useState<'' | EhSettings['site']>('');
  const [ehCookieHeader, setEhCookieHeader] = useState('');
  const [ehSettingsMessage, setEhSettingsMessage] = useState('');
  const [newRoot, setNewRoot] = useState({
    label: '',
    serverPath: '',
    exclusions: '',
  });
  const [rootEdit, setRootEdit] = useState<{
    id: string;
    label: string;
    exclusions: string;
  } | null>(null);
  const [reader, setReader] = useState<Reader>({
    id: crypto.randomUUID(),
    name: '',
    mode: 'executable',
    executable: '',
    args: [],
    isDefault: true,
  });
  const [readerArgs, setReaderArgs] = useState('');
  const refreshGeneration = useRef(0);
  const selectionGeneration = useRef(0);
  const batchRunning = useRef(false);
  const batchCancelled = useRef(false);
  const batchWait = useRef<{ timer: ReturnType<typeof setTimeout>; resolve: () => void } | null>(null);
  const refreshCurrentRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const navigateToTab = (nextTab: View) => {
    const refreshLibrary = shouldRefreshOnTabChange(tab, nextTab, Boolean(config.connection.url));
    void router.navigate({ to: routeByView[nextTab] });
    if (refreshLibrary) {
      void refreshCurrentRef.current();
    }
  };

  const saveConnection = async (
    nextConfig: Config,
    nextToken = token,
  ): Promise<Config> => {
    const saved = await window.henshin.saveConfig({
      ...nextConfig,
      connection: { ...nextConfig.connection, token: nextToken },
    });
    if (!sameServerOrigin(config.connection.url, saved.connection.url)) {
      connectionRequestIdentity.current = nextConnectionRequestIdentity(
        connectionRequestIdentity.current,
        serverOriginOf(saved.connection.url),
      );
      queryClient.clear();
      refreshGeneration.current += 1;
      selectionGeneration.current += 1;
      selectedEntryIdRef.current = null;
      setEntries([]);
      setSelected(null);
      setSelectedVersionId('');
      selectedVersionIdRef.current = '';
      versionSelectionGeneration.current += 1;
      setAttachTargets([]);
      setRootId('');
      setOffset(0);
      setTotal(0);
      setDraft(null);
      setTagSuggestions([]);
      ehSettingsBaseline.current = defaultEhSettings;
      setEhSettings(defaultEhSettings);
      setEhCookieHeader('');
      setEhSettingsMessage('');
      setHealth('');
    }
      queryClient.setQueryData(desktopConfigQueryKey, saved);
    setConnectionUrl(saved.connection.url);
    setToken('');
    return saved;
  };

  const refresh = async (rootFilter = rootId, pageOffset = offset, connectionOrigin = serverOrigin) => {
    const generation = ++refreshGeneration.current;
    setError('');
    try {
      const filters = { q: query, includeTags, excludeTags, rootId: rootFilter, status, sort, limit: 100, offset: pageOffset };
      const queryString = libraryQuery(ehBindSource ? { ...filters, ehBindSource } : filters);
      await Promise.all([
        queryClient.fetchQuery(rootsQueryOptions(connectionOrigin)),
        queryClient.fetchQuery(scansQueryOptions(connectionOrigin)),
      ]);
      if (generation !== refreshGeneration.current) {
        return;
      }
      const entryResult = await call<{ entries: Array<Entry>; total: number }>(`/api/entries?${queryString}`);
      if (generation !== refreshGeneration.current) {
        return;
      }
      setEntries(entryResult.entries);
      const pageEntryIds = new Set(entryResult.entries.map((entry) => entry.id));
      setBatchSelectedIds((current) => current.filter((id) => pageEntryIds.has(id)));
      setTotal(entryResult.total);
      const selectedId = selectedEntryIdRef.current;
      if (selectedId) {
        const selectionVersion = selectionGeneration.current;
        let refreshedEntry: Entry;
        try {
          refreshedEntry = await call<Entry>(entryPath(selectedId));
        } catch (error_) {
          if (generation === refreshGeneration.current
            && isCurrentSelection(selectedId, selectedEntryIdRef.current, selectionVersion, selectionGeneration.current)) {
            setError(errorMessage(error_));
          }
          return;
        }
        if (generation !== refreshGeneration.current
          || !isCurrentSelection(selectedId, selectedEntryIdRef.current, selectionVersion, selectionGeneration.current)) {
            return;
          }
        if (refreshedEntry) {
          setSelected((current) => current?.id === selectedId ? refreshedEntry : current);
          setDraft((current) => refreshEntryDraft(current, refreshedEntry));
        }
      }
    } catch (error_) {
      if (generation === refreshGeneration.current) {
        setError(errorMessage(error_));
      }
    }
  };
  refreshCurrentRef.current = () => refresh();

  const loadEhSettings = async (requestIdentity = connectionRequestIdentity.current) => {
    try {
      const settings = await window.henshin.request<EhSettings>('/api/settings/eh');
      if (!isCurrentConnectionRequest(requestIdentity, connectionRequestIdentity.current)) {
        return;
      }
      ehSettingsBaseline.current = settings;
      setEhSettings(settings);
    } catch { /* Older servers may not expose this endpoint. */ }
  };

  const loadTagSuggestions = async (requestIdentity = connectionRequestIdentity.current) => {
    try {
      const result = await call<{ tags: Array<string> }>('/api/tags');
      if (isCurrentConnectionRequest(requestIdentity, connectionRequestIdentity.current)) {
        setTagSuggestions(result.tags);
      }
    } catch { /* Existing suggestions remain usable when tag loading fails. */ }
  };

  useEffect(() => {
    const savedConfig = configQuery.data;
    if (savedConfig && !configHydrated.current) {
      configHydrated.current = true;
      connectionRequestIdentity.current = {
        origin: serverOriginOf(savedConfig.connection.url),
        generation: connectionRequestIdentity.current.generation,
      };
      setConnectionUrl(savedConfig.connection.url);
      if (savedConfig.connection.url) {
        void refreshCurrentRef.current();
        void loadEhSettings();
      }
      const defaultReader =
        savedConfig.readers.find((candidate) => candidate.isDefault) ??
        savedConfig.readers[0];
      if (defaultReader) {
        setReader(defaultReader);
        setReaderArgs(defaultReader.args.join('\n'));
      }
    }
  }, [configQuery.data]);

  useEffect(() => {
    setBatchSelectedIds([]);
    if (config.connection.url) {
      void refreshCurrentRef.current();
    }
  }, [config.connection.url, status, rootId, query, includeTags, excludeTags, sort, offset, ehBindSource]);

  useEffect(() => {
    if (composing) {
      return;
    }
    const timer = setTimeout(() => {
      if (query !== searchText.trim()) { setQuery(searchText.trim()); setOffset(0); }
    }, 200);
    return () => clearTimeout(timer);
  }, [query, searchText, composing]);

  useEffect(() => {
    if (!config.connection.url) {
      return;
    }
    void loadTagSuggestions(connectionRequestIdentity.current);
  }, [config.connection.url, entries.length, selectedEntryId, scanStatus]);

  const hasRunningScan = scans.some((scanItem) => scanItem.status === 'running');
  useEffect(() => {
    if (!hasRunningScan) {
      return;
    }

    const timer = setInterval(currentRefreshPoll(refreshCurrentRef), 1300);
    return () => clearInterval(timer);
  }, [hasRunningScan]);

  const testConnection = async () => {
    setError('');
    const sameServer = sameServerOrigin(config.connection.url, connectionUrl);
    if (!sameServer && !confirmDraftDiscard()) {
      return;
    }
    try {
      const savedConfig = await saveConnection(
        { ...config, connection: { ...config.connection, url: connectionUrl } },
        token,
      );
      const result = await call<{ serverId: string; version: string }>(
        '/api/health',
      );
      setHealth(`Connected to ${result.serverId} · v${result.version}`);
      setNotice('Connection tested successfully.');
      if (sameServer) {
        await refreshCurrentRef.current();
      }
      else {
        await refresh('', 0, new URL(savedConfig.connection.url).origin);
      }
      await loadEhSettings();
    } catch (error_) {
      setHealth('');
      setError(errorMessage(error_));
    }
  };

  const addRoot = async () => {
    try {
      await call('/api/roots', 'POST', {
        label: newRoot.label,
        serverPath: newRoot.serverPath,
        exclusions: newRoot.exclusions
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      setNewRoot({ label: '', serverPath: '', exclusions: '' });
      await refresh();
      setNotice('Root added.');
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const saveEhSettings = async (clearCredentials = false) => {
    setEhSettingsMessage('');
    const requestIdentity = connectionRequestIdentity.current;
    const baseline = ehSettingsBaseline.current;
    const cookieHeader = ehCookieHeader;
    const body = ehSettingsUpdateBody(ehSettings, baseline, clearCredentials, cookieHeader);
    if (!clearCredentials && Object.keys(body).length === 0) {
      setEhSettingsMessage('No settings changes to save.');
      return;
    }
    try {
      const updated = await window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', {
        ...body,
      });
      if (!isCurrentConnectionRequest(requestIdentity, connectionRequestIdentity.current)) {
        return;
      }
      ehSettingsBaseline.current = updated;
      setEhSettings((current) => ({
        ...rebaseEhSettingsDraft(current, baseline, updated),
        credentialsConfigured: updated.credentialsConfigured,
      }));
      if (!clearCredentials) {
        setEhCookieHeader((current) => current === cookieHeader ? '' : current);
      }
      setEhSettingsMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error_) {
      if (isCurrentConnectionRequest(requestIdentity, connectionRequestIdentity.current)) {
        setEhSettingsMessage(errorMessage(error_));
      }
    }
  };

  const startScan = async (id: string) => {
    try {
      await call(`/api/roots/${encodeURIComponent(id)}/scan`, 'POST');
      await refresh();
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const saveReader = async () => {
    try {
      const savedReader = {
        ...reader,
        args: reader.mode === 'system' ? [] : readerArgs.split('\n').filter(Boolean),
      };
      const readers = [
        ...config.readers
          .filter((candidate) => candidate.id !== savedReader.id)
          .map((candidate) => ({
            ...candidate,
            isDefault: savedReader.isDefault ? false : candidate.isDefault,
          })),
        savedReader,
      ];
      const savedReaders = await window.henshin.saveReaders(readers);
      queryClient.setQueryData<Config>(desktopConfigQueryKey, (current) => current
        ? { ...current, readers: savedReaders }
        : current);
      setReader(savedReader);
      setNotice('Reader saved on this device.');
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const openEntry = async (entry: Entry) => {
    setError('');
    try {
      const result = await window.henshin.openEntry({
        id: entry.id,
        rootId: entry.rootId,
        relativePath: entry.relativePath,
        versionId: entry.versionId || selectedVersionId || entry.id,
        readerId,
      });
      if (result.warning) {
        setNotice(result.warning);
        return;
      }

      setNotice('Reader launched. Open count updated.');
      await refreshCurrentRef.current();
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const addReader = () => {
    const newReader: Reader = {
      id: crypto.randomUUID(),
      name: '',
      mode: 'executable',
      executable: '',
      args: [],
      isDefault: config.readers.length === 0,
    };
    setReader(newReader);
    setReaderArgs('');
  };

  const chooseLocalFolder = async (id: string) => {
    setError('');
    setNotice('');
    try {
      const folder = await window.henshin.chooseDirectory();
      if (!folder) {
        return;
      }

      const mappings = await window.henshin.mapRoot(id, folder);
      queryClient.setQueryData<Config>(desktopConfigQueryKey, (current) => current
        ? { ...current, mappings }
        : current);
      setNotice('Local folder mapping saved on this device.');
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const saveReaderList = async (readers: Array<Reader>) => {
    setError('');
    setNotice('');
    try {
      const savedReaders = await window.henshin.saveReaders(readers);
      queryClient.setQueryData<Config>(desktopConfigQueryKey, (current) => current
        ? { ...current, readers: savedReaders }
        : current);
      setNotice('Reader settings saved on this device.');
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const removeRoot = async (root: Root) => {
    const accepted = confirm(
      `Remove root “${root.label}” from Henshin? Files are not changed.`,
    );
    if (!accepted) {
      return;
    }

    try {
      await call(`/api/roots/${encodeURIComponent(root.id)}`, 'DELETE');
      await refresh();
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const saveRootEdit = async () => {
    if (!rootEdit) {
      return;
    }
    try {
      await call(`/api/roots/${encodeURIComponent(rootEdit.id)}`, 'PATCH', {
        label: rootEdit.label,
        exclusions: rootEdit.exclusions
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      setRootEdit(null);
      await refresh();
      setNotice('Root updated.');
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  const addFilterTag = () => {
    const tag = tagInput.trim();
    if (!tag) {
      return;
    }
    if (tagMode === 'include') {
      setIncludeTags((tags) => tags.includes(tag) ? tags : [...tags, tag]);
    }
    else {
      setExcludeTags((tags) => tags.includes(tag) ? tags : [...tags, tag]);
    }
    setOffset(0); setTagInput('');
  };

  const confirmDraftDiscard = () =>
    !draft?.dirty || window.confirm('Discard unsaved personal changes?');

  const selectEntry = async (entry: Entry) => {
    if (!confirmDraftDiscard()) {
      return;
    }
    const generation = ++selectionGeneration.current;
    versionSelectionGeneration.current += 1;
    selectedVersionIdRef.current = '';
    selectedEntryIdRef.current = entry.id;
    setSelected(null);
    setSelectedVersionId('');
    setDraft(null);
    setEhBusy(false);
    setEhCandidates([]); setEhMessage(''); setEhUrl(''); setEhQuery(''); setEhLookupSite('');
    setSavingEntryId(null);
    try {
      const detail = await call<Entry>(entryPath(entry.id));
      if (!isCurrentSelection(entry.id, selectedEntryIdRef.current, generation, selectionGeneration.current)) {
        return;
      }
      const firstVersionId = defaultVersionId(detail.id, detail.versions);
      versionSelectionGeneration.current += 1;
      selectedVersionIdRef.current = firstVersionId;
      setSelected(detail); setSelectedVersionId(firstVersionId); setDraft(entryDraft(detail)); setEditTag(''); setReaderId('');
      setAttachQuery(''); setAttachTargets([]);
      setAttachSearched(false);
    } catch (error_) {
      if (isCurrentSelection(entry.id, selectedEntryIdRef.current, generation, selectionGeneration.current)) {
        setError(errorMessage(error_));
      }
    }
  };

  const lookupEh = async (mode: 'auto' | 'title' | 'cover') => {
    if (!selected || !selectedVersion) {
      return;
    }
    const entryId = selected.id; const versionId = selectedVersion.versionId || selectedVersion.id; const generation = selectionGeneration.current; const versionGeneration = versionSelectionGeneration.current;
    setEhLookupSite('');
    setEhBusy(true); setEhMessage(''); setEhCandidates([]);
    try {
      const includeExpunged = mode === 'title'
        ? (await call<EhSettings>('/api/settings/eh')).includeExpunged
        : undefined;
      if (!isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        || !isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          return;
        }
      const body = ehLookupBody(mode, ehQuery, mode === 'auto' ? '' : ehLookupSite, Boolean(selectedVersion.ehGid && selectedVersion.ehToken), includeExpunged);
      const result = await call<{ entry?: Entry; candidates: Array<EhCandidate>; autoBound?: boolean }>(`${versionPath(versionId)}/eh-lookup`, 'POST', {
        ...body,
      });
      if (!isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        || !isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          return;
        }
      const updatedEntry = result.entry;
      if (updatedEntry) {
        setSelected((current) => current?.id === entryId ? mergeVersionDetails(current, updatedEntry, versionId) : current);
      }
      setEhCandidates(result.candidates);
      setEhMessage(ehLookupMessage(result.autoBound, result.candidates.length));
      if (result.entry) {
        await refreshCurrentRef.current();
      }
    } catch (error_) {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
        setEhMessage(errorMessage(error_));
      }
    } finally {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          setEhBusy(false);
        }
    }
  };

  const waitForBatchInterval = (milliseconds: number) => new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (batchWait.current?.timer === timer) {
        batchWait.current = null;
      }
      resolve();
    }, milliseconds);
    batchWait.current = { timer, resolve };
  });

  const cancelEhBatch = () => {
    if (!batchRunning.current) {
      return;
    }
    batchCancelled.current = true;
    setEhBatchProgress((current) => current ? { ...current, cancelRequested: true } : current);
    const pending = batchWait.current;
    if (pending) {
      clearTimeout(pending.timer);
      batchWait.current = null;
      pending.resolve();
    }
  };

  const runEhBatch = async () => {
    if (batchRunning.current || batchSelectedIds.length === 0) {
      return;
    }
    const selectedIds = new Set(batchSelectedIds);
    const batchEntries = entries.filter((entry) => selectedIds.has(entry.id));
    if (batchEntries.length === 0) {
      return;
    }
    const requestIdentity = connectionRequestIdentity.current;
    batchRunning.current = true;
    setBatchNavigationLocked(true);
    batchCancelled.current = false;
    setEhBatchProgress({ running: true, total: batchEntries.length, processed: 0, preparing: true, results: [] });
    try {
      const summary = await runEhLookupBatch(
        batchEntries,
        async () => (await call<EhSettings>('/api/settings/eh')).interval,
        async (entry) => {
          const detail = await call<Entry>(entryPath(entry.id));
          const batchLookup = batchEhLookup(detail.id, detail.versions);
          const versionId = batchLookup.versionId;
          const response = await call<{ entry?: Entry; candidates: Array<EhCandidate>; autoBound?: boolean; refreshedBinding?: boolean }>(
            batchLookup.path,
            'POST',
            ehBatchLookupBody(),
          );
          const updatedEntry = response.entry;
          if (updatedEntry) {
            setSelected((current) => current?.id === entry.id ? mergeVersionDetails(current, updatedEntry, versionId) : current);
          }
          return response;
        },
        waitForBatchInterval,
        () => batchCancelled.current,
        (entry, index) => setEhBatchProgress((current) => current ? {
          ...current,
          preparing: false,
          currentTitle: entry.effectiveTitle || effectiveTitle(entry),
          processed: index,
        } : current),
        (result) => setEhBatchProgress((current) => {
          if (!current) {
            return current;
          }
          const title = result.item.effectiveTitle || effectiveTitle(result.item);
          return {
            ...current,
            processed: current.processed + 1,
            currentTitle: undefined,
            results: [...current.results, { id: result.item.id, title, kind: result.kind, message: ehBatchResultMessage(result) }],
          };
        }),
      );
      setEhBatchProgress((current) => current ? {
        ...current,
        running: false,
        currentTitle: undefined,
        cancelled: summary.cancelled,
        blocked: summary.blocked,
      } : current);
      if (summary.processed > 0) {
        await refreshCurrentRef.current();
        await loadTagSuggestions(requestIdentity);
      }
    } catch (error_) {
      setEhBatchProgress((current) => current ? {
        ...current,
        running: false,
        preparing: false,
        currentTitle: undefined,
        error: errorMessage(error_),
      } : current);
    } finally {
      batchRunning.current = false;
      setBatchNavigationLocked(false);
      batchWait.current = null;
    }
  };

  const bindEh = async (binding: { url: string } | { gid: string; token: string; domain: string }) => {
    if (!selected || !selectedVersion) {
      return;
    }
    const requestIdentity = connectionRequestIdentity.current;
    const entryId = selected.id; const versionId = selectedVersion.versionId || selectedVersion.id; const generation = selectionGeneration.current; const versionGeneration = versionSelectionGeneration.current;
    setEhBusy(true); setEhMessage('');
    try {
      const updated = await call<Entry>(`${versionPath(versionId)}/eh-bind`, 'POST', binding);
      if (!isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        || !isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          return;
        }
      const removedFromAutoFilter = shouldRemoveVersionFromAutoFilter(
        ehBindSource,
        entries.map((item) => item.id),
        entryId,
        selected.versions || [],
        versionId,
        updated.ehBindSource,
      );
      setSelected((current) => current?.id === entryId ? mergeVersionDetails(current, updated, versionId) : current);
      setEhCandidates([]); setEhUrl(''); setEhMessage(updated.ehError || (removedFromAutoFilter
        ? 'Manual match saved; this entry no longer matches the auto-matched filter.'
        : 'Gallery binding saved.'));
      if (removedFromAutoFilter) {
        setBatchSelectedIds((ids) => ids.filter((id) => id !== entryId));
        const nextOffset = clampLibraryOffset(offset, Math.max(0, total - 1), 100);
        if (nextOffset === offset) {
          await refresh(rootId, nextOffset);
        }
        else {
          setOffset(nextOffset);
        }
      } else {
        await refreshCurrentRef.current();
      }
      await loadTagSuggestions(requestIdentity);
    } catch (error_) {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
        setEhMessage(errorMessage(error_));
      }
    }
    finally {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          setEhBusy(false);
        }
    }
  };

  const refreshEh = async () => {
    if (!selected || !selectedVersion) {
      return;
    }
    const requestIdentity = connectionRequestIdentity.current;
    const entryId = selected.id; const versionId = selectedVersion.versionId || selectedVersion.id; const generation = selectionGeneration.current; const versionGeneration = versionSelectionGeneration.current;
    setEhBusy(true); setEhMessage('');
    try {
      const updated = await call<Entry>(`${versionPath(versionId)}/eh-refresh`, 'POST', {});
      if (!isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        || !isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          return;
        }
      setSelected((current) => current?.id === entryId ? mergeVersionDetails(current, updated, versionId) : current);
      setEhMessage(updated.ehError || 'Metadata refreshed.');
      await refreshCurrentRef.current();
      await loadTagSuggestions(requestIdentity);
    } catch (error_) {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
        setEhMessage(errorMessage(error_));
      }
    }
    finally {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        && isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
          setEhBusy(false);
        }
    }
  };

  const findAttachTargets = async () => {
    if (!selected || !attachQuery.trim()) {
      return;
    }
    const entryId = selected.id;
    const generation = selectionGeneration.current;
    setAttachBusy(true);
    setError('');
    try {
      const find = async (bookStatus: 'active' | 'missing') => {
        const params = new URLSearchParams({ q: attachQuery.trim(), status: bookStatus, sort: 'title', limit: '100', offset: '0' });
        return call<{ entries: Array<Entry> }>(`/api/entries?${params}`);
      };
      const [active, missing] = await Promise.all([find('active'), find('missing')]);
      if (!isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)) {
        return;
      }
      const byId = new Map<string, Entry>();
      for (const entry of [...active.entries, ...missing.entries]) {
        if (entry.id !== selected.id) {
          byId.set(entry.id, entry);
        }
      }
      setAttachTargets([...byId.values()]);
      setAttachSearched(true);
    } catch (error_) {
      if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)) {
        setError(errorMessage(error_));
      }
    } finally {
      setAttachBusy(false);
    }
  };

  const attachSelectedVersion = async (targetId: string) => {
    if (!selected || !selectedVersion || !selectedVersion.versionId || ehBusy || savingEntryId) {
      return;
    }
    if (!confirmDraftDiscard()) {
      return;
    }
    const sourceBookId = selected.id;
    const versionId = selectedVersion.versionId;
    const generation = selectionGeneration.current;
    const versionGeneration = versionSelectionGeneration.current;
    setAttachBusy(true);
    setAttachingEntryId(sourceBookId);
    setError('');
    try {
      const updated = await call<Entry>(attachVersionPath(targetId), 'POST', attachVersionBody(versionId));
      if (!isCurrentSelection(sourceBookId, selectedEntryIdRef.current, generation, selectionGeneration.current)
        || !isCurrentVersionAction(versionId, selectedVersionIdRef.current, versionGeneration, versionSelectionGeneration.current)) {
        await refreshCurrentRef.current();
        setNotice('Version attached. Kept your current selection.');
        return;
      }
      selectedEntryIdRef.current = targetId;
      selectionGeneration.current += 1;
      versionSelectionGeneration.current += 1;
      selectedVersionIdRef.current = versionId;
      setEhBusy(false);
      setEhCandidates([]); setEhMessage(''); setEhUrl(''); setEhQuery(''); setEhLookupSite('');
      setSelected(updated);
      setSelectedVersionId(versionId);
      setDraft(entryDraft(updated));
      setAttachTargets([]);
      setAttachSearched(false);
      setNotice('Version attached. Its file and gallery details are now on the existing book.');
      await refreshCurrentRef.current();
    } catch (error_) {
      if (isCurrentSelection(sourceBookId, selectedEntryIdRef.current, generation, selectionGeneration.current)) {
        setError(errorMessage(error_));
      }
    } finally {
      setAttachBusy(false);
      setAttachingEntryId((current) => current === sourceBookId ? null : current);
    }
  };

  const saveEntry = async () => {
    if (!selected || !draft || selected.id !== draft.entryId || savingEntryId || attachingEntryId === draft.entryId) {
      return;
    }
    const generation = selectionGeneration.current;
    const requestIdentity = connectionRequestIdentity.current;
    const entryId = draft.entryId;
    const patch = entryPatch(draft);
    if (Object.keys(patch).length === 0) {
      return;
    }
    setSavingEntryId(entryId);
    let updated: Entry;
    try {
      updated = await call<Entry>(entryPath(entryId), 'PATCH', patch);
    } catch (error_) {
      setError(errorMessage(error_));
      return;
    } finally {
      setSavingEntryId((current) => current === entryId ? null : current);
    }
    if (isCurrentSelection(entryId, selectedEntryIdRef.current, generation, selectionGeneration.current)
      && draft.entryId === entryId && updated.id === entryId) {
      const refreshedBook = { ...updated, versions: selected.versions };
      setSelected(refreshedBook);
      setDraft(entryDraft(refreshedBook));
    }
    setNotice('Personal details saved.');
    await refreshCurrentRef.current();
    await loadTagSuggestions(requestIdentity);
  };

  return (
    <div className="shell">
      <header className="header">
        <div className="brand">Henshin</div>
        <nav className="nav">
          {(['Library', 'Roots & Scans', 'Settings'] as const).map((view) => (
            <button type="button"
              key={view}
              className={tab === view ? 'active' : ''}
              disabled={batchNavigationLocked}
              onClick={() => navigateToTab(view)}
            >
              {view}
            </button>
          ))}
        </nav>
      </header>

      {(error || notice) && (
        <div className={`notice ${error ? 'error' : 'success'}`}>
          {error || notice}
          <button type="button"
            style={{ float: 'right', padding: '2px 7px' }}
            onClick={() => {
              setError('');
              setNotice('');
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {tab === 'Library' && (
        <main className="content">
          <div className="row batch-toolbar">
            <button type="button" disabled={ehBatchProgress?.running || entries.length === 0} onClick={() => setBatchSelectedIds(entries.map((entry) => entry.id))}>Select all on page</button>
            <button type="button" disabled={ehBatchProgress?.running || !entries.some((entry) => !entry.ehGid || !entry.ehToken)} onClick={() => setBatchSelectedIds(entries.filter((entry) => !entry.ehGid || !entry.ehToken).map((entry) => entry.id))}>Select unbound</button>
            <button type="button" disabled={ehBatchProgress?.running || batchSelectedIds.length === 0} onClick={() => setBatchSelectedIds([])}>Clear selection</button>
            <span className="muted">{batchSelectedIds.length} selected on this page</span>
            {ehBatchProgress?.running
              ? <button type="button" className="danger" onClick={cancelEhBatch}>Cancel batch</button>
              : <button type="button" className="primary" disabled={!config.connection.url || !config.connection.tokenConfigured || batchSelectedIds.length === 0} onClick={() => void runEhBatch()}>Look up selected</button>}
          </div>
          {ehBatchProgress && <BatchSummary progress={ehBatchProgress} />}
          <div className="toolbar search-toolbar">
            <form className="search-form" onSubmit={(event) => { event.preventDefault(); setQuery(searchText.trim()); setOffset(0); }}>
              <input aria-label="Search titles and filenames" placeholder="Search titles and filenames" value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => { const value = event.currentTarget.value; setComposing(false); setSearchText(value); setQuery(value.trim()); setOffset(0); }}
                onKeyDown={(event) => { if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) { event.preventDefault(); return; } if (event.key === 'Enter') { setQuery(searchText.trim()); setOffset(0); } }} />
              <button type="submit">Search</button>
              {searchText && <button type="button" onClick={() => { setSearchText(''); setQuery(''); setOffset(0); }}>Clear</button>}
            </form>
            <div className="tag-filter">
              <select aria-label="Tag filter mode" value={tagMode} onChange={(event) => setTagMode(event.target.value === 'exclude' ? 'exclude' : 'include')}>
                <option value="include">Include all</option><option value="exclude">Exclude</option>
              </select>
              <input list="tag-suggestions" aria-label="Filter by tag" placeholder="Type a tag and press Enter" value={tagInput}
                onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) {
                  return;
                } if (event.key === 'Enter') { event.preventDefault(); addFilterTag(); } }} />
              <datalist id="tag-suggestions">{tagSuggestions.map((tag) => <option key={tag} value={tag} />)}</datalist>
              <button type="button" onClick={addFilterTag}>Add tag</button>
            </div>
            <div className="chips">
              {[...includeTags.map((tag) => ({ tag, mode: 'include' as const })), ...excludeTags.map((tag) => ({ tag, mode: 'exclude' as const }))].map(({ tag, mode }) => (
                <button type="button" key={`${mode}:${tag}`} className="filter-chip" onClick={() => { (mode === 'include' ? setIncludeTags : setExcludeTags)((tags) => tags.filter((item) => item !== tag)); setOffset(0); }}>
                  {mode === 'include' ? '＋' : '−'} {tag} ×
                </button>
              ))}
            </div>
            <select value={rootId} onChange={(event) => { setRootId(event.target.value); setOffset(0); }}>
              <option value="">All roots</option>
              {roots.map((root) => (
                <option key={root.id} value={root.id}>
                  {root.label}
                </option>
              ))}
            </select>
            <select value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }}>
              <option value="active">Active</option>
              <option value="missing">Missing</option>
            </select>
            <select aria-label="Gallery binding source" value={ehBindSource} onChange={(event) => { setEhBindSource(event.target.value === 'auto' ? 'auto' : ''); setOffset(0); }}>
              <option value="">All gallery bindings</option>
              <option value="auto">Auto-matched only</option>
            </select>
            <select aria-label="Sort entries" value={sort} onChange={(event) => { setSort(event.target.value); setOffset(0); }}>
              <option value="added">Date added</option><option value="title">Title</option><option value="openCount">Open count</option><option value="lastOpened">Last opened</option>
            </select>
            <button type="button" onClick={() => void refresh()}>Refresh</button>
          </div>

          {!config.connection.url ? (
            <div className="empty">
              Connect to your Henshin server in Settings to load your library.
            </div>
          ) : entries.length === 0 ? (
            <div className="empty">
              {offset > 0
                ? 'No books on this page.'
                : 'No entries found. Try another search or filter, or add and scan a root under Roots & Scans.'}
            </div>
          ) : (
            <div className="grid">
              {entries.map((entry) => (
                <article
                  className="card"
                  key={entry.id}
                  onClick={() => void selectEntry(entry)}
                >
                  <label className="card-selection" onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${entry.effectiveTitle || effectiveTitle(entry)}`} checked={batchSelectedIds.includes(entry.id)} disabled={ehBatchProgress?.running} onChange={() => setBatchSelectedIds((ids) => ids.includes(entry.id) ? ids.filter((id) => id !== entry.id) : [...ids, entry.id])} />
                    Select
                  </label>
                  <img
                    src={
                      entry.coverKey
                        ? `henshin-cover://${encodeURIComponent(entry.coverKey)}`
                        : ''
                    }
                    alt=""
                  />
                  <div className="meta">
                    <h3>{entry.effectiveTitle || effectiveTitle(entry)}</h3>
                    {entry.ehBindSource === 'auto' && <span className="status">Auto-matched</span>}
                    {entry.indexError && <span className="status">Index failed</span>}
                    {!!entry.tags?.length && <div className="muted">{entry.tags.slice(0, 4).join(' · ')}{entry.tags.length > 4 ? ` · +${entry.tags.length - 4}` : ''}</div>}
                    <div className="muted">
                      {!entry.coverKey && entry.pageCount === 0 && entry.indexError ? 'Indexing failed' : `${entry.pageCount} pages`} · Opened {entry.openCount}×
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {(total > 0 || offset > 0) && <div className="pagination">
            {entries.length > 0 && <span className="muted">Showing {offset + 1}–{Math.min(offset + entries.length, total)} of {total}</span>}
            <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>Previous</button>
            <button type="button" disabled={offset + entries.length >= total} onClick={() => setOffset(offset + 100)}>Next</button>
          </div>}

          {selected && selectedVersion && draft && (
            <div className="panel detail">
              <div>
                {selectedVersion.coverKey && (
                  <img
                    src={`henshin-cover://${encodeURIComponent(selectedVersion.coverKey)}`}
                    alt=""
                  />
                )}
              </div>
              <div>
                <h2>{selected.effectiveTitle || effectiveTitle(selected)}</h2>
                  {selected.versions && selected.versions.length > 1 && <label className="field"><span>File version</span><select aria-label="File version" value={selectedVersionId} disabled={ehBusy} onChange={(event) => { versionSelectionGeneration.current += 1; selectedVersionIdRef.current = event.target.value; setSelectedVersionId(event.target.value); setEhCandidates([]); setEhMessage(''); setEhUrl(''); setEhQuery(''); setEhLookupSite(''); }}>
                  {selected.versions.map((version) => <option key={version.versionId} value={version.versionId}>{version.title} · {version.status}{version.indexError ? ' · index failed' : ''} · {version.relativePath}</option>)}
                </select></label>}
                <div className="muted">{selectedVersion.relativePath}</div>
                <div className="muted">{selectedVersion.ehDisplayTitle || selectedVersion.ehTitle || selectedVersion.ehTitleJpn || selectedVersion.title}</div>
                {selectedVersion.indexError ? (
                  <p className="notice error" role="status">Indexing failed for {selectedVersion.relativePath}: {selectedVersion.indexError}</p>
                ) : selected.versions?.some((version) => version.indexError) ? (
                  <p className="notice error" role="status">Indexing failed for {selected.versions.filter((version) => version.indexError).map((version) => version.relativePath).join(', ')}</p>
                ) : null}
                <p>
                  {selectedVersion.indexError && selectedVersion.pageCount === 0 ? 'Indexing failed' : `${selectedVersion.pageCount} pages`} · Opened {selected.openCount}× · Last
                  opened {formatTimestamp(selected.lastOpenedAt)}
                </p>
                <section className="editor-section eh-section">
                  <h3>E-Hentai gallery</h3>
                  {selectedVersion.ehGid && selectedVersion.ehToken ? <>
                    <a href={`https://${selectedVersion.ehDomain || 'e-hentai.org'}/g/${selectedVersion.ehGid}/${selectedVersion.ehToken}/`} target="_blank" rel="noreferrer">https://{selectedVersion.ehDomain || 'e-hentai.org'}/g/{selectedVersion.ehGid}/{selectedVersion.ehToken}/</a>
                    <div className="row"><span className={selectedVersion.ehBindSource === 'auto' ? 'status' : 'muted'}>{selectedVersion.ehBindSource === 'auto' ? 'Auto-matched' : selectedVersion.ehBindSource === 'manual' ? 'Manual match' : 'Source not recorded'}</span><span className="muted">{selectedVersion.ehDisplayTitle || selectedVersion.ehTitle || selectedVersion.ehTitleJpn || 'No source title'} · Refreshed {formatTimestamp(selectedVersion.ehRefreshedAt)}</span></div>
                    {selectedVersion.ehBindSource === 'auto' && selectedVersion.ehGid && selectedVersion.ehToken && <button type="button" disabled={ehBusy} onClick={() => {
                      if (selectedVersion.ehGid && selectedVersion.ehToken) {
                        void bindEh({ gid: selectedVersion.ehGid, token: selectedVersion.ehToken, domain: selectedVersion.ehDomain || 'e-hentai.org' });
                      }
                    }}>Confirm this match</button>}
                    <div className="row"><button type="button" disabled={ehBusy} onClick={() => void refreshEh()}>Refresh metadata</button></div>
                  </> : <p className="muted">No gallery bound.</p>}
                  <label className="field"><span>Optional search query</span><input value={ehQuery} onChange={(event) => setEhQuery(event.target.value)} placeholder={selectedVersion.title} /></label>
                  <label className="field"><span>Site for this search</span><select value={ehLookupSite} onChange={(event) => { const value = event.target.value; setEhLookupSite(value === 'e-hentai.org' || value === 'exhentai.org' ? value : ''); }}><option value="">Use server preference ({ehSettings.site})</option><option value="e-hentai.org">e-hentai.org</option><option value="exhentai.org">exhentai.org</option></select></label>
                  <div className="row"><button type="button" disabled={ehBusy} onClick={() => void lookupEh('auto')}>Search with server preferences</button>
                    <button type="button" disabled={ehBusy || !ehQuery.trim()} onClick={() => void lookupEh('title')}>Search explicit query</button>
                    <button type="button" disabled={ehBusy || !selectedVersion.coverSha1} onClick={() => void lookupEh('cover')}>Search by cover</button>
                  </div>
                  {ehBusy && <p className="muted">Contacting E-Hentai…</p>}
                  {ehCandidates.length > 0 && <div className="eh-candidates" aria-label="E-Hentai search candidates">{ehCandidates.map((candidate) => <div className="eh-candidate" key={`${candidate.gid}/${candidate.token}`}>
                    <a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title}</a><div className="muted">Gallery {candidate.gid}</div>
                    {selectedVersion.ehGid === candidate.gid && selectedVersion.ehToken === candidate.token && selectedVersion.ehDomain === candidate.domain
                      ? <span className="muted">Currently bound</span>
                      : <button type="button" disabled={ehBusy} onClick={() => void bindEh({ gid: candidate.gid, token: candidate.token, domain: candidate.domain })}>Choose this gallery</button>}
                  </div>)}</div>}
                  <label className="field"><span>Bind or correct with a gallery URL</span><input value={ehUrl} onChange={(event) => setEhUrl(event.target.value)} placeholder="https://e-hentai.org/g/618395/0439fa3666/" /></label>
                  <button type="button" disabled={ehBusy || !ehUrl.trim()} onClick={() => void bindEh({ url: ehUrl.trim() })}>{selectedVersion.ehGid ? 'Bind / rebind URL' : 'Bind gallery URL'}</button>
                  {ehMessage && <p className="muted" role="status">{ehMessage}</p>}
                  {selectedVersion.ehError && <p className="notice error" role="status">{selectedVersion.ehError}</p>}
                </section>
                <section className="editor-section">
                  <h3>Personal details {draft.dirty && <span className="status">Unsaved changes</span>}</h3>
                  <label className="field"><span>Custom title</span><input value={draft.customTitle} disabled={personalDetailsDisabled} onChange={(event) => setDraft(updateEntryDraft(draft, { customTitle: event.target.value }))} placeholder="Use source title when empty" /></label>
                  <label className="field"><span>Note</span><textarea rows={4} value={draft.note} disabled={personalDetailsDisabled} onChange={(event) => setDraft(updateEntryDraft(draft, { note: event.target.value }))} /></label>
                  <div className="field"><span>Tags</span><div className="chips">
                    {effectiveTagOrigins({ ehTags: selectedVersion.ehTags || [], localTags: draft.localTags, hiddenTags: draft.hiddenTags }).eh.map((tag) => <span className="tag-chip" key={`eh:${tag}`}>{tag}<button type="button" disabled={personalDetailsDisabled} onClick={() => setDraft(updateEntryDraft(draft, { hiddenTags: [...draft.hiddenTags, tag] }))}>Hide</button></span>)}
                    {effectiveTagOrigins({ ehTags: selectedVersion.ehTags || [], localTags: draft.localTags, hiddenTags: draft.hiddenTags }).local.map((tag) => <span className="tag-chip" key={`local:${tag}`}>{tag}<button type="button" aria-label={`Remove ${tag}`} disabled={personalDetailsDisabled} onClick={() => setDraft(updateEntryDraft(draft, { localTags: draft.localTags.filter((item) => item !== tag) }))}>×</button></span>)}
                    {draft.hiddenTags.map((tag) => <span className="tag-chip hidden-tag" key={`hidden:${tag}`}>{tag}<button type="button" disabled={personalDetailsDisabled} onClick={() => setDraft(updateEntryDraft(draft, { hiddenTags: draft.hiddenTags.filter((item) => item !== tag) }))}>Restore</button></span>)}
                  </div></div>
                  <div className="row"><input list="tag-suggestions" aria-label="Add personal tag" placeholder="Add personal tag" value={editTag} disabled={personalDetailsDisabled} onChange={(event) => setEditTag(event.target.value)} onKeyDown={(event) => { if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) {
                    return;
                  } if (event.key === 'Enter' && editTag.trim()) { event.preventDefault(); const tag = editTag.trim(); if (!draft.localTags.includes(tag)) {setDraft(updateEntryDraft(draft, { localTags: [...draft.localTags, tag] }));} setEditTag(''); } }} /><button type="button" disabled={personalDetailsDisabled} onClick={() => { const tag = editTag.trim(); if (tag && !draft.localTags.includes(tag)) {setDraft(updateEntryDraft(draft, { localTags: [...draft.localTags, tag] }));} setEditTag(''); }}>Add local tag</button></div>
                  <div className="row"><button type="button" className="primary" disabled={!draft.dirty || personalDetailsDisabled} onClick={() => void saveEntry()}>Save</button><button type="button" disabled={!draft.dirty || personalDetailsDisabled} onClick={() => setDraft(entryDraft(selected))}>Discard</button></div>
                </section>
                <div className="row">
                  <select
                    value={readerId}
                    onChange={(event) => setReaderId(event.target.value)}
                  >
                    <option value="">Default reader</option>
                    {config.readers.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="primary" disabled={selectedVersion.status !== 'active'} onClick={() => void openEntry(selectedVersion)}>
                    Open
                  </button>
                  <button type="button" onClick={() => { if (!confirmDraftDiscard()) {
                    return;
                  } selectionGeneration.current += 1; versionSelectionGeneration.current += 1; selectedEntryIdRef.current = null; selectedVersionIdRef.current = ''; setSelectedVersionId(''); setSelected(null); setDraft(null); setSavingEntryId(null); }}>Close</button>
                </div>
                {selected.versions?.length === 1 && <section className="editor-section">
                  <h3>Attach this file to another book</h3>
                  {canAttachSingleVersionSource(selected) ? <>
                    <p className="muted">Find an active or missing book to add this file as another version. A source with a saved custom title, note, or personal tag cannot be attached; previous opens are retained.</p>
                    <div className="row"><input aria-label="Find a book to attach to" placeholder="Search books by title or filename" value={attachQuery} onChange={(event) => { setAttachQuery(event.target.value); setAttachSearched(false); setAttachTargets([]); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void findAttachTargets(); } }} /><button type="button" disabled={attachBusy || !attachQuery.trim()} onClick={() => void findAttachTargets()}>{attachBusy ? 'Searching…' : 'Find books'}</button></div>
                    {attachSearched && !attachBusy && attachTargets.length === 0 && <p className="muted" role="status">No matching active or missing books found.</p>}
                    {!!attachTargets.length && <div className="eh-candidates" aria-label="Books to attach this file to">{attachTargets.map((target) => <div className="eh-candidate" key={target.id}><strong>{target.effectiveTitle || effectiveTitle(target)}</strong><div className="muted">{target.status} · {target.relativePath}</div><button type="button" disabled={attachBusy || ehBusy || savingEntryId === draft.entryId} onClick={() => void attachSelectedVersion(target.id)}>Attach this version</button></div>)}</div>}
                  </> : <p className="muted">Clear this book’s saved custom title, note, and personal tags before attaching its file to another book. Previous opens are retained.</p>}
                </section>}
              </div>
            </div>
          )}
        </main>
      )}

      {tab === 'Roots & Scans' && (
        <main className="content">
          <section className="section">
            <h2>Server roots</h2>
            {roots.map((root) => (
              <div className="scan" key={root.id}>
                <div className="row">
                  <strong>{root.label}</strong>
                  <span className="muted">{root.serverPath}</span>
                  <button type="button"
                    onClick={() =>
                      setRootEdit({
                        id: root.id,
                        label: root.label,
                        exclusions: root.exclusions.join(', '),
                      })
                    }
                  >
                    Edit
                  </button>
                  <button type="button" onClick={() => void startScan(root.id)}>Scan now</button>
                  <button type="button" className="danger" onClick={() => void removeRoot(root)}>
                    Remove
                  </button>
                </div>
                <div className="muted">
                  Exclusions: {root.exclusions.join(', ') || 'None'}
                </div>
                {rootEdit?.id === root.id && (
                  <div className="form-grid">
                    <Field
                      label="Label"
                      value={rootEdit.label}
                      set={(label) => setRootEdit({ ...rootEdit, label })}
                    />
                    <Field
                      label="Excluded folders (comma separated)"
                      value={rootEdit.exclusions}
                      set={(exclusions) =>
                        setRootEdit({ ...rootEdit, exclusions })
                      }
                    />
                    <div className="row">
                      <button type="button" className="primary" onClick={() => void saveRootEdit()}>
                        Save changes
                      </button>
                      <button type="button" onClick={() => setRootEdit(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </section>

          <section className="form">
            <h2>Add a server root</h2>
            <div className="form-grid">
              <Field
                label="Label"
                value={newRoot.label}
                set={(value) => setNewRoot({ ...newRoot, label: value })}
              />
              <Field
                label="Server path"
                value={newRoot.serverPath}
                set={(value) => setNewRoot({ ...newRoot, serverPath: value })}
              />
              <Field
                label="Excluded folders (comma separated)"
                value={newRoot.exclusions}
                set={(value) => setNewRoot({ ...newRoot, exclusions: value })}
              />
            </div>
            <button type="button" className="primary" onClick={() => void addRoot()}>
              Add root
            </button>
          </section>

          <section className="section">
            <h2>Recent scans</h2>
            {scans.length === 0 ? (
              <p className="muted">No scans yet.</p>
            ) : (
              scans.map((scanItem) => (
                <div className="scan" key={scanItem.id}>
                  <strong>
                    {roots.find((root) => root.id === scanItem.rootId)?.label ??
                      scanItem.rootId}
                  </strong>{' '}
                  <span className="status">{scanItem.status}</span>
                  <div className="muted">
                    Found {scanItem.found} · Indexed {scanItem.indexed} · Errors{' '}
                    {scanErrorCount(scanItem.errors)}
                  </div>
                  {scanErrorCount(scanItem.errors) > 0 && (
                    Array.isArray(scanItem.errors) ? (
                      <ul className="muted">
                        {scanItem.errors.map((scanError, index) => (
                          <li key={`${index}-${scanError}`}>{scanError}</li>
                        ))}
                      </ul>
                    ) : null
                  )}
                </div>
              ))
            )}
          </section>
        </main>
      )}

      {tab === 'Settings' && (
        <main className="content">
          <section className="form">
            <h2>Server connection</h2>
            <div className="form-grid">
              <Field
                label="Server URL"
                value={connectionUrl}
                set={setConnectionUrl}
                placeholder="http://127.0.0.1:4317"
              />
              <Field
                label="Bearer token"
                type="password"
                value={token}
                set={setToken}
                placeholder={
                  config.connection.tokenConfigured
                    ? 'Saved; enter a new token to replace'
                    : 'Enter token'
                }
              />
            </div>
            <div className="row">
              <button type="button" className="primary" onClick={() => void testConnection()}>
                Save and test connection
              </button>
              {health && <span className="muted">{health}</span>}
            </div>
          </section>

          <section className="form">
            <h2>E-Hentai / ExHentai lookup</h2>
                    <label className="field"><span>Default site</span><select value={ehSettings.site} onChange={(event) => setEhSettings({ ...ehSettings, site: event.target.value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org' })}><option value="e-hentai.org">e-hentai.org</option><option value="exhentai.org">exhentai.org</option></select></label>
            <label className="field"><span>Preferred language</span><input value={ehSettings.language} onChange={(event) => setEhSettings({ ...ehSettings, language: event.target.value })} placeholder="Any language" /></label>
            <div className="setting-options">
              <label><input type="checkbox" checked={ehSettings.useThumbnails} onChange={(event) => setEhSettings({ ...ehSettings, useThumbnails: event.target.checked })} /> Try cover search first, then fall back to title</label>
              <label><input type="checkbox" checked={ehSettings.searchGid} onChange={(event) => setEhSettings({ ...ehSettings, searchGid: event.target.checked })} /> Use a bracketed filename number as gallery ID</label>
              <label><input type="checkbox" checked={ehSettings.includeExpunged} onChange={(event) => setEhSettings({ ...ehSettings, includeExpunged: event.target.checked })} /> Include expunged galleries</label>
              <label><input type="checkbox" checked={ehSettings.preferOriginalTitle} onChange={(event) => setEhSettings({ ...ehSettings, preferOriginalTitle: event.target.checked })} /> Prefer the original gallery title</label>
              <label><input type="checkbox" checked={ehSettings.additionalTags} onChange={(event) => setEhSettings({ ...ehSettings, additionalTags: event.target.checked })} /> Include uploader and upload time</label>
            </div>
            <label className="field"><span>Wait between books in a batch (seconds)</span><input type="number" min={0} max={20} step={1} value={ehSettings.interval} onChange={(event) => setEhSettings({ ...ehSettings, interval: event.target.value === '' ? 0 : Number(event.target.value) })} /></label>
            <p className="muted">Credentials: {ehSettings.credentialsConfigured ? 'Configured' : 'Not configured'}</p>
            <label className="field"><span>Named EH login cookies</span><input type="password" autoComplete="new-password" value={ehCookieHeader} onChange={(event) => setEhCookieHeader(event.target.value)} placeholder="Paste the server-supported name=value cookies" /></label>
            <label><input type="checkbox" checked={ehSettings.sendCookiesToEHentai} onChange={(event) => setEhSettings({ ...ehSettings, sendCookiesToEHentai: event.target.checked })} /> Send configured cookies to public e-hentai.org searches</label>
            <p className="muted">This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never returned to the desktop.</p>
            <div className="row"><button type="button" className="primary" onClick={() => void saveEhSettings()}>Save lookup settings</button><button type="button" disabled={!ehSettings.credentialsConfigured} onClick={() => void saveEhSettings(true)}>Clear credentials</button>{ehSettingsMessage && <span className="muted" role="status">{ehSettingsMessage}</span>}</div>
          </section>

          <section className="form">
            <h2>Database backup and restore</h2>
            <p className="muted">
              Use the server CLI: <code>henshin-server backup --data-dir &lt;dir&gt; --out &lt;file.sqlite&gt;</code> works while the server is running or stopped. Restore with <code>henshin-server restore --data-dir &lt;dir&gt; --in &lt;file.sqlite&gt;</code> only while the server is stopped. Restore keeps the previous database and WAL/SHM files in a <code>pre-restore-*</code> folder and clears covers for regeneration.
            </p>
            <p className="muted">
              <strong>Included:</strong> the application database (roots, entries, E-Hentai metadata and tags, personal titles, notes, tag overrides, and open history). <strong>Outside this backup:</strong> original comic files on the NAS, server secrets and ExHentai credentials, this device’s <code>desktop-config.json</code>, and the regenerable cover cache.
            </p>
          </section>

          <section className="form">
            <h2>Local root mappings</h2>
            {roots.length === 0 ? (
              <p className="muted">Connect to the server to load roots.</p>
            ) : (
              roots.map((root) => (
                <div className="row scan" key={root.id}>
                  <strong style={{ minWidth: 140 }}>{root.label}</strong>
                  <span className="muted" style={{ flex: 1 }}>
                    {config.mappings[root.id] || 'Not mapped'}
                  </span>
                  <button type="button" onClick={() => void chooseLocalFolder(root.id)}>
                    Choose local folder
                  </button>
                </div>
              ))
            )}
          </section>

          <section className="form">
            <div className="row">
              <h2 style={{ flex: 1 }}>External readers</h2>
              <button type="button" onClick={addReader}>Add reader</button>
            </div>
            {config.readers.map((candidate) => (
              <div className="scan row" key={candidate.id}>
                <span>
                  <strong>{candidate.name}</strong>
                  {candidate.isDefault && <span className="status"> Default</span>}
                </span>
                <button type="button"
                  onClick={() => {
                    setReader(candidate);
                    setReaderArgs(candidate.args.join('\n'));
                  }}
                >
                  Edit
                </button>
                <button type="button"
                  onClick={() =>
                    void saveReaderList(
                      config.readers.filter((item) => item.id !== candidate.id),
                    )
                  }
                >
                  Delete
                </button>
                <button type="button"
                  onClick={() =>
                    void saveReaderList(
                      config.readers.map((item) => ({
                        ...item,
                        isDefault: item.id === candidate.id,
                      })),
                    )
                  }
                >
                  Set default
                </button>
              </div>
            ))}

            <div className="form-grid">
              <Field
                label="Reader name"
                value={reader.name}
                set={(name) => setReader({ ...reader, name })}
              />
              <label className="field">
                <span>Mode</span>
                <select
                  value={reader.mode}
                  onChange={(event) =>
                    setReader({
                      ...reader,
                      mode: event.target.value === 'system' ? 'system' : 'executable',
                    })
                  }
                >
                  <option value="executable">Executable</option>
                  <option value="system">System default app</option>
                </select>
              </label>
            </div>

            {reader.mode === 'executable' && (
              <>
                <div className="row">
                  <label className="field">
                    <span>Executable path</span>
                    <input
                      value={reader.executable || ''}
                      onChange={(event) =>
                        setReader({ ...reader, executable: event.target.value })
                      }
                    />
                  </label>
                  <button type="button"
                    onClick={() => {
                      void window.henshin.chooseExecutable().then((executable) => {
                        if (executable) {
                          setReader({ ...reader, executable });
                        }
                      });
                    }}
                  >
                    Choose executable
                  </button>
                </div>
                <label className="field">
                  <span>Arguments (one per line; file path is appended)</span>
                  <textarea
                    rows={3}
                    value={readerArgs}
                    onChange={(event) => setReaderArgs(event.target.value)}
                  />
                </label>
              </>
            )}

            <label className="row">
              <input
                type="checkbox"
                checked={reader.isDefault}
                onChange={(event) =>
                  setReader({ ...reader, isDefault: event.target.checked })
                }
              />
              Use as default reader
            </label>
            <button type="button" className="primary" onClick={() => void saveReader()}>
              Save reader
            </button>
          </section>
        </main>
      )}
      <Outlet />
    </div>
  );
}

function Field({
  label,
  value,
  set,
  type = 'text',
  placeholder,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Could not find the renderer root element.');
}
const rootRoute = createRootRoute({ component: App });
const guardLockedNavigation = () => appStateStore.get(batchNavigationLockAtom)
  ? redirect({ to: '/library' })
  : undefined;
const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: 'library', component: () => null });
const rootsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'roots', beforeLoad: guardLockedNavigation, component: () => null });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'settings', beforeLoad: guardLockedNavigation, component: () => null });
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => redirect({ to: '/library' }),
});
const routeTree = rootRoute.addChildren([libraryRoute, rootsRoute, settingsRoute, indexRoute]);
const router = createRouter({ routeTree, history: createHashHistory() });

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}

createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <JotaiProvider store={appStateStore}>
      <RouterProvider router={router} />
    </JotaiProvider>
  </QueryClientProvider>,
);

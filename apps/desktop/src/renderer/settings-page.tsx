import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { connectionTestedAtom, noticeAtom, errorAtom } from './appState.js';
import { settingsDraftAtom } from './settingsState.js';
import { ehSettingsUpdateBody, sameServerOrigin } from './libraryState.js';
import type { EhSettingsValues } from './libraryState.js';
import type { DesktopConfigView, ReaderProfile } from '../shared/ipc.js';
import { desktopConfigQueryOptions, desktopConfigQueryKey, ehSettingsQueryKey, ehSettingsQueryOptions, rootsQueryOptions } from './queryOptions.js';
import type { EhSettings, Root } from './queryOptions.js';
import type { ReactNode } from 'react';
import { canChangeServer, rebaseEhDraftForOrigin, refreshOptionalEhSettings, resetEhDraftForOrigin } from './settingsState.js';

type Config = DesktopConfigView;

const configKey = desktopConfigQueryKey;
const emptyConfig: Config = { connection: { url: '', tokenConfigured: false }, mappings: {}, readers: [] };
const defaultEhSettings: EhSettings = {
  site: 'e-hentai.org', credentialsConfigured: false, language: '', useThumbnails: false,
  searchGid: false, preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
  interval: 4, sendCookiesToEHentai: false,
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function SettingsPage() {
  const queryClient = useQueryClient();
  const setNotice = useSetAtom(noticeAtom);
  const setError = useSetAtom(errorAtom);
  const setConnectionTested = useSetAtom(connectionTestedAtom);
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  const [draft, setDraft] = useAtom(settingsDraftAtom);
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const origin = (() => { try { return new URL(config.connection.url).origin; } catch { return ''; } })();
  const activeOriginRef = useRef('');
  const previousOriginRef = useRef(origin);
  const rootsQuery = useQuery(rootsQueryOptions(origin));
  const roots = rootsQuery.data ?? [];
  const ehQuery = useQuery(ehSettingsQueryOptions(origin));
  const [token, setToken] = useState('');
  const [ehCookieHeader, setEhCookieHeader] = useState('');
  const [ehMessage, setEhMessage] = useState('');
  const [health, setHealth] = useState('');
  const [busy, setBusy] = useState(false);
  const [readerMessage, setReaderMessage] = useState('');
  const connectionTestGeneration = useRef(0);

  useEffect(() => () => {
    connectionTestGeneration.current += 1;
  }, []);

  useLayoutEffect(() => {
    activeOriginRef.current = origin;
  }, [origin]);

  useEffect(() => {
    if (previousOriginRef.current !== origin || (draft.ehOrigin && draft.ehOrigin !== origin)) {
      setDraft((current) => resetEhDraftForOrigin(current, origin));
      setToken('');
      setEhCookieHeader('');
      setEhMessage('');
    }
    previousOriginRef.current = origin;
  }, [draft.ehOrigin, origin, setDraft]);

  useEffect(() => {
    if (configQuery.data && !draft.connectionInitialized) {
      setDraft((current) => ({ ...current, connectionUrl: configQuery.data.connection.url, connectionInitialized: true }));
    }
  }, [configQuery.data, draft.connectionInitialized, setDraft]);

  useEffect(() => {
    if (!ehQuery.data) { return; }
    setDraft((current) => rebaseEhDraftForOrigin(current, activeOriginRef.current, origin, ehValues(ehQuery.data)));
  }, [ehQuery.data, origin, setDraft]);

  useEffect(() => {
    if (config.readers.length > 0 && !draft.readerInitialized) {
      const defaultReader = config.readers.find((reader) => reader.isDefault) ?? config.readers[0];
      setDraft((current) => ({ ...current, reader: defaultReader, readerArgs: defaultReader.args.join('\n'), readerInitialized: true }));
    }
  }, [config.readers, draft.readerInitialized, setDraft]);

  const saveReaderMutation = useMutation({
    mutationFn: (readers: Array<ReaderProfile>) => window.henshin.saveReaders(readers),
    onSuccess: (readers) => {
      queryClient.setQueryData<Config>(configKey, (current) => ({ ...(current ?? config), readers }));
      setNotice('Reader settings saved on this device.');
      setReaderMessage('Reader saved.');
    },
    onError: (cause) => { setError(errorMessage(cause)); setReaderMessage(errorMessage(cause)); },
  });

  const mapRootMutation = useMutation({
    mutationFn: ({ rootId, folder }: { rootId: string; folder: string }) => window.henshin.mapRoot(rootId, folder),
    onSuccess: (mappings) => {
      queryClient.setQueryData<Config>(configKey, (current) => ({ ...(current ?? config), mappings }));
      setNotice('Local folder mapping saved on this device.');
    },
    onError: (cause) => setError(errorMessage(cause)),
  });

  const ehMutation = useMutation({
    mutationFn: ({ resultOrigin, generation, body }: { resultOrigin: string; generation: number; body: Partial<EhSettingsValues> }) => {
      if (activeOriginRef.current !== resultOrigin || connectionTestGeneration.current !== generation) {
        throw new Error('The server connection changed before settings were saved.');
      }
      return window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', body);
    },
    onSuccess: (updated, variables) => {
      if (activeOriginRef.current !== variables.resultOrigin || connectionTestGeneration.current !== variables.generation) { return; }
      queryClient.setQueryData(ehSettingsQueryKey(variables.resultOrigin), updated);
      setDraft((current) => rebaseEhDraftForOrigin(current, activeOriginRef.current, variables.resultOrigin, ehValues(updated)));
      setEhMessage('Settings saved.');
    },
    onError: (cause, variables) => {
      if (activeOriginRef.current === variables.resultOrigin && connectionTestGeneration.current === variables.generation) {
        setEhMessage(errorMessage(cause));
      }
    },
  });

  const setEhValue = <K extends keyof EhSettingsValues>(key: K, value: EhSettingsValues[K]) => {
    setDraft((current) => ({ ...current, ehSettings: { ...current.ehSettings, [key]: value } }));
  };
  const setReaderDraft = (reader: ReaderProfile) => setDraft((current) => ({ ...current, reader, readerInitialized: true }));
  const updateConfig = (next: Config) => queryClient.setQueryData(configKey, next);

  const testConnection = async () => {
    setError(''); setBusy(true);
    const sameServer = sameServerOrigin(config.connection.url, draft.connectionUrl);
    if (!canChangeServer(config.connection.url, draft.connectionUrl, confirmDraftDiscard)) {
      setBusy(false);
      return;
    }
    setHealth('');
    const generation = ++connectionTestGeneration.current;
    try {
      const saved = await window.henshin.saveConfig({
        ...config,
        connection: { ...config.connection, url: draft.connectionUrl, token },
      });
      if (!sameServer) {
        queryClient.clear();
      }
      updateConfig(saved);
      setDraft((current) => ({ ...current, connectionUrl: saved.connection.url }));
      setToken('');
      const healthResult = await window.henshin.request<{ serverId: string; version: string }>('/api/health');
      if (generation !== connectionTestGeneration.current) { return; }
      setHealth(`Connected to ${healthResult.serverId} · v${healthResult.version}`);
      setNotice('Connection tested successfully.');
      setConnectionTested((version) => version + 1);
      const savedOrigin = new URL(saved.connection.url).origin;
      void queryClient.invalidateQueries({ queryKey: rootsQueryOptions(savedOrigin).queryKey })
        .catch((error_: unknown) => setError(errorMessage(error_)));
      await refreshOptionalEhSettings(() => queryClient.invalidateQueries({ queryKey: ehSettingsQueryOptions(savedOrigin).queryKey }));
    } catch (error_) {
      if (generation === connectionTestGeneration.current) {
        setHealth(''); setError(errorMessage(error_));
      }
    } finally { if (generation === connectionTestGeneration.current) { setBusy(false); } }
  };

  const saveEhSettings = async (clearCredentials = false) => {
    setEhMessage('');
    const requestGeneration = connectionTestGeneration.current;
    const body = ehSettingsUpdateBody(draft.ehSettings, draft.ehBaseline, clearCredentials);
    if (!clearCredentials && Object.keys(body).length === 0 && !ehCookieHeader) {
      setEhMessage('No settings changes to save.'); return;
    }
    if (clearCredentials) {
      const requestOrigin = origin;
      const submittedCookie = ehCookieHeader;
      try {
        const updated = await window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', { clearCredentials: true });
        if (activeOriginRef.current !== requestOrigin || connectionTestGeneration.current !== requestGeneration) { return; }
        queryClient.setQueryData(ehSettingsQueryKey(requestOrigin), updated);
        setDraft((current) => rebaseEhDraftForOrigin(current, activeOriginRef.current, requestOrigin, ehValues(updated)));
        setEhCookieHeader((current) => current === submittedCookie ? '' : current);
        setEhMessage('Credentials cleared.');
      } catch (error_) {
        if (activeOriginRef.current === requestOrigin && connectionTestGeneration.current === requestGeneration) {
          setEhMessage(errorMessage(error_));
        }
      }
      return;
    }
    if (ehCookieHeader) {
      const requestOrigin = origin;
      const submittedCookie = ehCookieHeader;
      try {
        const update = { ...ehSettingsUpdateBody(draft.ehSettings, draft.ehBaseline, false, submittedCookie) };
        if (activeOriginRef.current !== requestOrigin || connectionTestGeneration.current !== requestGeneration) { return; }
        const updated = await window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', update);
        if (activeOriginRef.current !== requestOrigin || connectionTestGeneration.current !== requestGeneration) { return; }
        queryClient.setQueryData(ehSettingsQueryKey(requestOrigin), updated);
        setDraft((current) => rebaseEhDraftForOrigin(current, activeOriginRef.current, requestOrigin, ehValues(updated)));
        setEhCookieHeader((current) => current === submittedCookie ? '' : current);
        setEhMessage('Settings saved.');
      } catch (error_) {
        if (activeOriginRef.current === requestOrigin && connectionTestGeneration.current === requestGeneration) {
          setEhMessage(errorMessage(error_));
        }
      }
      return;
    }
    ehMutation.mutate({ resultOrigin: origin, generation: requestGeneration, body });
  };

  const chooseLocalFolder = async (rootId: string) => {
    setError(''); setNotice('');
    try {
      const folder = await window.henshin.chooseDirectory();
      if (!folder) { return; }
      await mapRootMutation.mutateAsync({ rootId, folder });
    } catch { /* Mutation reports its error through the shared notice. */ }
  };

  const chooseExecutable = async () => {
    try {
      const executable = await window.henshin.chooseExecutable();
      if (executable) { setDraft((current) => ({ ...current, reader: { ...current.reader, executable } })); }
    } catch (error_) { setError(errorMessage(error_)); }
  };

  const addReader = () => setDraft((current) => ({
    ...current,
    reader: { id: crypto.randomUUID(), name: '', mode: 'executable', executable: '', args: [], isDefault: config.readers.length === 0 },
    readerArgs: '',
    readerInitialized: true,
  }));
  const saveReader = () => {
    const saved = { ...draft.reader, args: draft.reader.mode === 'system' ? [] : draft.readerArgs.split('\n').filter(Boolean) };
    const readers = [
      ...config.readers.filter((item) => item.id !== saved.id).map((item) => ({ ...item, isDefault: saved.isDefault ? false : item.isDefault })),
      saved,
    ];
    setReaderMessage('');
    saveReaderMutation.mutate(readers);
  };
  const saveReaderList = (readers: Array<ReaderProfile>) => saveReaderMutation.mutate(readers);

  return (
    <SettingsPageView
      config={config} roots={roots} connectionUrl={draft.connectionUrl} setConnectionUrl={(connectionUrl) => setDraft((current) => ({ ...current, connectionUrl, connectionInitialized: true }))}
      token={token} setToken={setToken} health={health} connectionBusy={busy} onTestConnection={() => void testConnection()}
      ehSettings={{ ...defaultEhSettings, ...draft.ehSettings, credentialsConfigured: ehQuery.data?.credentialsConfigured ?? defaultEhSettings.credentialsConfigured }}
      setEhValue={setEhValue} ehCookieHeader={ehCookieHeader} setEhCookieHeader={setEhCookieHeader} ehMessage={ehMessage}
      onSaveEh={() => void saveEhSettings()} onClearCredentials={() => void saveEhSettings(true)} ehSaving={ehMutation.isPending}
      onChooseLocalFolder={(id) => void chooseLocalFolder(id)} reader={draft.reader} setReader={setReaderDraft}
      readerArgs={draft.readerArgs} setReaderArgs={(readerArgs) => setDraft((current) => ({ ...current, readerArgs }))}
      onChooseExecutable={() => void chooseExecutable()} onSaveReader={saveReader} onAddReader={addReader} onSaveReaderList={saveReaderList}
      readerMessage={readerMessage}
    />
  );
}

export type SettingsPageViewProps = {
  config: Config; roots: Array<Root>; connectionUrl: string; setConnectionUrl: (value: string) => void;
  token: string; setToken: (value: string) => void; health: string; connectionBusy?: boolean; onTestConnection: () => void;
  ehSettings: EhSettings; setEhValue: <K extends keyof EhSettingsValues>(key: K, value: EhSettingsValues[K]) => void;
  ehCookieHeader: string; setEhCookieHeader: (value: string) => void; ehMessage: string; onSaveEh: () => void; onClearCredentials: () => void; ehSaving?: boolean;
  onChooseLocalFolder: (id: string) => void; reader: ReaderProfile; setReader: (reader: ReaderProfile) => void; readerArgs: string; setReaderArgs: (value: string) => void;
  onChooseExecutable: () => void; onSaveReader: () => void; onAddReader: () => void; onSaveReaderList: (readers: Array<ReaderProfile>) => void; readerMessage: string;
};

export function SettingsPageView(props: SettingsPageViewProps) {
  const { config, roots } = props;
  return (
    <main className="content grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Server connection</CardTitle><CardDescription>Connect this desktop to your Henshin server.</CardDescription></CardHeader>
        <CardContent className="grid gap-4">
          <Field label="Server URL"><Input aria-label="Server URL" value={props.connectionUrl} onChange={(event) => props.setConnectionUrl(event.target.value)} placeholder="http://127.0.0.1:4317" /></Field>
          <Field label="Bearer token"><Input aria-label="Bearer token" type="password" autoComplete="new-password" value={props.token} onChange={(event) => props.setToken(event.target.value)} placeholder={config.connection.tokenConfigured ? 'Saved; enter a new token to replace' : 'Enter token'} /></Field>
          <div className="flex flex-wrap items-center gap-3"><Button disabled={props.connectionBusy} onClick={props.onTestConnection}>{props.connectionBusy ? 'Testing…' : 'Save and test connection'}</Button>{props.health && <span className="text-sm text-stone-600" role="status">{props.health}</span>}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>E-Hentai / ExHentai lookup</CardTitle><CardDescription>Choose how Henshin looks up and refreshes gallery metadata.</CardDescription></CardHeader>
        <CardContent className="grid gap-4">
          <Field label="Default site"><select className="settings-select h-10 rounded-md border border-stone-300 bg-white px-3 text-sm" value={props.ehSettings.site} onChange={(event) => props.setEhValue('site', event.target.value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org')}><option value="e-hentai.org">e-hentai.org</option><option value="exhentai.org">exhentai.org</option></select></Field>
          <Field label="Preferred language"><Input value={props.ehSettings.language} onChange={(event) => props.setEhValue('language', event.target.value)} placeholder="Any language" /></Field>
          <div className="grid gap-3">
            <Check label="Try cover search first, then fall back to title" checked={props.ehSettings.useThumbnails} onChange={(value) => props.setEhValue('useThumbnails', value)} />
            <Check label="Use a bracketed filename number as gallery ID" checked={props.ehSettings.searchGid} onChange={(value) => props.setEhValue('searchGid', value)} />
            <Check label="Include expunged galleries" checked={props.ehSettings.includeExpunged} onChange={(value) => props.setEhValue('includeExpunged', value)} />
            <Check label="Prefer the original gallery title" checked={props.ehSettings.preferOriginalTitle} onChange={(value) => props.setEhValue('preferOriginalTitle', value)} />
            <Check label="Include uploader and upload time" checked={props.ehSettings.additionalTags} onChange={(value) => props.setEhValue('additionalTags', value)} />
          </div>
          <Field label="Wait between books in a batch (seconds)"><Input type="number" min={0} max={20} step={1} value={props.ehSettings.interval} onChange={(event) => props.setEhValue('interval', event.target.value === '' ? 0 : Number(event.target.value))} /></Field>
          <p className="text-sm text-stone-600">Credentials: {props.ehSettings.credentialsConfigured ? 'Configured' : 'Not configured'}</p>
          <Field label="Named EH login cookies"><Input type="password" autoComplete="new-password" value={props.ehCookieHeader} onChange={(event) => props.setEhCookieHeader(event.target.value)} placeholder="Paste the server-supported name=value cookies" /></Field>
          <Check label="Send configured cookies to public e-hentai.org searches" checked={props.ehSettings.sendCookiesToEHentai} onChange={(value) => props.setEhValue('sendCookiesToEHentai', value)} />
          <p className="text-xs text-stone-500">This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never returned to the desktop.</p>
          <div className="flex flex-wrap items-center gap-2"><Button disabled={props.ehSaving} onClick={props.onSaveEh}>Save lookup settings</Button><Button variant="outline" disabled={!props.ehSettings.credentialsConfigured} onClick={props.onClearCredentials}>Clear credentials</Button>{props.ehMessage && <span className="text-sm text-stone-600" role="status">{props.ehMessage}</span>}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Database backup and restore</CardTitle><CardDescription>Back up or restore the server database from its command line.</CardDescription></CardHeader>
        <CardContent className="grid gap-3 text-sm text-stone-600">
          <p>Use the server CLI: <code>henshin-server backup --data-dir &lt;dir&gt; --out &lt;file.sqlite&gt;</code> works while the server is running or stopped. Restore with <code>henshin-server restore --data-dir &lt;dir&gt; --in &lt;file.sqlite&gt;</code> only while the server is stopped. Restore keeps the previous database and WAL/SHM files in a <code>pre-restore-*</code> folder and clears covers for regeneration.</p>
          <p><strong>Included:</strong> the application database (roots, entries, E-Hentai metadata and tags, personal titles, notes, tag overrides, and open history). <strong>Outside this backup:</strong> original comic files on the NAS, server secrets and ExHentai credentials, this device’s <code>desktop-config.json</code>, and the regenerable cover cache.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Local root mappings</CardTitle><CardDescription>Choose the local folder that corresponds to each server root.</CardDescription></CardHeader>
        <CardContent className="grid gap-3">
          {roots.length === 0 ? <p className="text-sm text-stone-500">Connect to the server to load roots.</p> : roots.map((root) => <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 pt-3" key={root.id}><strong className="min-w-32 flex-1">{root.label}</strong><span className="min-w-36 flex-1 break-all text-sm text-stone-500">{config.mappings[root.id] || 'Not mapped'}</span><Button variant="outline" onClick={() => props.onChooseLocalFolder(root.id)}>Choose local folder</Button></div>)}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader><div className="flex items-center justify-between gap-3"><div><CardTitle>External readers</CardTitle><CardDescription>Save device-specific apps used to open comic files.</CardDescription></div><Button variant="outline" onClick={props.onAddReader}>Add reader</Button></div></CardHeader>
        <CardContent className="grid gap-4">
          {config.readers.map((candidate) => <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3" key={candidate.id}><strong className="mr-auto">{candidate.name}{candidate.isDefault && <span className="ml-2 rounded-full bg-stone-100 px-2 py-1 text-xs">Default</span>}</strong><Button variant="ghost" size="sm" onClick={() => { props.setReader(candidate); props.setReaderArgs(candidate.args.join('\n')); }}>Edit</Button><Button variant="ghost" size="sm" onClick={() => props.onSaveReaderList(config.readers.filter((item) => item.id !== candidate.id))}>Delete</Button><Button variant="outline" size="sm" onClick={() => props.onSaveReaderList(config.readers.map((item) => ({ ...item, isDefault: item.id === candidate.id })))}>Set default</Button></div>)}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Reader name"><Input aria-label="Reader name" value={props.reader.name} onChange={(event) => props.setReader({ ...props.reader, name: event.target.value })} /></Field>
            <Field label="Mode"><select className="settings-select h-10 rounded-md border border-stone-300 bg-white px-3 text-sm" value={props.reader.mode} onChange={(event) => props.setReader({ ...props.reader, mode: event.target.value === 'system' ? 'system' : 'executable' })}><option value="executable">Executable</option><option value="system">System default app</option></select></Field>
          </div>
          {props.reader.mode === 'executable' && <>
            <div className="flex flex-wrap items-end gap-3"><Field label="Executable path"><Input value={props.reader.executable ?? ''} onChange={(event) => props.setReader({ ...props.reader, executable: event.target.value })} /></Field><Button variant="outline" onClick={props.onChooseExecutable}>Choose executable</Button></div>
            <Field label="Arguments (one per line; file path is appended)"><Textarea rows={3} value={props.readerArgs} onChange={(event) => props.setReaderArgs(event.target.value)} /></Field>
          </>}
          <Check label="Use as default reader" checked={props.reader.isDefault} onChange={(isDefault) => props.setReader({ ...props.reader, isDefault })} />
          <div className="flex items-center gap-3"><Button onClick={props.onSaveReader}>Save reader</Button>{props.readerMessage && <span className="text-sm text-stone-600" role="status">{props.readerMessage}</span>}</div>
        </CardContent>
      </Card>
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <Label className="grid gap-1.5">{label}{children}</Label>;
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex items-start gap-2 text-sm text-stone-700"><input type="checkbox" className="mt-0.5 size-4 accent-stone-800" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function ehValues(settings: EhSettings): EhSettingsValues {
  return {
    site: settings.site,
    language: settings.language,
    useThumbnails: settings.useThumbnails,
    searchGid: settings.searchGid,
    preferOriginalTitle: settings.preferOriginalTitle,
    additionalTags: settings.additionalTags,
    includeExpunged: settings.includeExpunged,
    interval: settings.interval,
    sendCookiesToEHentai: settings.sendCookiesToEHentai,
  };
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { noticeAtom, errorAtom } from './appState.js';
import { connectionDraftAtom, ehDraftAtom, readerDraftAtom } from './settingsState.js';
import { ehSettingsUpdateBody, sameServerOrigin } from './libraryState.js';
import type { EhSettingsValues } from './libraryState.js';
import type { DesktopConfigView, ReaderProfile } from '../shared/ipc.js';
import { desktopConfigQueryOptions, desktopConfigQueryKey, ehSettingsQueryKey, ehSettingsQueryOptions, rootsQueryOptions } from './queryOptions.js';
import type { EhSettings } from './queryOptions.js';
import { resetServerScopedState } from './serverState.js';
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
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  return <main className="content grid gap-4 lg:grid-cols-2">
    <ConnectionSettings confirmDraftDiscard={confirmDraftDiscard} />
    <EhSettingsForm />
    <BackupInfo />
    <RootMappings />
    <ReaderSettings className="lg:col-span-2" />
  </main>;
}

export function ConnectionSettings({ confirmDraftDiscard }: { confirmDraftDiscard: () => boolean }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const setNotice = useSetAtom(noticeAtom);
  const setError = useSetAtom(errorAtom);
  const [draft, setDraft] = useAtom(connectionDraftAtom);
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const [token, setToken] = useState('');
  const [health, setHealth] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => {
    if (configQuery.data && !draft.connectionInitialized) {
      setDraft((current) => ({ ...current, connectionUrl: configQuery.data.connection.url, connectionInitialized: true }));
    }
  }, [configQuery.data, draft.connectionInitialized, setDraft]);
  const testConnection = async () => {
    setError(''); setBusy(true);
    const sameServer = sameServerOrigin(config.connection.url, draft.connectionUrl);
    if (!canChangeServer(config.connection.url, draft.connectionUrl, confirmDraftDiscard)) { setBusy(false); return; }
    setHealth('');
    const requestGeneration = ++generation.current;
    try {
      const saved = await window.henshin.saveConfig({ ...config, connection: { ...config.connection, url: draft.connectionUrl, token } });
      if (!sameServer) { resetServerScopedState(queryClient, store); }
      queryClient.setQueryData<Config>(configKey, saved);
      setDraft((current) => ({ ...current, connectionUrl: saved.connection.url }));
      setToken('');
      const result = await window.henshin.request<{ serverId: string; version: string }>('/api/health');
      if (requestGeneration !== generation.current) { return; }
      setHealth(`Connected to ${result.serverId} · v${result.version}`);
      setNotice('Connection tested successfully.');
      const savedOrigin = new URL(saved.connection.url).origin;
      void queryClient.invalidateQueries({ queryKey: rootsQueryOptions(savedOrigin).queryKey }).catch((error_: unknown) => setError(errorMessage(error_)));
      await refreshOptionalEhSettings(() => queryClient.invalidateQueries({ queryKey: ehSettingsQueryOptions(savedOrigin).queryKey }));
    } catch (error_) {
      if (requestGeneration === generation.current) { setHealth(''); setError(errorMessage(error_)); }
    } finally { if (requestGeneration === generation.current) { setBusy(false); } }
  };
  return <Card>
    <CardHeader><CardTitle>Server connection</CardTitle><CardDescription>Connect this desktop to your Henshin server.</CardDescription></CardHeader>
    <CardContent className="grid gap-4">
      <Field label="Server URL"><Input aria-label="Server URL" value={draft.connectionUrl} onChange={(event) => setDraft((current) => ({ ...current, connectionUrl: event.target.value, connectionInitialized: true }))} placeholder="http://127.0.0.1:4317" /></Field>
      <Field label="Bearer token"><Input aria-label="Bearer token" type="password" autoComplete="new-password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={config.connection.tokenConfigured ? 'Saved; enter a new token to replace' : 'Enter token'} /></Field>
      <div className="flex flex-wrap items-center gap-3"><Button disabled={busy} onClick={() => void testConnection()}>{busy ? 'Testing…' : 'Save and test connection'}</Button>{health && <span className="text-sm text-stone-600" role="status">{health}</span>}</div>
    </CardContent>
  </Card>;
}

export function EhSettingsForm() {
  const queryClient = useQueryClient();
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const origin = (() => { try { return new URL(config.connection.url).origin; } catch { return ''; } })();
  const query = useQuery(ehSettingsQueryOptions(origin));
  const [draft, setDraft] = useAtom(ehDraftAtom);
  const [cookie, setCookie] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const activeOrigin = useRef(origin);
  const previousOrigin = useRef(origin);
  const generation = useRef(0);
  useLayoutEffect(() => { activeOrigin.current = origin; }, [origin]);
  useEffect(() => {
    if (previousOrigin.current !== origin || (draft.ehOrigin && draft.ehOrigin !== origin)) {
      generation.current += 1;
      setDraft((current) => resetEhDraftForOrigin(current, origin));
      setCookie(''); setMessage(''); setSaving(false);
    }
    previousOrigin.current = origin;
    activeOrigin.current = origin;
  }, [draft.ehOrigin, origin, setDraft]);
  useEffect(() => {
    if (query.data) setDraft((current) => rebaseEhDraftForOrigin(current, activeOrigin.current, origin, ehValues(query.data!)));
  }, [query.data, origin, setDraft]);
  const change = <K extends keyof EhSettingsValues>(key: K, value: EhSettingsValues[K]) => setDraft((current) => ({ ...current, ehSettings: { ...current.ehSettings, [key]: value } }));
  const save = async (clearCredentials = false) => {
    const requestOrigin = origin;
    const requestGeneration = generation.current;
    const submittedCookie = cookie;
    const body = clearCredentials ? { clearCredentials: true } : ehSettingsUpdateBody(draft.ehSettings, draft.ehBaseline, false, cookie || undefined);
    setMessage('');
    if (!clearCredentials && Object.keys(body).length === 0) { setMessage('No settings changes to save.'); return; }
    setSaving(true);
    try {
      const updated = await window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', body);
      if (activeOrigin.current !== requestOrigin || generation.current !== requestGeneration) return;
      queryClient.setQueryData(ehSettingsQueryKey(requestOrigin), updated);
      setDraft((current) => rebaseEhDraftForOrigin(current, activeOrigin.current, requestOrigin, ehValues(updated)));
      if (submittedCookie) setCookie((current) => current === submittedCookie ? '' : current);
      setMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error_) {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) setMessage(errorMessage(error_));
    } finally { if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) setSaving(false); }
  };
  const settings = { ...defaultEhSettings, ...draft.ehSettings, credentialsConfigured: query.data?.credentialsConfigured ?? defaultEhSettings.credentialsConfigured };
  return <Card>
    <CardHeader><CardTitle>E-Hentai / ExHentai lookup</CardTitle><CardDescription>Choose how Henshin looks up and refreshes gallery metadata.</CardDescription></CardHeader>
    <CardContent className="grid gap-4">
      <Field label="Default site"><select className="settings-select h-10 rounded-md border border-stone-300 bg-white px-3 text-sm" value={settings.site} onChange={(event) => change('site', event.target.value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org')}><option value="e-hentai.org">e-hentai.org</option><option value="exhentai.org">exhentai.org</option></select></Field>
      <Field label="Preferred language"><Input value={settings.language} onChange={(event) => change('language', event.target.value)} placeholder="Any language" /></Field>
      <div className="grid gap-3">
        <Check label="Try cover search first, then fall back to title" checked={settings.useThumbnails} onChange={(value) => change('useThumbnails', value)} />
        <Check label="Use a bracketed filename number as gallery ID" checked={settings.searchGid} onChange={(value) => change('searchGid', value)} />
        <Check label="Include expunged galleries" checked={settings.includeExpunged} onChange={(value) => change('includeExpunged', value)} />
        <Check label="Prefer the original gallery title" checked={settings.preferOriginalTitle} onChange={(value) => change('preferOriginalTitle', value)} />
        <Check label="Include uploader and upload time" checked={settings.additionalTags} onChange={(value) => change('additionalTags', value)} />
      </div>
      <Field label="Wait between books in a batch (seconds)"><Input type="number" min={0} max={20} step={1} value={settings.interval} onChange={(event) => change('interval', event.target.value === '' ? 0 : Number(event.target.value))} /></Field>
      <p className="text-sm text-stone-600">Credentials: {settings.credentialsConfigured ? 'Configured' : 'Not configured'}</p>
      <Field label="Named EH login cookies"><Input type="password" autoComplete="new-password" value={cookie} onChange={(event) => setCookie(event.target.value)} placeholder="Paste the server-supported name=value cookies" /></Field>
      <Check label="Send configured cookies to public e-hentai.org searches" checked={settings.sendCookiesToEHentai} onChange={(value) => change('sendCookiesToEHentai', value)} />
      <p className="text-xs text-stone-500">This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never returned to the desktop.</p>
      <div className="flex flex-wrap items-center gap-2"><Button disabled={saving} onClick={() => void save()}>Save lookup settings</Button><Button variant="outline" disabled={saving || !settings.credentialsConfigured} onClick={() => void save(true)}>Clear credentials</Button>{message && <span className="text-sm text-stone-600" role="status">{message}</span>}</div>
    </CardContent>
  </Card>;
}

export function BackupInfo() {
  return <Card>
    <CardHeader><CardTitle>Database backup and restore</CardTitle><CardDescription>Back up or restore the server database from its command line.</CardDescription></CardHeader>
    <CardContent className="grid gap-3 text-sm text-stone-600">
      <p>Use the server CLI: <code>henshin-server backup --data-dir &lt;dir&gt; --out &lt;file.sqlite&gt;</code> works while the server is running or stopped. Restore with <code>henshin-server restore --data-dir &lt;dir&gt; --in &lt;file.sqlite&gt;</code> only while the server is stopped. Restore keeps the previous database and WAL/SHM files in a <code>pre-restore-*</code> folder and clears covers for regeneration.</p>
      <p><strong>Included:</strong> the application database (roots, entries, E-Hentai metadata and tags, personal titles, notes, tag overrides, and open history). <strong>Outside this backup:</strong> original comic files on the NAS, server secrets and ExHentai credentials, this device’s <code>desktop-config.json</code>, and the regenerable cover cache.</p>
    </CardContent>
  </Card>;
}

export function RootMappings() {
  const queryClient = useQueryClient();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const origin = (() => { try { return new URL(config.connection.url).origin; } catch { return ''; } })();
  const rootsQuery = useQuery(rootsQueryOptions(origin));
  const mapping = useMutation({
    mutationFn: ({ rootId, folder }: { rootId: string; folder: string }) => window.henshin.mapRoot(rootId, folder),
    onSuccess: (mappings) => {
      queryClient.setQueryData<Config>(configKey, (current) => ({ ...(current ?? config), mappings }));
      setNotice('Local folder mapping saved on this device.');
    },
    onError: (cause) => setError(errorMessage(cause)),
  });
  const choose = async (rootId: string) => {
    setError(''); setNotice('');
    try {
      const folder = await window.henshin.chooseDirectory();
      if (folder) await mapping.mutateAsync({ rootId, folder });
    } catch { /* Mutation reports its error through the shared error notice. */ }
  };
  const roots = rootsQuery.data ?? [];
  return <Card>
    <CardHeader><CardTitle>Local root mappings</CardTitle><CardDescription>Choose the local folder that corresponds to each server root.</CardDescription></CardHeader>
    <CardContent className="grid gap-3">
      {roots.length === 0 ? <p className="text-sm text-stone-500">Connect to the server to load roots.</p> : roots.map((root) => <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 pt-3" key={root.id}><strong className="min-w-32 flex-1">{root.label}</strong><span className="min-w-36 flex-1 break-all text-sm text-stone-500">{config.mappings[root.id] || 'Not mapped'}</span><Button variant="outline" disabled={mapping.isPending} onClick={() => void choose(root.id)}>Choose local folder</Button></div>)}
    </CardContent>
  </Card>;
}

export function ReaderSettings({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const [draft, setDraft] = useAtom(readerDraftAtom);
  const [message, setMessage] = useState('');
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  useEffect(() => {
    if (config.readers.length && !draft.readerInitialized) {
      const selected = config.readers.find((item) => item.isDefault) ?? config.readers[0];
      setDraft((current) => ({ ...current, reader: selected, readerArgs: selected.args.join('\n'), readerInitialized: true }));
    }
  }, [config.readers, draft.readerInitialized, setDraft]);
  const mutation = useMutation({
    mutationFn: (readers: Array<ReaderProfile>) => window.henshin.saveReaders(readers),
    onSuccess: (readers) => {
      queryClient.setQueryData<Config>(configKey, (current) => ({ ...(current ?? config), readers }));
      setNotice('Reader settings saved on this device.'); setMessage('Reader saved.');
    },
    onError: (cause) => { setError(errorMessage(cause)); setMessage(errorMessage(cause)); },
  });
  const edit = (reader: ReaderProfile) => setDraft((current) => ({ ...current, reader, readerArgs: reader.args.join('\n'), readerInitialized: true }));
  const change = (reader: ReaderProfile) => setDraft((current) => ({ ...current, reader, readerInitialized: true }));
  const saveList = (readers: Array<ReaderProfile>) => mutation.mutate(readers);
  const save = () => {
    const current = draft.reader;
    const saved = { ...current, args: current.mode === 'system' ? [] : draft.readerArgs.split('\n').filter(Boolean) };
    saveList([...config.readers.filter((item) => item.id !== saved.id).map((item) => ({ ...item, isDefault: saved.isDefault ? false : item.isDefault })), saved]);
  };
  const add = () => setDraft((current) => ({ ...current, reader: { id: crypto.randomUUID(), name: '', mode: 'executable', executable: '', args: [], isDefault: config.readers.length === 0 }, readerArgs: '', readerInitialized: true }));
  const chooseExecutable = async () => {
    try { const executable = await window.henshin.chooseExecutable(); if (executable) change({ ...draft.reader, executable }); }
    catch (cause) { setError(errorMessage(cause)); }
  };
  return <Card className={className}>
    <CardHeader><div className="flex items-center justify-between gap-3"><div><CardTitle>External readers</CardTitle><CardDescription>Save device-specific apps used to open comic files.</CardDescription></div><Button variant="outline" onClick={add}>Add reader</Button></div></CardHeader>
    <CardContent className="grid gap-4">
      {config.readers.map((candidate) => <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3" key={candidate.id}><strong className="mr-auto">{candidate.name}{candidate.isDefault && <span className="ml-2 rounded-full bg-stone-100 px-2 py-1 text-xs">Default</span>}</strong><Button variant="ghost" size="sm" onClick={() => edit(candidate)}>Edit</Button><Button variant="ghost" size="sm" onClick={() => saveList(config.readers.filter((item) => item.id !== candidate.id))}>Delete</Button><Button variant="outline" size="sm" onClick={() => saveList(config.readers.map((item) => ({ ...item, isDefault: item.id === candidate.id })))}>Set default</Button></div>)}
      <div className="grid gap-4 md:grid-cols-2"><Field label="Reader name"><Input aria-label="Reader name" value={draft.reader.name} onChange={(event) => change({ ...draft.reader, name: event.target.value })} /></Field><Field label="Mode"><select className="settings-select h-10 rounded-md border border-stone-300 bg-white px-3 text-sm" value={draft.reader.mode} onChange={(event) => change({ ...draft.reader, mode: event.target.value === 'system' ? 'system' : 'executable' })}><option value="executable">Executable</option><option value="system">System default app</option></select></Field></div>
      {draft.reader.mode === 'executable' && <><div className="flex flex-wrap items-end gap-3"><Field label="Executable path"><Input value={draft.reader.executable ?? ''} onChange={(event) => change({ ...draft.reader, executable: event.target.value })} /></Field><Button variant="outline" onClick={() => void chooseExecutable()}>Choose executable</Button></div><Field label="Arguments (one per line; file path is appended)"><Textarea rows={3} value={draft.readerArgs} onChange={(event) => setDraft((current) => ({ ...current, readerArgs: event.target.value }))} /></Field></>}
      <Check label="Use as default reader" checked={draft.reader.isDefault} onChange={(isDefault) => change({ ...draft.reader, isDefault })} />
      <div className="flex items-center gap-3"><Button disabled={mutation.isPending} onClick={save}>Save reader</Button>{message && <span className="text-sm text-stone-600" role="status">{message}</span>}</div>
    </CardContent>
  </Card>;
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

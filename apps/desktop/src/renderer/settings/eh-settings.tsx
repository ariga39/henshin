import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ehSettingsUpdateBody } from '../domain/library-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';
import { desktopConfigQueryOptions, ehSettingsQueryKey, ehSettingsQueryOptions, entriesQueryPrefix, entryDetailsQueryPrefix } from '../domain/query-options.js';
import type { EhSettings } from '../domain/query-options.js';
import { ehDefaults, ehDraftAtom, rebaseEhDraftForOrigin, resetEhDraftForOrigin } from './eh-settings-state.js';
import { emptyConfig, errorMessage, Field, Check } from './settings-common.js';

export function EhSettings() {
  const queryClient = useQueryClient();
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const origin = getServerOrigin(config.connection.url);
  const connected = Boolean(origin && config.connection.tokenConfigured);
  const settingsQuery = useQuery({ ...ehSettingsQueryOptions(origin), enabled: connected });
  const [draft, setDraft] = useAtom(ehDraftAtom);
  const [cookie, setCookie] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const activeOrigin = useRef(origin);
  const previousOrigin = useRef(origin);
  const generation = useRef(0);

  useLayoutEffect(() => { activeOrigin.current = origin; }, [origin]);
  useEffect(() => () => { generation.current += 1; }, []);
  useEffect(() => {
    if (previousOrigin.current !== origin || (draft.ehOrigin && draft.ehOrigin !== origin)) {
      generation.current += 1;
      setDraft((current) => resetEhDraftForOrigin(current, origin));
      setCookie('');
      setMessage('');
      setSaving(false);
    }
    previousOrigin.current = origin;
    activeOrigin.current = origin;
  }, [draft.ehOrigin, origin, setDraft]);
  useEffect(() => {
    const loadedSettings = settingsQuery.data;
    if (!loadedSettings) { return; }
    setDraft((current) => rebaseEhDraftForOrigin(
      current,
      activeOrigin.current,
      origin,
      ehValues(loadedSettings),
    ));
  }, [settingsQuery.data, origin, setDraft]);

  const change = <K extends keyof EhSettingsValues>(key: K, value: EhSettingsValues[K]) => {
    setDraft((current) => ({
      ...current,
      ehSettings: { ...current.ehSettings, [key]: value },
    }));
  };

  const save = async (clearCredentials = false) => {
    const requestOrigin = origin;
    const requestGeneration = generation.current;
    const submittedCookie = cookie;
    const body = clearCredentials
      ? { clearCredentials: true }
      : ehSettingsUpdateBody(draft.ehSettings, draft.ehBaseline, false, cookie || undefined);
    setMessage('');
    if (!clearCredentials && Object.keys(body).length === 0) {
      setMessage('No settings changes to save.');
      return;
    }

    setSaving(true);
    try {
      const updated = await window.henshin.request<EhSettings>('/api/settings/eh', 'PUT', body);
      if (activeOrigin.current !== requestOrigin || generation.current !== requestGeneration) { return; }
      queryClient.setQueryData(ehSettingsQueryKey(requestOrigin), updated);
      if ('preferOriginalTitle' in body) {
        await queryClient.invalidateQueries({ queryKey: entriesQueryPrefix(requestOrigin) });
        await queryClient.invalidateQueries({ queryKey: entryDetailsQueryPrefix(requestOrigin) });
      }
      setDraft((current) => rebaseEhDraftForOrigin(
        current,
        activeOrigin.current,
        requestOrigin,
        ehValues(updated),
      ));
      if (submittedCookie) { setCookie((current) => current === submittedCookie ? '' : current); }
      setMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error) {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) {
        setMessage(errorMessage(error));
      }
    } finally {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) { setSaving(false); }
    }
  };

  const settings: EhSettings = {
    ...ehDefaults,
    ...draft.ehSettings,
    credentialsConfigured: settingsQuery.data?.credentialsConfigured ?? false,
  };

  return <Card>
    <CardHeader>
      <CardTitle>E-Hentai / ExHentai lookup</CardTitle>
      <CardDescription>Choose how Henshin looks up and refreshes gallery metadata.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-4">
      {!connected && <p className="text-sm text-stone-500">Connect to a server to load lookup settings.</p>}
      {connected && settingsQuery.isPending && <p role="status" className="text-sm text-stone-500">Loading lookup settings…</p>}
      {connected && settingsQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load lookup settings: {errorMessage(settingsQuery.error)}</p>}
      <Field label="Default site">
        <select
          className="h-10 rounded-md border border-stone-300 bg-white px-3 text-sm"
          value={settings.site}
          onChange={(event) => change('site', event.target.value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org')}
        >
          <option value="e-hentai.org">e-hentai.org</option>
          <option value="exhentai.org">exhentai.org</option>
        </select>
      </Field>
      <Field label="Preferred language">
        <Input value={settings.language} onChange={(event) => change('language', event.target.value)} placeholder="Any language" />
      </Field>
      <div className="grid gap-3">
        <Check label="Try cover search first, then fall back to title" checked={settings.useThumbnails} onChange={(value) => change('useThumbnails', value)} />
        <Check label="Use a bracketed filename number as gallery ID" checked={settings.searchGid} onChange={(value) => change('searchGid', value)} />
        <Check label="Include expunged galleries" checked={settings.includeExpunged} onChange={(value) => change('includeExpunged', value)} />
        <Check label="Prefer the original gallery title" checked={settings.preferOriginalTitle} onChange={(value) => change('preferOriginalTitle', value)} />
        <Check label="Include uploader and upload time" checked={settings.additionalTags} onChange={(value) => change('additionalTags', value)} />
      </div>
      <Field label="Wait between books in a batch (seconds)">
        <Input
          type="number"
          min={0}
          max={20}
          step={1}
          value={settings.interval}
          onChange={(event) => change('interval', event.target.value === '' ? 0 : Number(event.target.value))}
        />
      </Field>
      <p className="text-sm text-stone-600">
        Credentials: {settings.credentialsConfigured ? 'Configured' : 'Not configured'}
      </p>
      <Field label="Named EH login cookies">
        <Input
          type="password"
          autoComplete="new-password"
          value={cookie}
          onChange={(event) => setCookie(event.target.value)}
          placeholder="Paste the server-supported name=value cookies"
        />
      </Field>
      <Check
        label="Send configured cookies to public e-hentai.org searches"
        checked={settings.sendCookiesToEHentai}
        onChange={(value) => change('sendCookiesToEHentai', value)}
      />
      <p className="text-xs text-stone-500">
        This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never returned to the desktop.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={saving} onClick={() => void save()}>Save lookup settings</Button>
        <Button variant="outline" disabled={saving || !settings.credentialsConfigured} onClick={() => void save(true)}>
          Clear credentials
        </Button>
        {message && <span className="text-sm text-stone-600" role="status">{message}</span>}
      </div>
    </CardContent>
  </Card>;
}

function getServerOrigin(url: string): string {
  try { return new URL(url).origin; } catch { return ''; }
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

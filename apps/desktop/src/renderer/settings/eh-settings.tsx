import { useForm, useStore } from '@tanstack/react-form';
import { useSaveEhSettings, useEhSettings } from '../api/gallery.js';
import { useAtom, useAtomValue } from 'jotai';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ehSettingsUpdateBody } from '../domain/library-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';
import type { EhSettings as EhSettingsData } from '../api/queries.js';
import { adoptEhSaveResult, adoptEhSettingsQuery, ehDefaults, ehDraftAtom, resetEhDraftForOrigin } from './eh-settings-state.js';
import type { EhDraft } from './eh-settings-state.js';
import { desktopConfigAtom } from '../shell/local-config-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

export function EhSettings() {
  const config = useAtomValue(desktopConfigAtom);
  const origin = getServerOrigin(config.connection.url);
  const connected = Boolean(origin && config.connection.tokenConfigured);
  const settingsQuery = useEhSettings(origin, connected);
  const saveSettings = useSaveEhSettings();
  const [draft, setDraft] = useAtom(ehDraftAtom);
  const [cookie, setCookie] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const activeOrigin = useRef(origin);
  const previousOrigin = useRef(origin);
  const generation = useRef(0);
  const draftRef = useRef(draft);
  const hydrated = useRef(false);

  const rememberDraft = useCallback((next: EhDraft) => {
    draftRef.current = next;
    setDraft(next);
  }, [setDraft]);

  const form = useForm({
    defaultValues: draft.ehBaseline,
    onSubmit: async ({ value }) => save(false, value),
  });
  const values = useStore(form.baseStore, (state) => state.values);
  const isDirty = useStore(form.store, (state) => state.isDirty);

  useLayoutEffect(() => {
    if (!hydrated.current) {
      if (draft.ehSettings.site !== draft.ehBaseline.site) { form.setFieldValue('site', draft.ehSettings.site); }
      if (draft.ehSettings.language !== draft.ehBaseline.language) { form.setFieldValue('language', draft.ehSettings.language); }
      if (draft.ehSettings.useThumbnails !== draft.ehBaseline.useThumbnails) { form.setFieldValue('useThumbnails', draft.ehSettings.useThumbnails); }
      if (draft.ehSettings.searchGid !== draft.ehBaseline.searchGid) { form.setFieldValue('searchGid', draft.ehSettings.searchGid); }
      if (draft.ehSettings.preferOriginalTitle !== draft.ehBaseline.preferOriginalTitle) { form.setFieldValue('preferOriginalTitle', draft.ehSettings.preferOriginalTitle); }
      if (draft.ehSettings.additionalTags !== draft.ehBaseline.additionalTags) { form.setFieldValue('additionalTags', draft.ehSettings.additionalTags); }
      if (draft.ehSettings.includeExpunged !== draft.ehBaseline.includeExpunged) { form.setFieldValue('includeExpunged', draft.ehSettings.includeExpunged); }
      if (draft.ehSettings.interval !== draft.ehBaseline.interval) { form.setFieldValue('interval', draft.ehSettings.interval); }
      if (draft.ehSettings.sendCookiesToEHentai !== draft.ehBaseline.sendCookiesToEHentai) { form.setFieldValue('sendCookiesToEHentai', draft.ehSettings.sendCookiesToEHentai); }
      hydrated.current = true;
    }
    activeOrigin.current = origin;
  }, [draft.ehBaseline, draft.ehSettings, form, origin, rememberDraft]);
  useEffect(() => () => { generation.current += 1; }, []);
  useLayoutEffect(() => {
    if (previousOrigin.current !== origin || (draft.ehOrigin && draft.ehOrigin !== origin)) {
      generation.current += 1;
      const reset = resetEhDraftForOrigin(origin);
      form.reset(reset.ehSettings);
      rememberDraft(reset);
      setCookie('');
      setMessage('');
      setSaving(false);
    }
    previousOrigin.current = origin;
    activeOrigin.current = origin;
  }, [draft.ehOrigin, form, origin, rememberDraft]);
  useEffect(() => {
    const loadedSettings = settingsQuery.data;
    if (!loadedSettings || activeOrigin.current !== origin) { return; }
    if (draftRef.current.ehOrigin && draftRef.current.ehOrigin !== origin) { return; }
    const next = adoptEhSettingsQuery(draftRef.current, origin, ehValues(loadedSettings), isDirty);
    if (next !== draftRef.current) {
      form.reset(next.ehSettings);
      rememberDraft(next);
    }
  }, [form, isDirty, origin, rememberDraft, settingsQuery.data]);

  const change = <K extends keyof EhSettingsValues>(key: K, value: EhSettingsValues[K], updateForm: () => void) => {
    updateForm();
    const current = draftRef.current;
    if (current.ehOrigin === origin) {
      rememberDraft({ ...current, ehSettings: { ...current.ehSettings, [key]: value } });
    }
  };

  async function save(clearCredentials: boolean, submitted: EhSettingsValues = form.state.values) {
    const requestOrigin = origin;
    const requestGeneration = generation.current;
    const submittedCookie = cookie;
    const baseline = draftRef.current.ehBaseline;
    const body = clearCredentials
      ? { clearCredentials: true }
      : ehSettingsUpdateBody(submitted, baseline, false, cookie || undefined);
    setMessage('');
    if (!clearCredentials && Object.keys(body).length === 0) {
      setMessage('No settings changes to save.');
      return;
    }

    setSaving(true);
    try {
      const updated = await saveSettings.mutateAsync({ origin: requestOrigin, body });
      if (activeOrigin.current !== requestOrigin || generation.current !== requestGeneration) { return; }
      const updatedValues = ehValues(updated);
      const next = adoptEhSaveResult(draftRef.current, activeOrigin.current, requestOrigin, submitted, updatedValues);
      if (next !== draftRef.current) {
        form.reset(next.ehSettings);
        rememberDraft(next);
      }
      if (submittedCookie) { setCookie((current) => current === submittedCookie ? '' : current); }
      setMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error) {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) {
        setMessage(errorMessage(error));
      }
    } finally {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) { setSaving(false); }
    }
  }

  const settings: EhSettingsData = {
    ...ehDefaults,
    ...values,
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
          onChange={(event) => {
            const site = event.target.value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org';
            change('site', site, () => form.setFieldValue('site', site));
          }}
        >
          <option value="e-hentai.org">e-hentai.org</option>
          <option value="exhentai.org">exhentai.org</option>
        </select>
      </Field>
      <Field label="Preferred language">
        <Input value={settings.language} onChange={(event) => change('language', event.target.value, () => form.setFieldValue('language', event.target.value))} placeholder="Any language" />
      </Field>
      <div className="grid gap-3">
        <Check label="Try cover search first, then fall back to title" checked={settings.useThumbnails} onChange={(value) => change('useThumbnails', value, () => form.setFieldValue('useThumbnails', value))} />
        <Check label="Use a bracketed filename number as gallery ID" checked={settings.searchGid} onChange={(value) => change('searchGid', value, () => form.setFieldValue('searchGid', value))} />
        <Check label="Include expunged galleries" checked={settings.includeExpunged} onChange={(value) => change('includeExpunged', value, () => form.setFieldValue('includeExpunged', value))} />
        <Check label="Prefer the original gallery title" checked={settings.preferOriginalTitle} onChange={(value) => change('preferOriginalTitle', value, () => form.setFieldValue('preferOriginalTitle', value))} />
        <Check label="Include uploader and upload time" checked={settings.additionalTags} onChange={(value) => change('additionalTags', value, () => form.setFieldValue('additionalTags', value))} />
      </div>
      <Field label="Wait between books in a batch (seconds)">
        <Input
          type="number"
          min={0}
          max={20}
          step={1}
          value={settings.interval}
          onChange={(event) => {
            const interval = event.target.value === '' ? 0 : Number(event.target.value);
            change('interval', interval, () => form.setFieldValue('interval', interval));
          }}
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
        onChange={(value) => change('sendCookiesToEHentai', value, () => form.setFieldValue('sendCookiesToEHentai', value))}
      />
      <p className="text-xs text-stone-500">
        This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never returned to the desktop.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={saving} onClick={() => void form.handleSubmit()}>Save lookup settings</Button>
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

function ehValues(settings: EhSettingsData): EhSettingsValues {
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

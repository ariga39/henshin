import { useForm, useStore } from '@tanstack/react-form';
import { useIsMutating } from '@tanstack/react-query';
import { ehSettingsSaveMutationKey, useSaveEhSettings, useEhSettings } from '../api/gallery.js';
import { useAtom } from 'jotai';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { EhSettingsValues } from '../domain/library-state.js';
import type { EhSettings as EhSettingsData } from '../api/queries.js';
import {
  ehDefaults,
  ehDirtyValues,
  ehDraftAtom,
  ehSettingFields,
  resetEhDraftForOrigin,
  shouldResetEhSettingField,
} from './eh-settings-state.js';
import type { EhDraft } from './eh-settings-state.js';
import { errorMessage, Field, Check } from './settings-common.js';

export function EhSettings({
  serverOrigin,
  connected,
}: {
  serverOrigin: string;
  connected: boolean;
}) {
  const origin = serverOrigin;
  const settingsQuery = useEhSettings(origin, connected);
  const pendingCookie = useRef<string | null>(null);
  const saveSettings = useSaveEhSettings(origin, pendingCookie);
  const pendingSaves = useIsMutating({ mutationKey: ehSettingsSaveMutationKey(origin) });
  const savePending = saveSettings.isPending || pendingSaves > 0;
  const [draft, setDraft] = useAtom(ehDraftAtom);
  const [cookie, setCookie] = useState('');
  const [message, setMessage] = useState('');
  const activeOrigin = useRef(origin);
  const previousOrigin = useRef(origin);
  const generation = useRef(0);
  const draftRef = useRef(draft);

  const rememberDraft = useCallback(
    (next: EhDraft) => {
      draftRef.current = next;
      setDraft(next);
    },
    [setDraft],
  );

  const form = useForm({
    defaultValues: draft.ehBaseline,
    onSubmit: async () => save(false),
  });
  const values = useStore(form.baseStore, (state) => state.values);

  const dirtyValuesFromForm = useCallback(
    () => ehDirtyValues(form.state.values, (field) => form.getFieldMeta(field)?.isDirty === true),
    [form],
  );

  const restoreServerSettings = useCallback(
    (
      server: EhSettingsValues,
      dirty: Partial<EhSettingsValues>,
      resultOrigin: string,
      preserveEqualDirty = false,
    ) => {
      form.reset(server);
      for (const field of ehSettingFields) {
        const value = dirty[field];
        if (value !== undefined && (preserveEqualDirty || value !== server[field])) {
          form.setFieldValue(field, value);
        }
      }
      rememberDraft({ ehOrigin: resultOrigin, ehBaseline: server, ehDirty: dirtyValuesFromForm() });
    },
    [dirtyValuesFromForm, form, rememberDraft],
  );

  useLayoutEffect(() => {
    if (previousOrigin.current !== origin || (draft.ehOrigin && draft.ehOrigin !== origin)) {
      generation.current += 1;
      const reset = resetEhDraftForOrigin(origin);
      form.reset(reset.ehBaseline);
      rememberDraft(reset);
      setCookie('');
      setMessage('');
    }
    previousOrigin.current = origin;
    activeOrigin.current = origin;
  }, [draft.ehOrigin, form, origin, rememberDraft]);
  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  useLayoutEffect(() => {
    const loadedSettings = settingsQuery.data;
    if (!loadedSettings || activeOrigin.current !== origin) {
      return;
    }
    if (draftRef.current.ehOrigin && draftRef.current.ehOrigin !== origin) {
      return;
    }
    const dirty: Partial<EhSettingsValues> =
      draftRef.current.ehOrigin === origin ? { ...draftRef.current.ehDirty } : {};
    Object.assign(dirty, dirtyValuesFromForm());
    restoreServerSettings(
      ehValues(loadedSettings),
      dirty,
      origin,
      form.state.isSubmitting || savePending,
    );
  }, [dirtyValuesFromForm, form, origin, restoreServerSettings, savePending, settingsQuery.data]);

  const change = (
    field: keyof EhSettingsValues,
    value: EhSettingsValues[keyof EhSettingsValues],
    updateForm: () => void,
  ) => {
    const baseline =
      draftRef.current.ehOrigin === origin
        ? draftRef.current.ehBaseline
        : (form.options.defaultValues ?? ehDefaults);
    updateForm();
    if (shouldResetEhSettingField(field, value, baseline, savePending)) {
      form.resetField(field);
    }
    rememberDraft({
      ehOrigin: origin,
      ehBaseline: baseline,
      ehDirty: dirtyValuesFromForm(),
    });
  };

  async function save(clearCredentials: boolean) {
    const requestOrigin = origin;
    const requestGeneration = generation.current;
    const submittedCookie = cookie;
    const dirty = dirtyValuesFromForm();
    const body: Partial<EhSettingsValues> & { clearCredentials?: true } = clearCredentials
      ? { clearCredentials: true }
      : { ...dirty };
    const hasCookie = !clearCredentials && Boolean(cookie);
    setMessage('');
    if (!clearCredentials && Object.keys(body).length === 0 && !hasCookie) {
      setMessage('No settings changes to save.');
      return;
    }

    pendingCookie.current = hasCookie ? cookie : null;
    try {
      const updated = await saveSettings.mutateAsync({ origin: requestOrigin, body });
      if (activeOrigin.current !== requestOrigin || generation.current !== requestGeneration) {
        return;
      }
      if (!clearCredentials) {
        const server = ehValues(updated);
        restoreServerSettings(server, dirtyValuesFromForm(), requestOrigin);
      }
      if (submittedCookie) {
        setCookie((current) => (current === submittedCookie ? '' : current));
      }
      setMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error) {
      if (activeOrigin.current === requestOrigin && generation.current === requestGeneration) {
        setMessage(errorMessage(error));
      }
    } finally {
      pendingCookie.current = null;
    }
  }

  const settings: EhSettingsData = {
    ...ehDefaults,
    ...values,
    credentialsConfigured: settingsQuery.data?.credentialsConfigured ?? false,
  };
  const preferencesReady =
    connected && settingsQuery.data !== undefined && draft.ehOrigin === origin;
  const saving = savePending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>E-Hentai / ExHentai lookup</CardTitle>
        <CardDescription>
          Choose how Henshin looks up and refreshes gallery metadata.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!connected && (
          <p className="text-sm text-muted-foreground">
            Connect to a server to load lookup settings.
          </p>
        )}
        {connected && settingsQuery.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading lookup settings…
          </p>
        )}
        {connected && settingsQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            Could not load lookup settings: {errorMessage(settingsQuery.error)}
          </p>
        )}
        <Field label="Default site">
          <Select
            disabled={!preferencesReady}
            value={settings.site}
            onValueChange={(value) => {
              const site = value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org';
              change('site', site, () => form.setFieldValue('site', site));
            }}
          >
            <SelectTrigger aria-label="Default site">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="e-hentai.org">e-hentai.org</SelectItem>
              <SelectItem value="exhentai.org">exhentai.org</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Preferred language">
          <Input
            disabled={!preferencesReady}
            value={settings.language}
            onChange={(event) =>
              change('language', event.target.value, () =>
                form.setFieldValue('language', event.target.value),
              )
            }
            placeholder="Any language"
          />
        </Field>
        <div className="grid gap-3">
          <Check
            label="Try cover search first, then fall back to title"
            checked={settings.useThumbnails}
            disabled={!preferencesReady}
            onChange={(value) =>
              change('useThumbnails', value, () => form.setFieldValue('useThumbnails', value))
            }
          />
          <Check
            label="Use a bracketed filename number as gallery ID"
            checked={settings.searchGid}
            disabled={!preferencesReady}
            onChange={(value) =>
              change('searchGid', value, () => form.setFieldValue('searchGid', value))
            }
          />
          <Check
            label="Include expunged galleries"
            checked={settings.includeExpunged}
            disabled={!preferencesReady}
            onChange={(value) =>
              change('includeExpunged', value, () => form.setFieldValue('includeExpunged', value))
            }
          />
          <Check
            label="Prefer the original gallery title"
            checked={settings.preferOriginalTitle}
            disabled={!preferencesReady}
            onChange={(value) =>
              change('preferOriginalTitle', value, () =>
                form.setFieldValue('preferOriginalTitle', value),
              )
            }
          />
          <Check
            label="Include uploader and upload time"
            checked={settings.additionalTags}
            disabled={!preferencesReady}
            onChange={(value) =>
              change('additionalTags', value, () => form.setFieldValue('additionalTags', value))
            }
          />
        </div>
        <Field label="Wait between books in a batch (seconds)">
          <Input
            type="number"
            disabled={!preferencesReady}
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
        <p className="text-sm text-muted-foreground">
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
          disabled={!preferencesReady}
          onChange={(value) =>
            change('sendCookiesToEHentai', value, () =>
              form.setFieldValue('sendCookiesToEHentai', value),
            )
          }
        />
        <p className="text-xs text-muted-foreground">
          This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never
          returned to the desktop.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={saving || !preferencesReady} onClick={() => void form.handleSubmit()}>
            Save lookup settings
          </Button>
          <Button
            variant="outline"
            disabled={saving || !preferencesReady || !settings.credentialsConfigured}
            onClick={() => void save(true)}
          >
            Clear credentials
          </Button>
          {message && (
            <span className="text-sm text-muted-foreground" role="status">
              {message}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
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

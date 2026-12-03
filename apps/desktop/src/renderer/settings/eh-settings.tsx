import { useSaveEhSettings, useEhSettings } from '../api/gallery.js';
import { useAtom } from 'jotai';
import { useRef, useState } from 'react';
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
  ehDraftAtom,
  ehEditsAfterFailure,
  ehEdits,
  ehPendingAtom,
  ehValues,
  remainingEhEdits,
} from './eh-settings-state.js';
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
  const [draft, setDraft] = useAtom(ehDraftAtom);
  const [pending, setPending] = useAtom(ehPendingAtom);
  const pendingCookie = useRef<string | null>(null);
  const saveSettings = useSaveEhSettings(origin, pendingCookie);
  const saving = saveSettings.isPending;
  const [cookie, setCookie] = useState('');
  const [message, setMessage] = useState('');

  const server = settingsQuery.data ? preferences(settingsQuery.data) : undefined;
  const baseline = ehValues(server, pending, {});
  const settings = ehValues(server, pending, draft);
  const preferencesReady = connected && settingsQuery.data !== undefined;

  const change = (field: keyof EhSettingsValues, value: EhSettingsValues[keyof EhSettingsValues]) =>
    setDraft(ehEdits({ ...settings, [field]: value }, baseline));

  async function save(clearCredentials: boolean) {
    const submitted = clearCredentials ? {} : { ...draft };
    const submittedCookie = cookie;
    const hasCookie = !clearCredentials && Boolean(cookie);
    const body: Partial<EhSettingsValues> & { clearCredentials?: true } = clearCredentials
      ? { clearCredentials: true }
      : submitted;
    setMessage('');
    if (!clearCredentials && Object.keys(submitted).length === 0 && !hasCookie) {
      setMessage('No settings changes to save.');
      return;
    }

    pendingCookie.current = hasCookie ? cookie : null;
    if (!clearCredentials) {
      setPending(submitted);
    }
    try {
      await saveSettings.mutateAsync({ origin, body });
      if (!clearCredentials) {
        setDraft((current) => remainingEhEdits(current, submitted));
      }
      if (submittedCookie) {
        setCookie((current) => (current === submittedCookie ? '' : current));
      }
      setMessage(clearCredentials ? 'Credentials cleared.' : 'Settings saved.');
    } catch (error) {
      if (!clearCredentials) {
        const latest = settingsQuery.getLatest();
        const serverValues = ehValues(latest ? preferences(latest) : server, null, {});
        setDraft((current) => ehEditsAfterFailure(submitted, current, serverValues));
      }
      setMessage(errorMessage(error));
    } finally {
      if (!clearCredentials) {
        setPending(null);
      }
      pendingCookie.current = null;
    }
  }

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
            onValueChange={(value) =>
              change('site', value === 'exhentai.org' ? 'exhentai.org' : 'e-hentai.org')
            }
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
            onChange={(event) => change('language', event.target.value)}
            placeholder="Any language"
          />
        </Field>
        <div className="grid gap-3">
          <Check
            label="Try cover search first, then fall back to title"
            checked={settings.useThumbnails}
            disabled={!preferencesReady}
            onChange={(value) => change('useThumbnails', value)}
          />
          <Check
            label="Use a bracketed filename number as gallery ID"
            checked={settings.searchGid}
            disabled={!preferencesReady}
            onChange={(value) => change('searchGid', value)}
          />
          <Check
            label="Include expunged galleries"
            checked={settings.includeExpunged}
            disabled={!preferencesReady}
            onChange={(value) => change('includeExpunged', value)}
          />
          <Check
            label="Prefer the original gallery title"
            checked={settings.preferOriginalTitle}
            disabled={!preferencesReady}
            onChange={(value) => change('preferOriginalTitle', value)}
          />
          <Check
            label="Include uploader and upload time"
            checked={settings.additionalTags}
            disabled={!preferencesReady}
            onChange={(value) => change('additionalTags', value)}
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
            onChange={(event) =>
              change('interval', event.target.value === '' ? 0 : Number(event.target.value))
            }
          />
        </Field>
        <p className="text-sm text-muted-foreground">
          Credentials: {settingsQuery.data?.credentialsConfigured ? 'Configured' : 'Not configured'}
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
          onChange={(value) => change('sendCookiesToEHentai', value)}
        />
        <p className="text-xs text-muted-foreground">
          This opt-in applies only to searches on e-hentai.org. Cookies are write-only and are never
          returned to the desktop.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={saving || !preferencesReady} onClick={() => void save(false)}>
            Save lookup settings
          </Button>
          <Button
            variant="outline"
            disabled={saving || !preferencesReady || !settingsQuery.data?.credentialsConfigured}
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

function preferences(settings: EhSettingsData): EhSettingsValues {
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

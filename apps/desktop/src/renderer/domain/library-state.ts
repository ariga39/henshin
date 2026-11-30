export type LibraryFilters = {
  q: string;
  includeTags: Array<string>;
  excludeTags: Array<string>;
  rootId: string;
  status: string;
  sort: string;
  order?: 'asc' | 'desc';
  limit: number;
  offset: number;
  ehBindSource?: 'auto';
  unbound?: boolean;
  hasIndexError?: boolean;
};

export const libraryPageSize = 100;

export type GalleryBindingFilter = 'all' | 'auto' | 'unbound';

export type GalleryBindingFilters = {
  ehBindSource: '' | 'auto';
  unbound: boolean;
};

export function galleryBindingFilters(selection: GalleryBindingFilter): GalleryBindingFilters {
  return {
    ehBindSource: selection === 'auto' ? 'auto' : '',
    unbound: selection === 'unbound',
  };
}

export function currentLibraryFilters(values: {
  query: string; includeTags: Array<string>; excludeTags: Array<string>; rootId: string;
  status: string; sort: string; order: '' | 'asc' | 'desc'; offset: number; ehBindSource: '' | 'auto';
  unbound: boolean; hasIndexError: boolean;
}): LibraryFilters {
  const galleryFilters = values.ehBindSource === 'auto'
    ? galleryBindingFilters('auto')
    : galleryBindingFilters(values.unbound ? 'unbound' : 'all');
  const filters: LibraryFilters = {
    q: values.query, includeTags: values.includeTags, excludeTags: values.excludeTags,
    rootId: values.rootId, status: values.status, sort: values.sort,
    limit: libraryPageSize, offset: values.offset,
  };
  if (values.order) { filters.order = values.order; }
  if (galleryFilters.ehBindSource) { filters.ehBindSource = galleryFilters.ehBindSource; }
  if (galleryFilters.unbound) { filters.unbound = true; }
  if (values.hasIndexError) { filters.hasIndexError = true; }
  return filters;
}

export type View = 'Library' | 'Roots & Scans' | 'Settings';

export function shouldRefreshSelectedOnTabChange(previousTab: View, nextTab: View, connected: boolean): boolean {
  return connected && previousTab !== 'Library' && nextTab === 'Library';
}

export function libraryQuery(filters: LibraryFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) {
    params.set('q', filters.q.trim());
  }
  for (const tag of filters.includeTags) {
    params.append('includeTags', tag);
  }
  for (const tag of filters.excludeTags) {
    params.append('excludeTags', tag);
  }
  if (filters.rootId) {
    params.set('rootId', filters.rootId);
  }
  params.set('status', filters.status);
  params.set('sort', filters.sort);
  if (filters.order) { params.set('order', filters.order); }
  params.set('limit', String(filters.limit));
  params.set('offset', String(filters.offset));
  if (filters.ehBindSource) {
    params.set('ehBindSource', filters.ehBindSource);
  }
  if (filters.unbound) { params.set('unbound', 'true'); }
  if (filters.hasIndexError) { params.set('hasIndexError', 'true'); }
  return params.toString();
}

export function clampLibraryOffset(offset: number, total: number, pageSize: number): number {
  const lastPageOffset = Math.max(0, Math.ceil(total / pageSize) - 1) * pageSize;
  return Math.min(offset, lastPageOffset);
}

export function scanObservation(previouslyRunning: boolean, previousProgress: string, scans: Array<{ id: string; status: string; indexed: number }>) {
  const running = scans.some((scan) => scan.status === 'running');
  const progress = scans.reduce<Array<string>>((items, scan) => {
    if (scan.status === 'running') { items.push(`${scan.id}:${scan.indexed}`); }
    return items;
  }, []).join(',');
  return { running, progress, tick: running && progress !== previousProgress, settled: previouslyRunning && !running };
}

export type EntryPersonalFields = {
  customTitle: string;
  note: string;
  localTags: Array<string>;
  hiddenTags: Array<string>;
};

export type EntryDraft = EntryPersonalFields & {
  entryId: string;
  baseline: EntryPersonalFields;
  dirty: boolean;
};

export function sameServerOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

export function isComposingEnter(key: string, isComposing: boolean, keyCode: number): boolean {
  return key === 'Enter' && (isComposing || keyCode === 229);
}

export function entryPath(entryId: string): string {
  return `/api/entries/${encodeURIComponent(entryId)}`;
}

export type EhLookupBody = { mode: 'auto' | 'title' | 'cover'; autoBind?: false; query?: string; site?: string; includeExpunged?: boolean };
export type EhBatchLookupBody = { mode: 'auto'; autoBind: true };
export type TagOrigins = { eh: Array<string>; local: Array<string> };

export function ehLookupBody(
  mode: 'auto' | 'title' | 'cover',
  query: string,
  site: string,
  hasBinding: boolean,
  includeExpunged?: boolean,
): EhLookupBody {
  const body: EhLookupBody = { mode };
  if (hasBinding) {
    body.autoBind = false;
  }
  if (mode === 'title' && query.trim()) {
    body.query = query.trim();
  }
  if (mode !== 'auto' && site) {
    body.site = site;
  }
  if (mode === 'title' && includeExpunged !== undefined) {
    body.includeExpunged = includeExpunged;
  }
  return body;
}

export function ehBatchLookupBody(): EhBatchLookupBody {
  return { mode: 'auto', autoBind: true };
}

export type EhSettingsValues = {
  site: 'e-hentai.org' | 'exhentai.org';
  language: string;
  useThumbnails: boolean;
  searchGid: boolean;
  preferOriginalTitle: boolean;
  additionalTags: boolean;
  includeExpunged: boolean;
  interval: number;
  sendCookiesToEHentai: boolean;
};

export function ehSettingsUpdateBody(
  draft: EhSettingsValues,
  baseline: EhSettingsValues,
  clearCredentials = false,
  cookieHeader = '',
): Partial<EhSettingsValues> & { clearCredentials?: true; cookieHeader?: string } {
  if (clearCredentials) {
    return { clearCredentials: true };
  }
  const changes: Partial<EhSettingsValues> & { cookieHeader?: string } = {};
  if (draft.site !== baseline.site) {
    changes.site = draft.site;
  }
  if (draft.language !== baseline.language) {
    changes.language = draft.language;
  }
  if (draft.useThumbnails !== baseline.useThumbnails) {
    changes.useThumbnails = draft.useThumbnails;
  }
  if (draft.searchGid !== baseline.searchGid) {
    changes.searchGid = draft.searchGid;
  }
  if (draft.preferOriginalTitle !== baseline.preferOriginalTitle) {
    changes.preferOriginalTitle = draft.preferOriginalTitle;
  }
  if (draft.additionalTags !== baseline.additionalTags) {
    changes.additionalTags = draft.additionalTags;
  }
  if (draft.includeExpunged !== baseline.includeExpunged) {
    changes.includeExpunged = draft.includeExpunged;
  }
  if (draft.interval !== baseline.interval) {
    changes.interval = draft.interval;
  }
  if (draft.sendCookiesToEHentai !== baseline.sendCookiesToEHentai) {
    changes.sendCookiesToEHentai = draft.sendCookiesToEHentai;
  }
  if (cookieHeader) {
    changes.cookieHeader = cookieHeader;
  }
  return changes;
}

export function rebaseEhSettingsDraft<T extends EhSettingsValues>(
  draft: T,
  baseline: EhSettingsValues,
  current: T,
): EhSettingsValues {
  return {
    site: draft.site === baseline.site ? current.site : draft.site,
    language: draft.language === baseline.language ? current.language : draft.language,
    useThumbnails: draft.useThumbnails === baseline.useThumbnails ? current.useThumbnails : draft.useThumbnails,
    searchGid: draft.searchGid === baseline.searchGid ? current.searchGid : draft.searchGid,
    preferOriginalTitle: draft.preferOriginalTitle === baseline.preferOriginalTitle ? current.preferOriginalTitle : draft.preferOriginalTitle,
    additionalTags: draft.additionalTags === baseline.additionalTags ? current.additionalTags : draft.additionalTags,
    includeExpunged: draft.includeExpunged === baseline.includeExpunged ? current.includeExpunged : draft.includeExpunged,
    interval: draft.interval === baseline.interval ? current.interval : draft.interval,
    sendCookiesToEHentai: draft.sendCookiesToEHentai === baseline.sendCookiesToEHentai ? current.sendCookiesToEHentai : draft.sendCookiesToEHentai,
  };
}

export function ehLookupMessage(autoBound: boolean | undefined, candidateCount: number): string {
  if (candidateCount === 0) {
    return 'No matching galleries found.';
  }
  return autoBound === true
    ? 'Auto-matched the first candidate. Confirm it or choose another gallery.'
    : '';
}

export function shouldRemoveFromAutoFilter(
  filter: '' | 'auto',
  visibleEntryIds: Array<string>,
  entryId: string,
  nextBindSource: 'auto' | 'manual' | null | undefined,
): boolean {
  return filter === 'auto' && nextBindSource !== 'auto' && visibleEntryIds.includes(entryId);
}

export function shouldRemoveVersionFromAutoFilter(
  filter: '' | 'auto',
  visibleEntryIds: Array<string>,
  entryId: string,
  versions: Array<{ versionId?: string; status?: string; ehBindSource?: 'auto' | 'manual' | null }>,
  updatedVersionId: string,
  nextBindSource: 'auto' | 'manual' | null | undefined,
): boolean {
  // The server's one-row-per-book projection uses the first active version,
  // falling back to the oldest version. The list is ordered oldest-first.
  const representativeVersion = versions.find((version) => version.status === 'active') ?? versions[0];
  if (representativeVersion?.versionId !== updatedVersionId) {
    return false;
  }
  return shouldRemoveFromAutoFilter(
    filter,
    visibleEntryIds,
    entryId,
    nextBindSource,
  );
}

export type UnbindPageReconciliation = {
  offset: number;
  removedFromAutoFilter: boolean;
};

export function reconcileUnbindPage(
  filter: '' | 'auto',
  offset: number,
  refreshedTotal: number,
  versions: Array<{ versionId?: string; status?: string; ehBindSource?: 'auto' | 'manual' | null }>,
  unboundVersionId: string,
): UnbindPageReconciliation {
  const representativeVersion = versions.find((version) => version.status === 'active') ?? versions[0];
  return {
    offset: clampLibraryOffset(offset, refreshedTotal, libraryPageSize),
    removedFromAutoFilter: filter === 'auto'
      && representativeVersion?.versionId === unboundVersionId
      && representativeVersion.ehBindSource === 'auto',
  };
}

export function canAttachSingleVersionSource(source: {
  versions?: Array<unknown>;
  customTitle?: string | null;
  note?: string;
  localTags?: Array<string>;
  hiddenTags?: Array<string>;
}): boolean {
  return source.versions?.length === 1
    && (source.customTitle === null || source.customTitle === undefined)
    && !source.note
    && !source.localTags?.length
    && !source.hiddenTags?.length;
}

export type EhBatchResponse = {
  entry?: { ehError?: string | null; ehBindSource?: 'auto' | 'manual' | null };
  candidates: Array<unknown>;
  autoBound?: boolean;
  refreshedBinding?: boolean;
};

export type EhBatchResult<T> = {
  item: T;
  kind: 'matched' | 'refreshed' | 'no-match' | 'failed';
  message?: string;
  response?: EhBatchResponse;
  blocked: boolean;
};

export type EhBatchProgress = {
  running: boolean;
  total: number;
  processed: number;
  currentTitle?: string;
  preparing?: boolean;
  error?: string;
  cancelled?: boolean;
  cancelRequested?: boolean;
  blocked?: boolean;
  results: Array<{ id: string; title: string; kind: EhBatchResult<unknown>['kind']; message?: string }>;
};

export type EhBatchProgressAction =
  | { type: 'start'; total: number }
  | { type: 'cancel-requested' }
  | { type: 'item-started'; title: string; index: number }
  | { type: 'item-result'; result: { id: string; title: string; kind: EhBatchResult<unknown>['kind']; message?: string } }
  | { type: 'finish'; cancelled: boolean; blocked: boolean }
  | { type: 'error'; message: string }
  | { type: 'reset' };

export function reduceEhBatchProgress(
  current: EhBatchProgress | null,
  action: EhBatchProgressAction,
): EhBatchProgress | null {
  switch (action.type) {
    case 'start':
      return { running: true, total: action.total, processed: 0, preparing: true, results: [] };
    case 'cancel-requested':
      return current ? { ...current, cancelRequested: true } : current;
    case 'item-started':
      return current ? { ...current, preparing: false, currentTitle: action.title, processed: action.index } : current;
    case 'item-result':
      return current ? { ...current, processed: current.processed + 1, currentTitle: undefined, results: [...current.results, action.result] } : current;
    case 'finish':
      return current ? { ...current, running: false, currentTitle: undefined, cancelled: action.cancelled, blocked: action.blocked } : current;
    case 'error':
      return current ? { ...current, running: false, preparing: false, currentTitle: undefined, error: action.message } : current;
    case 'reset':
      return null;
  }
}

export function isEhAccessOrRateBlock(message: string): boolean {
  const text = message.toLowerCase();
  return [
    'temporarily banned', 'rate limiting', 'rate limit', 'access denied', 'login wall',
    'non-html response', 'http 401', 'http 403', 'http 429', 'credentials are not configured',
  ].some((marker) => text.includes(marker));
}

export function ehBatchResultMessage(result: EhBatchResult<unknown>): string {
  switch (result.kind) {
    case 'matched':
      return result.message ? `Auto-matched; metadata error: ${result.message}` : 'Auto-matched';
    case 'refreshed':
      return result.message ? `Gallery remains bound; metadata refresh failed: ${result.message}` : 'Refreshed bound gallery';
    case 'no-match':
      return result.message ? `No match; metadata error: ${result.message}` : 'No match';
    case 'failed':
      return `Failed: ${result.message || 'Metadata lookup failed'}`;
  }
}

export async function runEhLookupBatch<T>(
  items: Array<T>,
  intervalSeconds: number | (() => Promise<number>),
  lookup: (item: T) => Promise<EhBatchResponse>,
  wait: (milliseconds: number) => Promise<void>,
  isCancelled: () => boolean,
  onStart: (item: T, index: number) => void,
  onResult: (result: EhBatchResult<T>) => void,
): Promise<{ processed: number; cancelled: boolean; blocked: boolean }> {
  const interval = typeof intervalSeconds === 'function' ? await intervalSeconds() : intervalSeconds;
  let processed = 0;
  let blocked = false;
  for (let index = 0; index < items.length; index += 1) {
    if (isCancelled()) {
      break;
    }
    const item = items[index];
    onStart(item, index);
    let result: EhBatchResult<T>;
    try {
      const response = await lookup(item);
      const message = response.entry?.ehError || undefined;
      const isBlocked = message ? isEhAccessOrRateBlock(message) : false;
      result = {
        item,
        kind: response.autoBound ? 'matched' : response.refreshedBinding ? 'refreshed' : response.candidates.length ? 'matched' : 'no-match',
        response,
        blocked: isBlocked,
      };
      if (message) {
        result.message = message;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isBlocked = isEhAccessOrRateBlock(message);
      result = { item, kind: 'failed', message, blocked: isBlocked };
    }
    onResult(result);
    processed += 1;
    if (result.blocked) {
      blocked = true;
      break;
    }
    if (isCancelled() || index === items.length - 1 || interval <= 0) {
      continue;
    }
    await wait(interval * 1000);
    if (isCancelled()) {
      break;
    }
  }
  return { processed, cancelled: isCancelled() && processed < items.length && !blocked, blocked };
}

const sameTags = (left: Array<string>, right: Array<string>) =>
  left.length === right.length && left.every((tag, index) => tag === right[index]);

export function updateEntryDraft(draft: EntryDraft, changes: Partial<EntryPersonalFields>): EntryDraft {
  const updated = { ...draft, ...changes };
  updated.dirty = updated.customTitle !== updated.baseline.customTitle
    || updated.note !== updated.baseline.note
    || !sameTags(updated.localTags, updated.baseline.localTags)
    || !sameTags(updated.hiddenTags, updated.baseline.hiddenTags);
  return updated;
}

export function entryPatch(draft: EntryDraft): Partial<EntryPersonalFields> {
  const patch: Partial<EntryPersonalFields> = {};
  if (draft.customTitle !== draft.baseline.customTitle) {
    patch.customTitle = draft.customTitle;
  }
  if (draft.note !== draft.baseline.note) {
    patch.note = draft.note;
  }
  if (!sameTags(draft.localTags, draft.baseline.localTags)) {
    patch.localTags = draft.localTags;
  }
  if (!sameTags(draft.hiddenTags, draft.baseline.hiddenTags)) {
    patch.hiddenTags = draft.hiddenTags;
  }
  return patch;
}

export function entryDraft(entry: {
  id: string;
  customTitle?: string;
  note?: string;
  localTags?: Array<string>;
  hiddenTags?: Array<string>;
}): EntryDraft {
  const fields: EntryPersonalFields = {
    customTitle: entry.customTitle ?? '',
    note: entry.note ?? '',
    localTags: [...(entry.localTags ?? [])],
    hiddenTags: [...(entry.hiddenTags ?? [])],
  };
  return {
    ...fields,
    entryId: entry.id,
    baseline: {
      ...fields,
      localTags: [...fields.localTags],
      hiddenTags: [...fields.hiddenTags],
    },
    dirty: false,
  };
}

export function refreshEntryDraft(
  draft: EntryDraft | null,
  refreshed: Parameters<typeof entryDraft>[0],
): EntryDraft | null {
  if (!draft || draft.entryId !== refreshed.id || draft.dirty) {
    return draft;
  }
  return entryDraft(refreshed);
}

export function effectiveTitle(entry: {
  customTitle?: string;
  ehDisplayTitle?: string;
  ehTitleJpn?: string;
  ehTitle?: string;
  title: string;
}): string {
  return entry.customTitle || entry.ehDisplayTitle || entry.ehTitleJpn || entry.ehTitle || entry.title;
}

export function effectiveTagOrigins(input: {
  ehTags: Array<string>;
  localTags: Array<string>;
  hiddenTags: Array<string>;
}): TagOrigins {
  const hiddenTags = new Set(input.hiddenTags.map((tag) => tag.normalize('NFKC').toLowerCase()));
  const isVisible = (tag: string) => !hiddenTags.has(tag.normalize('NFKC').toLowerCase());
  return {
    eh: input.ehTags.filter(isVisible),
    local: input.localTags.filter(isVisible),
  };
}

export type VersionOpenBody = {
  eventId: string;
  openedAt: number;
  versionId: string;
};

export function defaultVersionId(bookId: string, versions?: Array<{ versionId?: string; status: string; indexError?: string | null }>): string {
  const activeVersionId = versions?.find((version) => version.status === 'active' && !version.indexError)?.versionId
    || versions?.find((version) => version.status === 'active')?.versionId;
  return activeVersionId || versions?.[0]?.versionId || bookId;
}

export function isCurrentVersionAction(
  requestedVersionId: string,
  currentVersionId: string,
  requestedGeneration: number,
  currentGeneration: number,
): boolean {
  return requestedVersionId === currentVersionId && requestedGeneration === currentGeneration;
}

export function versionPath(versionId: string): string {
  return `/api/versions/${encodeURIComponent(versionId)}`;
}

export function batchEhLookup(bookId: string, versions?: Array<{ versionId?: string; status: string; indexError?: string | null }>): { versionId: string; path: string } {
  const versionId = defaultVersionId(bookId, versions);
  return { versionId, path: `${versionPath(versionId)}/eh-lookup` };
}

export function attachVersionPath(bookId: string): string {
  return `/api/entries/${encodeURIComponent(bookId)}/versions`;
}

export function attachVersionBody(versionId: string): { versionId: string } {
  return { versionId };
}

export function versionOpenBody(versionId: string, eventId: string, openedAt: number): VersionOpenBody {
  return { eventId, openedAt, versionId };
}

export function mergeVersionDetails<T extends object>(book: T, updated: object, versionId: string): T {
  const source = book as T & { id: string; versions?: Array<Record<string, unknown> & { versionId: string }> };
  const common = source as unknown as Record<string, unknown>;
  const versions = source.versions?.length ? source.versions : [{ ...source, versionId: source.id }];
  const result = {
    ...source,
    versions: versions.map((version) => version.versionId === versionId
      ? {
          ...version,
          ...updated,
          id: source.id,
          versionId,
          customTitle: common.customTitle,
          note: common.note,
          localTags: common.localTags,
          hiddenTags: common.hiddenTags,
          openCount: common.openCount,
          lastOpenedAt: common.lastOpenedAt,
        }
      : version),
  };
  return result as T;
}

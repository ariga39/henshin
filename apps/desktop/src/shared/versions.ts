export type VersionOpenBody = {
  eventId: string;
  openedAt: number;
  versionId: string;
};

type VersionBook = {
  id: string;
  versions?: Array<{ versionId?: string }>;
  customTitle?: string;
  note?: string;
  localTags?: Array<string>;
  hiddenTags?: Array<string>;
  openCount?: number;
  lastOpenedAt?: number | null;
};

type VersionUpdate = { id?: string; title?: string; ehGid?: string };

export type EhBatchLookup = { versionId: string; path: string };
export type AttachVersionBody = { versionId: string };

export function defaultVersionId(bookId: string, versions?: Array<{ versionId?: string; status: string }>): string {
  const activeVersionId = versions?.find((version) => version.status === 'active')?.versionId;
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

export function batchEhLookup(bookId: string, versions?: Array<{ versionId?: string; status: string }>): EhBatchLookup {
  const versionId = defaultVersionId(bookId, versions);
  return { versionId, path: `${versionPath(versionId)}/eh-lookup` };
}

export function attachVersionPath(bookId: string): string {
  return `/api/entries/${encodeURIComponent(bookId)}/versions`;
}

export function attachVersionBody(versionId: string): AttachVersionBody {
  return { versionId };
}

export function versionOpenBody(versionId: string, eventId: string, openedAt: number): VersionOpenBody {
  return { eventId, openedAt, versionId };
}

export function mergeVersionDetails<T extends VersionBook>(book: T, updated: VersionUpdate, versionId: string): T {
  const versions = book.versions?.length ? book.versions : [{ ...book, versionId: book.id }];
  const result = {
    ...book,
    versions: versions.map((version) => version.versionId === versionId
      ? {
          ...version,
          ...updated,
          id: book.id,
          versionId,
          customTitle: book.customTitle,
          note: book.note,
          localTags: book.localTags,
          hiddenTags: book.hiddenTags,
          openCount: book.openCount,
          lastOpenedAt: book.lastOpenedAt,
        }
      : version),
  };
  return result;
}

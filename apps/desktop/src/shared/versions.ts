export type VersionOpenBody = {
  eventId: string;
  openedAt: number;
  versionId: string;
};

export type AttachVersionBody = { versionId: string };

export function defaultVersionId(bookId: string, versions?: Array<{ versionId?: string; status: string }>): string {
  const activeVersionId = versions?.find((version) => version.status === 'active')?.versionId;
  return activeVersionId || versions?.[0]?.versionId || bookId;
}

export function versionPath(versionId: string): string {
  return `/api/versions/${encodeURIComponent(versionId)}`;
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

export type BookDetailActionScope = {
  origin: string;
  entryId: string;
  versionId?: string;
  selectionGeneration: number;
  versionGeneration: number;
};

let activeOrigin = '';
let activeEntryId: string | null = null;
let activeVersionId = '';
let selectionGeneration = 0;
let versionGeneration = 0;

export function activateDetailOrigin(origin: string): void {
  if (activeOrigin === origin) { return; }
  activeOrigin = origin;
  activeEntryId = null;
  activeVersionId = '';
  selectionGeneration += 1;
  versionGeneration += 1;
}

export function activateBookSelection(origin: string, entryId: string | null): void {
  activateDetailOrigin(origin);
  if (activeEntryId === entryId) { return; }
  activeEntryId = entryId;
  activeVersionId = '';
  selectionGeneration += 1;
  versionGeneration += 1;
}

export function activateBookVersion(origin: string, entryId: string, versionId: string): void {
  activateDetailOrigin(origin);
  if (activeEntryId !== entryId) {
    activeEntryId = entryId;
    selectionGeneration += 1;
    versionGeneration += 1;
  }
  if (activeVersionId !== versionId) {
    activeVersionId = versionId;
    versionGeneration += 1;
  }
}

export function captureBookDetailAction(
  origin: string,
  entryId: string,
  versionId?: string,
): BookDetailActionScope {
  activateDetailOrigin(origin);
  return { origin, entryId, versionId, selectionGeneration, versionGeneration };
}

export function isCurrentBookDetailAction(scope: BookDetailActionScope): boolean {
  return scope.origin === activeOrigin
    && scope.entryId === activeEntryId
    && scope.selectionGeneration === selectionGeneration
    && (scope.versionId === undefined || (
      scope.versionId === activeVersionId && scope.versionGeneration === versionGeneration
    ));
}


import { useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useEffect } from 'react';
import { Button } from '../components/ui/button.js';
import { Card } from '../components/ui/card.js';
import {
  entryDraftAtom,
  selectedEntryIdAtom,
  selectedVersionIdAtom,
} from './book-detail-state.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { canAttachSingleVersionSource, entryDraft, effectiveTitle, refreshEntryDraft } from './libraryState.js';
import { defaultVersionId } from '../shared/versions.js';
import { entryDetailQueryOptions } from './queryOptions.js';
import type { LibraryEntry } from './queryOptions.js';
import { BookDetailGallery } from './book-detail-gallery.js';
import { BookDetailPersonal } from './book-detail-personal.js';
import { BookDetailAttachment } from './book-detail-attachment.js';
import { BookDetailFiles } from './book-detail-files.js';

export { bookDetailLookupQueryAtom, entryDraftAtom, lookupSessionAtom, selectedEntryIdAtom, selectedVersionIdAtom } from './book-detail-state.js';

export function BookDetail({ serverOrigin }: { serverOrigin: string }) {
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  if (!selectedEntryId) { return null; }
  return <SelectedBookDetail key={selectedEntryId} serverOrigin={serverOrigin} entryId={selectedEntryId} />;
}

function SelectedBookDetail({ serverOrigin, entryId }: { serverOrigin: string; entryId: string }) {
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  const store = useStore();
  const setDraft = useSetAtom(entryDraftAtom);
  const versionId = useAtomValue(selectedVersionIdAtom);
  const query = useQuery({ ...entryDetailQueryOptions(serverOrigin, entryId), enabled: Boolean(serverOrigin) });
  const book = query.data;
  const versions = book ? normalizedVersions(book) : [];
  const selectedVersionId = book
    ? versions.some((item) => item.versionId === versionId) ? versionId : defaultVersionId(book.id, versions)
    : '';
  const selectedVersion = versions.find((item) => item.versionId === selectedVersionId);

  useEffect(() => {
    if (!book || book.id !== entryId) { return; }
    setDraft((current) => current?.entryId === book.id ? refreshEntryDraft(current, book) : entryDraft(book));
  }, [book, entryId, setDraft]);
  useEffect(() => {
    if (!book || !selectedVersion) { return; }
    if (versionId !== selectedVersion.versionId) {
      activateBookVersion(store, serverOrigin, book.id, selectedVersion.versionId);
    }
  }, [book, selectedVersion, serverOrigin, store, versionId]);

  if (query.isPending && !book) {
    return <Card className="my-3 p-5" role="status">Loading book details…</Card>;
  }
  if (!book || !selectedVersion) {
    return <Card className="my-3 p-5 text-destructive" role="alert">
      Could not load book details: {errorMessage(query.error ?? 'No detail data returned.')}
    </Card>;
  }
  const close = () => {
    if (!confirmDraftDiscard()) { return; }
    activateBookSelection(store, serverOrigin, null);
    setDraft(null);
  };
  const cover = selectedVersion.coverKey ? `henshin-cover://${encodeURIComponent(selectedVersion.coverKey)}` : undefined;

  return (
    <Card className="my-3 grid gap-5 rounded-xl border bg-card p-5 text-card-foreground shadow-sm md:grid-cols-[180px_minmax(0,1fr)]"
      aria-label={`Details for ${effectiveTitle(book)}`}>
      <div>
        {cover && <img className="w-full max-w-44 rounded-lg object-cover" src={cover} alt="" />}
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-xl font-semibold">{effectiveTitle(book)}</h2>
          <Button type="button" variant="outline" onClick={close}>Close</Button>
        </div>
        {query.isError && <p className="notice error" role="alert">
          Could not refresh book details: {errorMessage(query.error)}
        </p>}
        <BookDetailFiles origin={serverOrigin} book={book} version={selectedVersion} versions={versions} />
        <BookDetailGallery key={selectedVersion.versionId} origin={serverOrigin} book={book} version={selectedVersion} versions={versions} />
        <BookDetailPersonal origin={serverOrigin} book={book} version={selectedVersion} />
        {versions.length === 1 && <BookDetailAttachment origin={serverOrigin} book={book} version={selectedVersion}
          allowed={canAttachSingleVersionSource(book)} />}
      </div>
    </Card>
  );
}

function normalizedVersions(book: LibraryEntry): Array<LibraryEntry & { versionId: string; ehTags: Array<string> }> {
  return (book.versions?.length ? book.versions : [book]).map((version) => ({
    ...version,
    versionId: version.versionId || version.id,
    ehTags: version.ehTags ?? [],
  }));
}

function errorMessage(cause: unknown): string { return cause instanceof Error ? cause.message : String(cause); }

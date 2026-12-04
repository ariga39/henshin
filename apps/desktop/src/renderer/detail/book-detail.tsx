import { Provider as JotaiProvider, useAtomValue, useStore } from 'jotai';
import { useCallback, useEffect, useRef } from 'react';
import { Dialog } from 'radix-ui';
import { Button } from '../../components/ui/button.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { ShellFeedback } from '../shell/shell-feedback.js';
import { shellStore } from '../shell/server-origin-state.js';
import { selectedVersionIdAtom } from './book-detail-state.js';
import { activateBookVersion } from './book-detail-actions.js';
import { canAttachSingleVersionSource, effectiveTitle } from '../domain/library-state.js';
import { defaultVersionId } from '../../shared/versions.js';
import { useEntryDetail } from '../api/books.js';
import type { LibraryEntry } from '../api/queries.js';
import { BookDetailGallery } from './book-detail-gallery.js';
import { BookDetailPersonal } from './book-detail-personal.js';
import { BookDetailAttachment } from './book-detail-attachment.js';
import { coverUrl } from '../../shared/coverUrl.js';
import { BookDetailFiles } from './book-detail-files.js';
import type { ReaderProfile } from '../../shared/ipc.js';
import type { LibrarySearch } from '../library/library-search.js';

export function BookDetail({
  serverOrigin,
  connected,
  narrow,
  readers,
  selectedEntryId,
  onClose,
  onBookAttached,
  onFilterTag,
  getSearch,
  setOffset,
  resolveCoverUrl = coverUrl,
}: {
  serverOrigin: string;
  connected: boolean;
  narrow: boolean;
  readers: Array<ReaderProfile>;
  selectedEntryId: string | null;
  onClose: () => void;
  onBookAttached: (sourceId: string, targetId: string) => void;
  onFilterTag: (tag: string) => void;
  getSearch: () => LibrarySearch;
  setOffset: (offset: number) => void;
  resolveCoverUrl?: (key: string) => string;
}) {
  const panelHasBeenOpened = useRef(false);
  const previousEntryId = useRef(selectedEntryId);
  const claimInitialCloseFocus = useCallback(() => {
    if (panelHasBeenOpened.current) {
      return false;
    }
    panelHasBeenOpened.current = true;
    return true;
  }, []);
  const resetOpenFocus = useCallback(() => {
    panelHasBeenOpened.current = false;
  }, []);
  useEffect(() => {
    if (previousEntryId.current && !selectedEntryId) {
      document
        .getElementById(`library-detail-trigger-${previousEntryId.current}`)
        ?.focus({ preventScroll: true });
      resetOpenFocus();
    }
    previousEntryId.current = selectedEntryId;
  }, [resetOpenFocus, selectedEntryId]);

  return (
    <Dialog.Root
      open={Boolean(selectedEntryId)}
      modal={narrow}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30 lg:hidden" />
      {selectedEntryId && (
        <SelectedBookDetail
          key={`${serverOrigin}\u0000${selectedEntryId}`}
          serverOrigin={serverOrigin}
          connected={connected}
          entryId={selectedEntryId}
          onClose={onClose}
          onBookAttached={onBookAttached}
          narrow={narrow}
          readers={readers}
          onFilterTag={onFilterTag}
          getSearch={getSearch}
          setOffset={setOffset}
          resolveCoverUrl={resolveCoverUrl}
          claimInitialCloseFocus={claimInitialCloseFocus}
          resetOpenFocus={resetOpenFocus}
        />
      )}
    </Dialog.Root>
  );
}

function SelectedBookDetail({
  serverOrigin,
  connected,
  entryId,
  onClose,
  onBookAttached,
  narrow,
  readers,
  onFilterTag,
  getSearch,
  setOffset,
  resolveCoverUrl,
  claimInitialCloseFocus,
  resetOpenFocus,
}: {
  serverOrigin: string;
  connected: boolean;
  entryId: string;
  onClose: () => void;
  onBookAttached: (sourceId: string, targetId: string) => void;
  narrow: boolean;
  readers: Array<ReaderProfile>;
  onFilterTag: (tag: string) => void;
  getSearch: () => LibrarySearch;
  setOffset: (offset: number) => void;
  resolveCoverUrl: (key: string) => string;
  claimInitialCloseFocus: () => boolean;
  resetOpenFocus: () => void;
}) {
  const store = useStore();
  const closeButton = useRef<HTMLButtonElement>(null);
  const versionId = useAtomValue(selectedVersionIdAtom);
  const query = useEntryDetail(serverOrigin, entryId);
  const book = query.data;
  const versions = book ? normalizedVersions(book) : [];
  const selectedVersionId = book
    ? versions.some((item) => item.versionId === versionId)
      ? versionId
      : defaultVersionId(book.id, versions)
    : '';
  const selectedVersion = versions.find((item) => item.versionId === selectedVersionId);

  useEffect(() => {
    if (!book || !selectedVersion) {
      return;
    }
    if (versionId !== selectedVersion.versionId) {
      activateBookVersion(store, serverOrigin, book.id, selectedVersion.versionId);
    }
  }, [book, selectedVersion, serverOrigin, store, versionId]);

  const cover = selectedVersion?.coverKey ? resolveCoverUrl(selectedVersion.coverKey) : undefined;

  return (
    <Dialog.Content
      className="fixed inset-2 z-50 overflow-y-auto rounded-xl border bg-card p-5 text-card-foreground shadow-xl outline-none lg:static lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        if (claimInitialCloseFocus()) {
          closeButton.current?.focus({ preventScroll: true });
        }
      }}
      onEscapeKeyDown={(event) => {
        event.preventDefault();
        if (!event.isComposing) {
          onClose();
        }
      }}
      onInteractOutside={(event) => {
        if (!narrow) {
          event.preventDefault();
        }
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // Focus restoration runs when the route effect observes the book parameter being removed.
      }}
    >
      <JotaiProvider store={shellStore}>
        <ShellFeedback panel />
      </JotaiProvider>
      <ShellFeedback panel />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Dialog.Title className="m-0 text-xl font-semibold">
          {book ? effectiveTitle(book) : 'Book details'}
        </Dialog.Title>
        <Dialog.Description className="sr-only">
          Book details and available actions.
        </Dialog.Description>
        <Button ref={closeButton} type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
      {query.isPending && !book ? (
        <p role="status">Loading book details…</p>
      ) : !book || !selectedVersion ? (
        <p role="alert">
          Could not load book details: {errorMessage(query.error ?? 'No detail data returned.')}
        </p>
      ) : (
        <div className="mt-5 grid gap-5 md:grid-cols-[140px_minmax(0,1fr)] lg:grid-cols-1 xl:grid-cols-[140px_minmax(0,1fr)]">
          <div>
            {cover && (
              <img className="w-full max-w-44 rounded-lg object-cover" src={cover} alt="" />
            )}
          </div>
          <div>
            {query.isError && (
              <InlineNotice role="alert">
                Could not refresh book details: {errorMessage(query.error)}
              </InlineNotice>
            )}
            <BookDetailFiles
              origin={serverOrigin}
              connected={connected}
              book={book}
              version={selectedVersion}
              versions={versions}
              readers={readers}
            />
            <BookDetailGallery
              key={selectedVersion.versionId}
              origin={serverOrigin}
              connected={connected}
              book={book}
              version={selectedVersion}
              versions={versions}
              getSearch={getSearch}
              setOffset={setOffset}
            />
            <BookDetailPersonal
              origin={serverOrigin}
              book={book}
              version={selectedVersion}
              onFilterTag={onFilterTag}
            />
            {versions.length === 1 && (
              <BookDetailAttachment
                origin={serverOrigin}
                connected={connected}
                book={book}
                version={selectedVersion}
                onAttached={onBookAttached}
                allowed={canAttachSingleVersionSource(book)}
              />
            )}
          </div>
        </div>
      )}
    </Dialog.Content>
  );
}

function normalizedVersions(
  book: LibraryEntry,
): Array<LibraryEntry & { versionId: string; ehTags: Array<string> }> {
  return (book.versions?.length ? book.versions : [book]).map((version) => ({
    ...version,
    versionId: version.versionId || version.id,
    ehTags: version.ehTags ?? [],
  }));
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

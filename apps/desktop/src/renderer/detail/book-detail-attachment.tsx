import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { useEhJob } from '../api/eh-jobs.js';
import { detailBusyAtom, detailBusyScope, setDetailBusy } from './book-detail-state.js';
import {
  activateBookSelection,
  activateBookVersion,
  captureBookDetailAction,
  confirmBookDetailDraftDiscard,
  isCurrentBookDetailAction,
} from './book-detail-actions.js';
import { effectiveTitle } from '../domain/library-state.js';
import { useAttachTargets, useAttachEntry } from '../api/books.js';
import type { LibraryEntry } from '../api/queries.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';

type Version = LibraryEntry & { versionId: string };
type Candidate = Pick<LibraryEntry, 'id' | 'status' | 'relativePath'> & { title: string };
const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export function BookDetailAttachment({
  origin,
  connected,
  book,
  version,
  allowed,
  onAttached,
}: {
  origin: string;
  connected: boolean;
  book: LibraryEntry;
  version: Version;
  allowed: boolean;
  onAttached?: (sourceId: string, targetId: string) => void;
}) {
  const store = useStore();
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const jobQuery = useEhJob(origin, connected);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const active = useAttachTargets(origin, submitted, 'active', allowed);
  const missing = useAttachTargets(origin, submitted, 'missing', allowed);
  const candidates: Array<Candidate> = [...(active.data ?? []), ...(missing.data ?? [])].flatMap(
    (entry, index, all) =>
      entry.id !== book.id && all.findIndex((candidate) => candidate.id === entry.id) === index
        ? [
            {
              id: entry.id,
              title: entry.effectiveTitle || effectiveTitle(entry),
              status: entry.status,
              relativePath: entry.relativePath,
            },
          ]
        : [],
  );
  const searching = active.isFetching || missing.isFetching;
  const busyStates = useAtomValue(detailBusyAtom);
  const busyState = busyStates[detailBusyScope(origin, book.id)];
  const saving = Boolean(busyState?.save);
  const attaching = Boolean(busyState?.attach);
  const galleryBusy =
    jobQuery.data?.job?.status === 'running' ||
    Boolean(busyStates[detailBusyScope(origin, book.id, version.versionId)]?.gallery);
  const locked = saving || attaching || galleryBusy;
  const mutation = useAttachEntry();
  const attach = async (targetId: string) => {
    const action = captureBookDetailAction(store, origin, book.id, version.versionId);
    const scope = detailBusyScope(origin, book.id);
    setDetailBusy(store, scope, 'attach', true);
    try {
      const updated = await mutation.mutateAsync({
        origin,
        sourceId: book.id,
        versionId: version.versionId,
        targetId,
      });
      if (!isCurrentBookDetailAction(store, action)) {
        return;
      }
      activateBookSelection(store, origin, updated.id);
      activateBookVersion(store, origin, updated.id, version.versionId);
      onAttached?.(book.id, updated.id);
      setError('');
      setNotice('Version attached. Its file and gallery details are now on the existing book.');
    } catch (error) {
      if (isCurrentBookDetailAction(store, action)) {
        setError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      setDetailBusy(store, scope, 'attach', false);
    }
  };
  const search = () => {
    const next = query.trim();
    if (!next) {
      return;
    }
    if (next === submitted) {
      void Promise.all([active.refetch(), missing.refetch()]);
    } else {
      setSubmitted(next);
    }
  };

  return (
    <section
      className="my-4 grid gap-3 border-t border-stone-200 pt-4"
      aria-labelledby="attach-heading"
    >
      <h3 id="attach-heading" className="m-0 text-base font-semibold">
        Attach this file to another book
      </h3>
      {allowed ? (
        <>
          <p className="m-0 text-xs text-muted-foreground">
            Find an active or missing book to add this file as another version. Previous opens are
            retained.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Find a book to attach to"
              placeholder="Search books by title or filename"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSubmitted('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  search();
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={searching || !query.trim()}
              onClick={search}
            >
              {searching ? 'Searching…' : 'Find books'}
            </Button>
          </div>
          {submitted && !searching && !candidates.length && (
            <p className="m-0 text-xs text-muted-foreground" role="status">
              No matching active or missing books found.
            </p>
          )}
          {!!candidates.length && (
            <div className="my-3 grid gap-2" aria-label="Books to attach this file to">
              {candidates.map((candidate) => (
                <div
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3"
                  key={candidate.id}
                >
                  <strong>{candidate.title}</strong>
                  <span className="text-xs text-muted-foreground">
                    {candidate.status} · {candidate.relativePath}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={searching || locked}
                    onClick={() => {
                      if (confirmBookDetailDraftDiscard(store)) {
                        void attach(candidate.id);
                      }
                    }}
                  >
                    Attach this version
                  </Button>
                </div>
              ))}
            </div>
          )}
          {(active.error || missing.error) && (
            <InlineNotice role="alert">
              Could not search books: {errorMessage(active.error ?? missing.error)}
            </InlineNotice>
          )}
        </>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">
          Clear this book’s saved custom title, note, and personal tags before attaching its file to
          another book. Previous opens are retained.
        </p>
      )}
    </section>
  );
}

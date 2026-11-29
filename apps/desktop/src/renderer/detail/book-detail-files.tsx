import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { Label } from '../../components/ui/label.js';
import { ehBatchProgressAtom } from '../library/library-batch-state.js';
import { desktopConfigQueryOptions, entryDetailQueryOptions, entriesQueryPrefix } from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';
import { activateBookVersion, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { bookDetailGalleryMutationKeyAtom, lookupSessionAtom } from './book-detail-state.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';

type Version = LibraryEntry & { versionId: string };
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function BookDetailFiles({
  origin,
  book,
  version,
  versions,
}: {
  origin: string;
  book: LibraryEntry;
  version: Version;
  versions: Array<Version>;
}) {
  const client = useQueryClient();
  const store = useStore();
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const [readerId, setReaderId] = useState('');
  const lookup = useAtomValue(lookupSessionAtom);
  const galleryMutationKey = useAtomValue(bookDetailGalleryMutationKeyAtom);
  const galleryMutations = useIsMutating({ mutationKey: galleryMutationKey });
  const galleryBusy = Boolean(batchProgress?.running) || galleryMutations > 0;
  const setError = useSetAtom(errorAtom);
  const setNotice = useSetAtom(noticeAtom);
  const config = useQuery(desktopConfigQueryOptions());
  const opening = useMutation({
    mutationFn: ({ scope, file, reader }: {
      scope: ReturnType<typeof captureBookDetailAction>;
      file: Version;
      reader: string;
    }) => {
      if (!isCurrentBookDetailAction(store, scope)) {
        throw new Error('The selected book changed before it could be opened.');
      }
      return window.henshin.openEntry({
        id: scope.entryId,
        rootId: file.rootId,
        relativePath: file.relativePath,
        versionId: file.versionId,
        readerId: reader,
      });
    },
    onSuccess: async (result, variables) => {
      if (result.warning) {
        if (isCurrentBookDetailAction(store, variables.scope)) { setNotice(result.warning); }
        return;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(variables.scope.origin) }),
        client.invalidateQueries({
          queryKey: entryDetailQueryOptions(variables.scope.origin, variables.scope.entryId).queryKey,
        }),
      ]);
      if (isCurrentBookDetailAction(store, variables.scope)) {
        setNotice('Reader launched. Open count updated.');
      }
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(store, variables.scope)) {
        setError(errorMessage(cause));
      }
    },
  });

  const selectVersion = (id: string) => {
    activateBookVersion(store, origin, book.id, id);
  };
  const title = version.ehDisplayTitle || version.ehTitle || version.ehTitleJpn || version.title;
  const lastOpened = book.lastOpenedAt
    ? new Date(book.lastOpenedAt * 1000).toLocaleString()
    : 'Never';

  return (
    <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-label="Files and reader">
      {versions.length > 1 && <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="detail-version">File version</Label>
        <select id="detail-version" className="[font:inherit]" aria-label="File version" value={version.versionId}
          disabled={lookup.pending || galleryBusy} onChange={(event) => selectVersion(event.target.value)}>
          {versions.map((item) => <option key={item.versionId} value={item.versionId}>
            {item.title} · {item.status}{item.indexError ? ' · index failed' : ''} · {item.relativePath}
          </option>)}
        </select>
      </div>}
      <div className="break-all text-xs text-muted-foreground">{version.relativePath}</div>
      <div className="text-xs text-muted-foreground">{title}</div>
      {version.indexError && <InlineNotice role="status">
        Indexing failed for {version.relativePath}: {version.indexError}
      </InlineNotice>}
      {!version.indexError && versions.some((item) => item.indexError) && <InlineNotice role="status">
        Indexing failed for {versions.filter((item) => item.indexError).map((item) => item.relativePath).join(', ')}
      </InlineNotice>}
      <p>
        {version.indexError && version.pageCount === 0 ? 'Indexing failed' : `${version.pageCount} pages`}
        {' · '}Opened {book.openCount}× · Last opened {lastOpened}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="[font:inherit]" aria-label="Reader" value={readerId} onChange={(event) => setReaderId(event.target.value)}>
          <option value="">Default reader</option>
          {(config.data?.readers ?? []).map((reader) => <option key={reader.id} value={reader.id}>{reader.name}</option>)}
        </select>
        <Button type="button" disabled={version.status !== 'active' || opening.isPending}
          onClick={() => opening.mutate({
            scope: captureBookDetailAction(store, origin, book.id, version.versionId),
            file: version,
            reader: readerId,
          })}>
          {opening.isPending ? 'Opening…' : 'Open'}
        </Button>
      </div>
    </section>
  );
}

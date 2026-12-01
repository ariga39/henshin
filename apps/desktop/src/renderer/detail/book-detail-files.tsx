import { useAtomValue, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { Label } from '../../components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select.js';
import { useEhJob } from '../api/eh-jobs.js';
import type { LibraryEntry } from '../api/queries.js';
import type { ReaderProfile } from '../../shared/ipc.js';
import {
  activateBookVersion,
  captureBookDetailAction,
  isCurrentBookDetailAction,
} from './book-detail-actions.js';
import { detailBusyAtom, detailBusyScope, lookupSessionAtom } from './book-detail-state.js';
import { useOpenBook } from './use-open-book.js';

type Version = LibraryEntry & { versionId: string };

export function BookDetailFiles({
  origin,
  connected,
  book,
  version,
  versions,
  readers,
}: {
  origin: string;
  connected: boolean;
  book: LibraryEntry;
  version: Version;
  versions: Array<Version>;
  readers: Array<ReaderProfile>;
}) {
  const store = useStore();
  const jobQuery = useEhJob(origin, connected);
  const [readerId, setReaderId] = useState('');
  const lookup = useAtomValue(lookupSessionAtom);
  const detailBusy = useAtomValue(detailBusyAtom);
  const galleryBusy =
    jobQuery.data?.job?.status === 'running' ||
    Boolean(detailBusy[detailBusyScope(origin, book.id, version.versionId)]?.gallery);
  const opening = useOpenBook(origin);

  const selectVersion = (id: string) => {
    activateBookVersion(store, origin, book.id, id);
  };
  const title = version.ehDisplayTitle || version.ehTitle || version.ehTitleJpn || version.title;
  const lastOpened = book.lastOpenedAt
    ? new Date(book.lastOpenedAt * 1000).toLocaleString()
    : 'Never';

  return (
    <section
      className="my-4 grid gap-3 border-t border-stone-200 pt-4"
      aria-label="Files and reader"
    >
      {versions.length > 1 && (
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="detail-version">File version</Label>
          <Select
            value={version.versionId}
            disabled={lookup.pending || galleryBusy}
            onValueChange={selectVersion}
          >
            <SelectTrigger id="detail-version" aria-label="File version" className="min-w-0">
              <SelectValue className="truncate" />
            </SelectTrigger>
            <SelectContent className="max-w-[calc(100vw-3rem)]">
              {versions.map((item) => (
                <SelectItem
                  key={item.versionId}
                  value={item.versionId}
                  className="whitespace-normal break-all"
                >
                  {item.title} · {item.status}
                  {item.indexError ? ' · index failed' : ''} · {item.relativePath}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="break-all text-xs text-muted-foreground">{version.relativePath}</div>
      <div className="text-xs text-muted-foreground">{title}</div>
      {version.indexError && (
        <InlineNotice role="status">
          Indexing failed for {version.relativePath}: {version.indexError}
        </InlineNotice>
      )}
      {!version.indexError && versions.some((item) => item.indexError) && (
        <InlineNotice role="status">
          Indexing failed for{' '}
          {versions
            .filter((item) => item.indexError)
            .map((item) => item.relativePath)
            .join(', ')}
        </InlineNotice>
      )}
      <p>
        {version.indexError && version.pageCount === 0
          ? 'Indexing failed'
          : `${version.pageCount} pages`}
        {' · '}Opened {book.openCount}× · Last opened {lastOpened}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={readerId || 'default'}
          onValueChange={(value) => setReaderId(value === 'default' ? '' : value)}
        >
          <SelectTrigger aria-label="Reader" className="w-auto min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Default reader</SelectItem>
            {readers.map((reader) => (
              <SelectItem key={reader.id} value={reader.id}>
                {reader.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          disabled={version.status !== 'active' || opening.isPending}
          onClick={() => {
            const scope = captureBookDetailAction(store, origin, book.id, version.versionId);
            void opening.open({
              origin,
              bookId: book.id,
              version,
              readerId,
              isCurrent: () => isCurrentBookDetailAction(store, scope),
            });
          }}
        >
          {opening.isPending ? 'Opening…' : 'Open'}
        </Button>
      </div>
    </section>
  );
}

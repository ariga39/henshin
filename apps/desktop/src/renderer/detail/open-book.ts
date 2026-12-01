import type { QueryClient } from '@tanstack/react-query';
import { defaultVersionId } from '../../shared/versions.js';
import { entryDetailQueryOptions, entriesQueryPrefix } from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';

type OpenableVersion = LibraryEntry & { versionId: string };

export async function openBook(
  client: QueryClient,
  {
    origin,
    bookId,
    version,
    readerId = '',
    isCurrent,
  }: {
    origin: string;
    bookId: string;
    version?: OpenableVersion;
    readerId?: string;
    isCurrent?: () => boolean;
  },
): Promise<{ warning?: string }> {
  const file =
    version ??
    resolveActiveVersion(await client.fetchQuery(entryDetailQueryOptions(origin, bookId)));
  if (isCurrent && !isCurrent()) {
    throw new Error('The selected book changed before it could be opened.');
  }
  if (file.status !== 'active') {
    throw new Error('The selected file version is not active.');
  }

  const result = await window.henshin.openEntry({
    id: bookId,
    rootId: file.rootId,
    relativePath: file.relativePath,
    versionId: file.versionId,
    readerId,
  });
  if (result.warning) {
    return { warning: result.warning };
  }

  await Promise.all([
    client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: entryDetailQueryOptions(origin, bookId).queryKey }),
  ]);
  return {};
}

function resolveActiveVersion(book: LibraryEntry): OpenableVersion {
  const versions = (book.versions?.length ? book.versions : [book]).map((item) => ({
    ...item,
    versionId: item.versionId || item.id,
  }));
  const activeVersion = versions.find(
    (item) => item.versionId === defaultVersionId(book.id, versions),
  );
  if (!activeVersion || activeVersion.status !== 'active') {
    throw new Error('No active file version is available to open.');
  }
  return activeVersion;
}

import type { LibrarySearch } from './library-search.js';

const tagIdentity = (tag: string) => {
  const normalized = tag.normalize('NFKC').toLowerCase();
  const colon = normalized.indexOf(':');
  if (colon === -1) {
    return normalized.trim();
  }
  return `${normalized.slice(0, colon).trim()}:${normalized.slice(colon + 1).trim()}`;
};

export function addLibraryTagFilter(
  search: LibrarySearch,
  tag: string,
  mode: 'include' | 'exclude' = 'include',
): Pick<LibrarySearch, 'includeTags' | 'excludeTags' | 'offset'> {
  const includeTags = search.includeTags;
  const excludeTags = search.excludeTags;
  const targetTags = mode === 'include' ? includeTags : excludeTags;
  const oppositeTags = mode === 'include' ? excludeTags : includeTags;
  const identity = tagIdentity(tag);
  const nextTarget = targetTags.some((item) => tagIdentity(item) === identity)
    ? targetTags
    : [...targetTags, tag];
  const nextOpposite = oppositeTags.some((item) => tagIdentity(item) === identity)
    ? oppositeTags.filter((item) => tagIdentity(item) !== identity)
    : oppositeTags;
  return {
    includeTags: mode === 'include' ? nextTarget : nextOpposite,
    excludeTags: mode === 'exclude' ? nextTarget : nextOpposite,
    offset: 0,
  };
}

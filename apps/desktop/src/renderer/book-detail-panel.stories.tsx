import type { Meta, StoryObj } from '@storybook/react';
import { BookDetailPanelView } from './book-detail-panel.js';
import type { BookDetailPanelProps, DetailVersionView } from './book-detail-panel.js';

const cover = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="240" height="340" viewBox="0 0 240 340"%3E%3Crect width="240" height="340" fill="%23ddd5c8"/%3E%3Cpath d="M32 270 110 54l98 216" fill="none" stroke="%23675d50" stroke-width="12"/%3E%3Ctext x="120" y="315" text-anchor="middle" fill="%2323211f" font-size="18"%3ESAMPLE BOOK%3C/text%3E%3C/svg%3E';

const healthyVersion: DetailVersionView = {
  versionId: 'version-active', title: 'The Sample Book', relativePath: 'Manga/The Sample Book.zip',
  status: 'active', pageCount: 128, coverUrl: cover,
  ehTags: ['artist:sample', 'language:english'], coverSha1: 'demo-sha1',
};

const base: BookDetailPanelProps = {
  book: {
    id: 'book-1', title: 'The Sample Book', effectiveTitle: 'The Sample Book',
    relativePath: healthyVersion.relativePath, status: 'active', versions: [healthyVersion],
    openCount: 4, lastOpenedAt: 1_785_000_000, note: '', localTags: [], hiddenTags: [],
  },
  versionId: healthyVersion.versionId,
  versions: [healthyVersion],
  draft: { customTitle: '', note: '', localTags: [], hiddenTags: [], dirty: false },
  tagInput: '', personalDetailsDisabled: false, saving: false, opening: false,
  readerId: 'reader-1', readers: [{ id: 'reader-1', name: 'Sample reader' }],
  candidates: [], lookupBusy: false, lookupMessage: '', defaultSite: 'e-hentai.org', lookupQuery: '', lookupSite: '', bindUrl: '',
  attachQuery: '', attachBusy: false, attachSearched: false, attachCandidates: [], attachAllowed: false,
  onVersionChange: () => undefined, onReaderChange: () => undefined, onOpen: () => undefined,
  onClose: () => undefined, onDraftChange: () => undefined, onTagInputChange: () => undefined,
  onAddTag: () => undefined, onSaveDraft: () => undefined, onDiscardDraft: () => undefined,
  onLookupQueryChange: () => undefined, onLookupSiteChange: () => undefined, onLookup: () => undefined,
  onConfirmMatch: () => undefined, onRefreshMetadata: () => undefined, onChooseGallery: () => undefined,
  onBindUrlChange: () => undefined, onBindUrl: () => undefined, onAttachQueryChange: () => undefined,
  onFindAttachCandidates: () => undefined, onAttach: () => undefined,
};

const meta = {
  title: 'Library/Book detail',
  component: BookDetailPanelView,
  parameters: { layout: 'fullscreen' },
  args: base,
} satisfies Meta<typeof BookDetailPanelView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SingleVersion: Story = {};

const damagedVersion: DetailVersionView = {
  ...healthyVersion,
  versionId: 'version-damaged',
  title: 'The Sample Book (old scan)',
  relativePath: 'Manga/The Sample Book (old scan).zip',
  status: 'missing',
  pageCount: 0,
  coverUrl: undefined,
  indexError: 'The archive central directory is damaged.',
};

export const DamagedAndHealthySibling: Story = {
  args: {
    book: { ...base.book, versions: [damagedVersion, healthyVersion] },
    versions: [damagedVersion, healthyVersion],
    versionId: damagedVersion.versionId,
  },
};

export const MissingVersionCanOpenSibling: Story = {
  args: {
    book: { ...base.book, versions: [{ ...healthyVersion, versionId: 'version-missing', status: 'missing' }, healthyVersion] },
    versions: [{ ...healthyVersion, versionId: 'version-missing', status: 'missing' }, healthyVersion],
    versionId: healthyVersion.versionId,
  },
};

export const AttachMissingBook: Story = {
  args: {
    attachAllowed: true,
    attachQuery: 'sample',
    attachSearched: true,
    attachCandidates: [{ id: 'book-2', title: 'The Sample Book', status: 'missing', relativePath: 'Manga/The Sample Book.zip' }],
  },
};

export const AutoMatchedWithAlternatives: Story = {
  args: {
    versions: [{ ...healthyVersion, ehGid: '123456', ehToken: 'sample-token', ehDomain: 'e-hentai.org', ehBindSource: 'auto', ehDisplayTitle: 'Sample Gallery' }],
    versionId: healthyVersion.versionId,
    candidates: [
      { gid: '123456', token: 'sample-token', domain: 'e-hentai.org', url: 'https://e-hentai.org/g/123456/sample-token/', title: 'Sample Gallery' },
      { gid: '789012', token: 'alternate-token', domain: 'e-hentai.org', url: 'https://e-hentai.org/g/789012/alternate-token/', title: 'Another possible match' },
    ],
    lookupMessage: 'Auto-matched the first candidate. Confirm it or choose another gallery.',
  },
};

export const DirtyDraft: Story = {
  args: {
    draft: { customTitle: 'My reading title', note: 'Resume after the next volume.', localTags: ['reading:later'], hiddenTags: ['artist:sample'], dirty: true },
    tagInput: 'personal:new-tag',
  },
};

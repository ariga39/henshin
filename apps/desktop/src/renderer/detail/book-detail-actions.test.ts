import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  bookDetailDirtyAtom,
  bookDetailPersonalDraftAtom,
  detailBusyScope,
  setDetailBusy,
} from './book-detail-state.js';
import type { BookDetailPersonalDraft } from './book-detail-state.js';
import {
  activateBookSelection,
  activateBookVersion,
  activateDetailOrigin,
  captureBookDetailAction,
  captureBookDetailOriginAction,
  confirmBookDetailDraftDiscard,
  continueBookDetailAction,
  isCurrentBookDetailAction,
  isCurrentBookDetailEntry,
} from './book-detail-actions.js';
import { recordLookupFeedback } from './book-detail-state.js';

void test('late book and version replies are rejected after selection, version, or server changes', () => {
  const store = createStore();
  activateDetailOrigin(store, 'http://server-a');
  activateBookSelection(store, 'http://server-a', 'book-a');
  activateBookVersion(store, 'http://server-a', 'book-a', 'version-1');
  const oldVersion = captureBookDetailAction(store, 'http://server-a', 'book-a', 'version-1');
  const selectionOnly = captureBookDetailAction(store, 'http://server-a', 'book-a');
  const cardAction = captureBookDetailOriginAction('http://server-a');
  assert.equal(isCurrentBookDetailAction(store, cardAction), true);

  activateBookVersion(store, 'http://server-a', 'book-a', 'version-2');
  assert.equal(isCurrentBookDetailAction(store, oldVersion), false);
  assert.equal(isCurrentBookDetailAction(store, selectionOnly), true);

  activateBookSelection(store, 'http://server-a', 'book-b');
  assert.equal(isCurrentBookDetailAction(store, selectionOnly), false);
  activateBookVersion(store, 'http://server-a', 'book-b', 'version-b');
  const otherBook = captureBookDetailAction(store, 'http://server-a', 'book-b', 'version-b');
  assert.equal(isCurrentBookDetailAction(store, otherBook), true);
  assert.equal(isCurrentBookDetailAction(store, cardAction), true);
  activateBookSelection(store, 'http://server-a', 'book-a');
  assert.equal(isCurrentBookDetailAction(store, selectionOnly), false);
  activateBookSelection(store, 'http://server-a', null);
  assert.equal(isCurrentBookDetailAction(store, cardAction), true);
  activateDetailOrigin(store, 'http://server-b');
  assert.equal(isCurrentBookDetailAction(store, otherBook), false);
  assert.equal(isCurrentBookDetailAction(store, cardAction), false);
});

void test('delayed book-detail work skips shared writes after selection changes', async () => {
  const store = createStore();
  activateDetailOrigin(store, 'http://server-a');
  activateBookSelection(store, 'http://server-a', 'book-a');
  activateBookVersion(store, 'http://server-a', 'book-a', 'version-a');
  const action = captureBookDetailAction(store, 'http://server-a', 'book-a', 'version-a');
  let finishRefetch!: () => void;
  const delayedRefetch = new Promise<void>((resolve) => {
    finishRefetch = resolve;
  });
  let sharedWrites = 0;
  const update = continueBookDetailAction(store, action, delayedRefetch, () => {
    sharedWrites += 1;
  });

  activateBookSelection(store, 'http://server-a', 'book-b');
  finishRefetch();

  assert.equal(await update, undefined);
  assert.equal(sharedWrites, 0);
});

void test('book selection owns draft clearing and preserves same-book edits', () => {
  const store = createStore();
  activateBookSelection(store, 'http://server-a', 'book-a');
  const draft: BookDetailPersonalDraft = {
    origin: 'http://server-a',
    entryId: 'book-a',
    overrides: { note: 'Keep this edit.' },
  };
  store.set(bookDetailPersonalDraftAtom, draft);

  activateBookSelection(store, 'http://server-a', 'book-a');
  assert.equal(store.get(bookDetailPersonalDraftAtom), draft);
  assert.equal(store.get(bookDetailDirtyAtom), true);

  activateBookSelection(store, 'http://server-a', 'book-b');
  assert.equal(store.get(bookDetailPersonalDraftAtom), null);
  assert.equal(store.get(bookDetailDirtyAtom), false);
});

void test('a remounted same-book route accepts its save reconciliation without accepting another book', () => {
  const store = createStore();
  activateBookSelection(store, 'http://server-a', 'book-a');
  const action = captureBookDetailAction(store, 'http://server-a', 'book-a');

  activateBookSelection(store, 'http://server-a', null);
  activateBookSelection(store, 'http://server-a', 'book-a');

  assert.equal(isCurrentBookDetailAction(store, action), false);
  assert.equal(isCurrentBookDetailEntry(store, 'http://server-a', 'book-a'), true);
  assert.equal(isCurrentBookDetailEntry(store, 'http://server-b', 'book-a'), false);
  activateBookSelection(store, 'http://server-a', 'book-b');
  assert.equal(isCurrentBookDetailEntry(store, 'http://server-a', 'book-a'), false);
});

void test('a pending personal save prompts before discarding its draft', () => {
  const store = createStore();
  activateBookSelection(store, 'http://server-a', 'book-a');
  setDetailBusy(store, detailBusyScope('http://server-a', 'book-a'), 'save', true);

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let promptCount = 0;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      confirm: () => {
        promptCount += 1;
        return false;
      },
    },
  });
  try {
    assert.equal(confirmBookDetailDraftDiscard(store), false);
    assert.equal(promptCount, 1);
  } finally {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});

void test('gallery feedback scopes a fresh refresh and preserves same-scope preview candidates', () => {
  const scope = { origin: 'http://server-a', entryId: 'book-a', versionId: 'version-1' };
  const message = 'Metadata refreshed.';
  const refreshed = recordLookupFeedback(
    { scope: null, pending: false, candidates: [], message: '' },
    scope,
    message,
  );
  assert.deepEqual(refreshed, { scope, pending: false, candidates: [], message });

  const preview = [
    {
      gid: '123',
      token: 'token',
      domain: 'e-hentai.org',
      url: 'https://e-hentai.org/g/123/token/',
      title: 'Preview',
    },
  ];
  const withPreview = recordLookupFeedback(
    { scope, pending: false, candidates: preview, message: '' },
    scope,
    message,
  );
  assert.deepEqual(withPreview.candidates, preview);
  const otherScope = recordLookupFeedback(
    { scope, pending: false, candidates: preview, message: '' },
    { ...scope, versionId: 'version-2' },
    message,
  );
  assert.deepEqual(otherScope.candidates, []);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { rootEditPatch } from './root-state.js';

void test('root edits omit an unchanged server path so offline roots remain editable', () => {
  assert.deepEqual(rootEditPatch({
    id: 'root',
    label: 'Updated label',
    serverPath: '/nas/comics',
    originalServerPath: '/nas/comics',
    exclusions: '.incoming, extras',
  }), {
    label: 'Updated label',
    exclusions: ['.incoming', 'extras'],
  });
});

void test('root edits submit the server path when it differs from the edit-time value', () => {
  assert.deepEqual(rootEditPatch({
    id: 'root',
    label: 'Library',
    serverPath: '/volume/comics',
    originalServerPath: '/nas/comics',
    exclusions: '',
  }), {
    label: 'Library',
    exclusions: [],
    serverPath: '/volume/comics',
  });
});

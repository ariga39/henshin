import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displayedSuggestions,
  keepSuggestionVisible,
  nextSuggestionIndex,
} from './library-tag-filter-state.js';

void test('keyboard navigation scrolls suggestions into and back through the overflow region', () => {
  const rowHeight = 20;
  const viewportHeight = 100;
  const list = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: viewportHeight }),
  };
  let active = -1;
  const assertVisible = () => {
    const option = {
      getBoundingClientRect: () => ({
        top: active * rowHeight - list.scrollTop,
        bottom: (active + 1) * rowHeight - list.scrollTop,
      }),
    };
    keepSuggestionVisible(list, option);
    const bounds = option.getBoundingClientRect();
    assert.ok(bounds.top >= 0 && bounds.bottom <= viewportHeight, `option ${active} is visible`);
  };

  for (let index = 0; index < 15; index += 1) {
    active = nextSuggestionIndex(active, 'ArrowDown', 15);
    assert.equal(active, index);
    assertVisible();
  }
  assert.ok(list.scrollTop > 0, 'Arrow Down moved the viewport into the overflow region');

  for (let index = 13; index >= 0; index -= 1) {
    active = nextSuggestionIndex(active, 'ArrowUp', 15);
    assert.equal(active, index);
    assertVisible();
  }
  assert.equal(list.scrollTop, 0, 'Arrow Up returned the viewport to the start');
});

void test('Enter can select only a suggestion currently displayed in the open list', () => {
  const suggestions = ['artist:alice', 'artist:alicia'];
  assert.deepEqual(displayedSuggestions(true, true, false, false, suggestions), suggestions);
  for (const state of [
    { open: false, ready: true, fetching: false, failed: false },
    { open: true, ready: false, fetching: false, failed: false },
    { open: true, ready: true, fetching: true, failed: false },
    { open: true, ready: true, fetching: false, failed: true },
  ]) {
    const visible = displayedSuggestions(
      state.open,
      state.ready,
      state.fetching,
      state.failed,
      suggestions,
    );
    assert.equal(visible[1], undefined);
  }
});

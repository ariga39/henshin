type Bounds = { top: number; bottom: number };

export function nextSuggestionIndex(active: number, key: 'ArrowDown' | 'ArrowUp', count: number): number {
  if (count === 0) { return -1; }
  if (key === 'ArrowDown') { return Math.min(active + 1, count - 1); }
  return active < 0 ? count - 1 : Math.max(active - 1, 0);
}

export function keepSuggestionVisible(
  list: { scrollTop: number; getBoundingClientRect: () => Bounds },
  option: { getBoundingClientRect: () => Bounds },
): void {
  const listBounds = list.getBoundingClientRect();
  const optionBounds = option.getBoundingClientRect();
  if (optionBounds.top < listBounds.top) {
    list.scrollTop -= listBounds.top - optionBounds.top;
  } else if (optionBounds.bottom > listBounds.bottom) {
    list.scrollTop += optionBounds.bottom - listBounds.bottom;
  }
}

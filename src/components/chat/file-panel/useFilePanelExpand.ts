import { useState, type KeyboardEvent } from 'react';

// Desktop only: the column covers the window. The same element changes class, so
// a running preview is not reloaded. Esc shrinks before it closes.
export function useFilePanelExpand(available: boolean, onKeyDown: (e: KeyboardEvent) => void) {
  const [on, setOn] = useState(false);
  const expanded = available && on;
  return {
    expanded,
    toggle: () => setOn(!expanded),
    onKeyDown: (e: KeyboardEvent) => {
      if (!expanded || e.key !== 'Escape' || e.defaultPrevented) return onKeyDown(e);
      e.preventDefault();
      setOn(false);
    },
  };
}

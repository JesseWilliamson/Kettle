import type { MouseEvent } from "react";

// Cancel middle-button autoscroll/paste on press. Commit only on a completed
// click, so a release outside the tab won't close it or its neighbour.
export function middleClose(close: () => void) {
  return {
    onMouseDownCapture(e: MouseEvent) {
      if (e.button === 1) e.preventDefault();
    },
    onAuxClick(e: MouseEvent) {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
  };
}

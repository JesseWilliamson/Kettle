import { useSyncExternalStore } from "react";

/** Below this the sidebar is a drawer: the `desk` breakpoint in globals.css. */
const query = "not all and (min-width: 900px)";

function subscribe(change: () => void) {
  const media = matchMedia(query);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

export const useIsMobile = () =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  );

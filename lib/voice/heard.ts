// An iPhone with its ringer off mutes what a page plays, unless the page says that
// people came to hear it, as with a song. A conversation doesn't need that: with its
// microphone open the phone takes it for a call. It isn't allowed there either: no
// microphone opens while the page says so.
type AudioSession = { type: "auto" | "playback" };
let playing = 0;

/** What plays is heard then too, until the function this gives is called. */
export function heardAnyway(): () => void {
  const session = (navigator as { audioSession?: AudioSession }).audioSession;
  if (!session) return () => {};
  if (!playing++) session.type = "playback";
  let mine = true;
  return () => {
    if (mine && !--playing) session.type = "auto";
    mine = false;
  };
}

// When someone is talking, from the loudness of the microphone alone. Pure:
// everything comes in as decibels and times, about twenty a second.

/** Louder than the room by this much is a voice. */
const ABOVE_ROOM = 9;
const QUIETEST = -52;
/** The room is the quietest it has been for this long. */
const ROOM_MS = 6_000;
/** A voice for this long, in the last moment, and not a click or a door. */
const START_MS = 160;
const WINDOW_MS = 320;

type Heard = { db: number; at: number };
const lately = (list: Heard[], since: number) => {
  while (list.length && list[0].at < since) list.shift();
};

export function createHearing() {
  const room: Heard[] = [];
  const recent: Heard[] = [];
  let voiceAt = 0;
  let talking = false;
  const threshold = () => Math.max(QUIETEST, Math.min(...room.map((h) => h.db)) + ABOVE_ROOM);
  /** Learns how quiet it gets here. */
  function learn(db: number, at: number) {
    lately(room, at - ROOM_MS);
    // Silence that is only a muted microphone says nothing about the room.
    room.push({ db: Math.max(db, -75), at });
  }
  return {
    learn,
    /** Takes one measurement; true when someone has just started to talk. */
    hear(db: number, at: number, ms = 50) {
      lately(recent, at - WINDOW_MS);
      learn(db, at);
      const loud = db > threshold();
      if (loud) recent.push({ db, at });
      if (talking) {
        if (loud) voiceAt = at;
        return false;
      }
      if (recent.length * ms < START_MS) return false;
      talking = true;
      voiceAt = at;
      return true;
    },
    talking: () => talking,
    /** It is known already that someone talks. */
    begin(at: number) {
      talking = true;
      voiceAt = at;
    },
    /** How long ago the voice was last heard. */
    quietFor: (at: number) => (talking ? at - voiceAt : 0),
    /** Waits for the next time someone starts. The room stays known. */
    again() {
      talking = false;
      recent.length = 0;
    },
  };
}

/** How much louder than the page's own voice someone has to be. */
const OVER_ECHO = 8;
const SETTLE_MS = 500;
const LAG_MS = 400;
const OVER_MS = 260;

/** Whether someone talks over the page while it reads aloud. Echo cancellation
    takes most of its own voice out of the microphone; what is left is learnt
    here, as loudness, and has to be exceeded for a while. */
export function createOverhearing() {
  let began = 0;
  let extra = 0;
  const heard: Heard[] = [];
  const over: Heard[] = [];
  return {
    /** It starts to read, or goes on after a false alarm (`harder`). */
    begin(at: number, harder = false) {
      began = at;
      extra = harder ? Math.min(12, extra + 4) : extra;
      heard.length = over.length = 0;
    },
    hear(db: number, at: number, ms = 50) {
      heard.push({ db, at });
      lately(heard, at - ROOM_MS);
      lately(over, at - OVER_MS * 1.5);
      const own = heard.filter((h) => h.at < at - LAG_MS).map((h) => h.db).sort((a, b) => a - b);
      if (at - began < SETTLE_MS || own.length < 2) return false;
      const loudest = own[Math.floor((own.length - 1) * 0.95)];
      const quiet = own[0];
      if (db > Math.max(QUIETEST + 6, quiet + ABOVE_ROOM + 3, loudest + OVER_ECHO + extra)) over.push({ db, at });
      return over.length * ms >= OVER_MS;
    },
  };
}

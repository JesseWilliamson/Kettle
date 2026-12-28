// Errors whose message may be shown to the person. Anything else is logged and
// answered with a general message.

// Local development has this module twice: instrumentation.ts, which starts the
// services there, and the routes each load their own. So instanceof goes by a
// mark that both know, and not by which of the two made the error.
const mark = Symbol.for("learnbetter.error");
class Shown extends Error {
  static readonly [mark]: string;
  static [Symbol.hasInstance](e: any) {
    return e?.constructor?.[mark] === this[mark];
  }
}

/** Someone else changed it first. `data` goes to the page beside the message. */
export class Conflict extends Shown {
  static readonly [mark] = "conflict";
  constructor(message: string, readonly data?: { edited: true }) {
    super(message);
  }
}
/** The request can't be done as asked. */
export class Invalid extends Shown {
  static readonly [mark] = "invalid";
}
/** It can't be done for now, through no fault of the request. */
export class Unavailable extends Shown {
  static readonly [mark] = "unavailable";
}
/** A usage limit was reached. `limit` names it where the page needs to know which. */
export class LimitReached extends Shown {
  static readonly [mark] = "limit";
  constructor(message: string, readonly limit?: "budget") {
    super(message);
  }
}

// Errors whose message may be shown to the person. Anything else is logged and
// answered with a general message.

/** Someone else changed it first. */
export class Conflict extends Error {}
/** The request can't be done as asked. */
export class Invalid extends Error {}
/** A usage limit was reached. */
export class LimitReached extends Error {}

// A drawing on this device. What goes to the server and what the chat keeps
// are DrawingTurn and Drawing in lib/schema/chat.ts.

/** One picture of the canvas. `at` is seconds of work since the first mark. */
export type Shot = {
  /** A PNG as a data URL. */
  src: string;
  w: number;
  h: number;
  at: number;
  /** The picture shows work that was erased or rewritten right after it. */
  change?: "erased";
};

/** What a drawing amounts to now: its pictures, the finished one last. */
export type Work = {
  shots: Shot[];
  /** Text typed on the canvas, in reading order. */
  text: string;
  /** The editable drawing, gzipped and base64-encoded. Left out when large. */
  scene?: string;
};

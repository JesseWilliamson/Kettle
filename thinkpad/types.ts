// A drawing made on the thinkpad, in the three shapes it takes: on this
// device, on its way to the server, and in the chat history.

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

/** The `drawing` field of a chat turn. */
export type DrawingTurn = {
  images: { data: string; at: number; change?: "erased" }[];
  text?: string;
  scene?: string;
};

/** A sent drawing in the chat history. */
export type Drawing = {
  id: string;
  images: { w: number; h: number; at: number; change?: "erased" }[];
  text?: string;
  /** Whether it can be opened again on the thinkpad. */
  scene?: boolean;
  /** Sent from this page: the pictures themselves. */
  local?: Work;
};

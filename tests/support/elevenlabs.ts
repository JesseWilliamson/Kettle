// ElevenLabs' two streaming protocols, scripted. To hear: a word in every 200 ms
// of sound that isn't quiet. To speak: silence as long as the text. It writes
// down in `broken` whatever the real one would refuse or charge for in vain. It
// knows nothing about sockets: unit tests wrap it in fakeSocket(), browser tests
// in Playwright's routeWebSocket (app.ts).
import { RATE } from "../../lib/voice/pcm";

/** How long a message is on its way. */
const CROSSES_MS = 100;
export const HOST = "wss://api.elevenlabs.io";
const hearing = new Set(["token", "model_id", "audio_format", "commit_strategy", "no_verbatim", "language_code", "secondary_languages", "end_of_turn_threshold", "end_of_turn_silence_ms", "vad_silence_threshold_secs", "include_timestamps"]);
const speaking = new Set(["model_id", "output_format", "single_use_token"]);
const between = (value: string, least: number, most: number) => value !== undefined && +value >= least && +value <= most;

type Wire = { send: (text: string) => void; close: (code: number) => void };
type Line = { send: (message: object) => void; close: (code: number) => void };
export type Script = {
  /** What is said in each connection, in order. */
  sentences?: string[];
  /** How long it takes to open (ms). */
  opens?: number;
  /** Sound for each letter it reads (ms). */
  pace?: number;
  /** Whether it says when the sound of a sentence is complete. */
  final?: boolean;
};

export function elevenService({ sentences = [], opens = 60, pace = 20, final = true }: Script = {}) {
  const passes = new Map<string, string>();
  const state = {
    broken: [] as string[],
    /** The parameters of each connection that hears. */
    connections: [] as Record<string, string>[],
    /** Seconds of sound each was sent, and segments each ended when told to. */
    seconds: [] as number[],
    commits: [] as number[],
    /** Those open now, of either kind. */
    open: 0,
    passes: 0,
    /** Refuses the next connections that hear, with this error each. */
    refuse: [] as string[],
    /** Cuts the connection after this many words, once. */
    cutAfter: undefined as number | undefined,
    /** Whether the end of a segment comes once, with its times, and not also without. */
    timesOnly: false,
    /** What it was asked to read, connection by connection. */
    read: [] as string[][],
    /** The words each connection that hears was told to listen for. */
    terms: [] as string[][],
    /** What it does with those: "reject" keeps the connection, "end" doesn't. */
    dislikes: undefined as "reject" | "end" | undefined,
    /** The further languages each connection that hears was told to expect. */
    others: [] as string[][],
    /** What it does with an address that has some: closes it, says why first, or only once it has begun. */
    single: undefined as "closes" | "says" | "later" | undefined,
    /** What each pass was really used for, by its id: seconds of sound or characters. */
    amounts: {} as Record<string, number>,
    /** The voice of each connection that speaks. */
    voices: [] as string[],
    /** Refuses the next connections that speak, with this error each. */
    mute: [] as string[],
    /** Cuts the last connection, as when the network changes. */
    cut: () => {},
    pass(use: string = "hear") {
      const id = "id-" + ++state.passes;
      const token = "pass-" + state.passes;
      passes.set(token, use);
      state.amounts[id] = 0;
      return { token, id };
    },
  };
  const wrong = (what: string) => state.broken.push(what);

  function connect(address: string, wire: Wire, crosses = CROSSES_MS) {
    const url = new URL(address);
    const query = Object.fromEntries(url.searchParams);
    if (url.protocol + "//" + url.host !== HOST) wrong("address " + address);
    const speaks = url.pathname === "/v1/text-to-dialogue/stream-input";
    if (!speaks && url.pathname !== "/v1/speech-to-text/realtime") wrong("address " + address);
    for (const name of url.searchParams.keys()) if (!(speaks ? speaking : hearing).has(name)) wrong("parameter " + name);
    const token = speaks ? query.single_use_token : query.token;
    if (passes.get(token) !== (speaks ? "speak" : "hear")) wrong("a pass that is unknown, used or for something else");
    passes.delete(token);
    state.open++;
    let ended = false;
    let endedAt = 0;
    const line: Line = {
      send: (message: object) => void (ended || wire.send(JSON.stringify(message))),
      close(code: number) {
        if (ended) return;
        ended = true;
        endedAt = Date.now();
        state.open--;
        wire.close(code);
      },
    };
    state.cut = () => line.close(1006);
    const id = token?.replace("pass-", "id-");
    const spend = (amount: number) => void (state.amounts[id] += amount);
    const take = speaks ? voice(query, line, spend) : ear(query, url.searchParams.getAll("secondary_languages"), line, spend);
    return {
      message(data: string | ArrayBufferView) {
        // One that was on its way when the service hung up is nobody's mistake.
        if (ended) return void (Date.now() - endedAt < crosses || wrong("a message after the end"));
        if (typeof data !== "string") return wrong("not text");
        take(JSON.parse(data));
      },
      /** The page closed it. */
      closed: () => void (ended || ((ended = true), state.open--)),
    };
  }

  function ear(query: Record<string, string>, others: string[], { send, close }: Line, spend: (amount: number) => void) {
    const turns = query.commit_strategy === "turn_prediction";
    if (query.model_id !== "scribe_v3_live" || query.audio_format !== "pcm_16000") wrong("settings");
    if (turns ? !(between(query.end_of_turn_threshold, 0.7, 0.95) && between(query.vad_silence_threshold_secs, 0.192, 3) && between(query.end_of_turn_silence_ms, 100, 2500) && +query.end_of_turn_silence_ms < +query.vad_silence_threshold_secs * 1000) : query.commit_strategy !== "manual" || query.end_of_turn_threshold) wrong("commit strategy");
    if (query.language_code && !/^[a-z]{2,3}$/.test(query.language_code)) wrong("language " + query.language_code);
    // They are further ones: without a first one, or with it among them, they mean nothing.
    if (others.length && (!query.language_code || new Set([query.language_code, ...others]).size <= others.length || others.some((code) => !/^[a-z]{2,3}$/.test(code)))) wrong("further languages " + others);
    state.others.push(others);
    const index = state.connections.push(query) - 1;
    state.seconds.push(0);
    state.commits.push(0);
    state.terms.push([]);
    const words = (sentences[index] ?? "").split(" ").filter(Boolean);
    let begun = false;
    let ms = 0;
    let loud = 0;
    let quiet = 0;
    /** Words in the segments before this one, and in what was last sent. */
    let done = 0;
    let told = 0;
    /** When each word began, in ms of the sound. */
    const began: number[] = [];
    const heard = () => Math.min(words.length, Math.floor(loud / 200));
    function segment(final: boolean) {
      const spoken = words.slice(done, heard());
      const text = spoken.join(" ");
      told = heard();
      const timed = query.include_timestamps === "true";
      if (!final) send({ message_type: "partial_transcript", text, turn_probability: 0.1 });
      else if (!timed || !state.timesOnly) send({ message_type: "committed_transcript", text });
      if (final && timed) {
        const all = spoken.flatMap((text, i) => [...(i ? [{ text: " ", type: "spacing", start: began[done + i] / 1000 }] : []), { text, type: "word", start: began[done + i] / 1000 }]);
        send({ message_type: "committed_transcript_with_timestamps", text, language_code: "en", words: all });
      }
      if (final) done = told;
    }
    const fail = (type: string) => (send({ message_type: type, error: "in words" }), close(1008));
    setTimeout(() => {
      const refusal = state.refuse.shift();
      if (refusal) return fail(refusal);
      const single = others.length ? state.single : undefined;
      if (single === "closes") return close(1006);
      if (single === "says") return fail("invalid_request");
      begun = true;
      send({ message_type: "session_started", session_id: "s" + index, config: {} });
      if (single) setTimeout(() => fail("input_error"), 20);
    }, opens);
    return (message: any) => {
      if (!begun) return wrong("a message before the session started");
      if (message.message_type === "update_keyterms") {
        const { keyterms } = message;
        if (ms || !keyterms?.length || keyterms.length > 100 || keyterms.join("").length > 1000 || keyterms.some((t: unknown) => typeof t !== "string" || !t.trim() || t.length > 50)) wrong("terms " + JSON.stringify(message));
        state.terms[index] = keyterms;
        // It takes a moment to say so.
        if (state.dislikes === "end") return void setTimeout(() => fail("invalid_request"), 20);
        return send(state.dislikes ? { message_type: "keyterms_update_rejected", reason: "invalid_keyterm" } : { message_type: "keyterms_updated", keyterm_count: keyterms.length });
      }
      const { message_type, audio_base_64, commit, sample_rate, ...more } = message;
      if (message_type !== "input_audio_chunk" || sample_rate !== RATE || typeof commit !== "boolean" || Object.keys(more).length) {
        wrong("message " + JSON.stringify(message).slice(0, 200));
        return fail("invalid_request");
      }
      const bytes = Buffer.from(audio_base_64, "base64");
      const samples = new Int16Array(new Uint8Array(bytes).buffer);
      const length = (samples.length / RATE) * 1000;
      if (length > 1000 || (!length && !commit)) {
        wrong("a piece of " + length + " ms");
        return fail("chunk_size_exceeded");
      }
      // Its own silence tells it that it was sent, at the beginning and at the end.
      if (!length || samples.some(Boolean) || quiet) state.seconds[index] += length / 1000;
      ms += length;
      spend(length / 1000);
      const isLoud = length && Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length) > 330;
      if (isLoud) [loud, quiet] = [loud + length, 0];
      else quiet += length;
      while (began.length < heard()) began.push(ms - 200);
      if (heard() > told) segment(false);
      if (state.cutAfter !== undefined && heard() >= state.cutAfter) {
        state.cutAfter = undefined;
        return close(1006);
      }
      if (commit) {
        if (ms < 2000) wrong("the end before it starts to listen");
        state.commits[index]++;
        segment(true);
      } else if (turns && heard() > done && quiet >= +query.end_of_turn_silence_ms) segment(true);
    };
  }

  function voice(query: Record<string, string>, { send, close }: Line, spend: (amount: number) => void) {
    if (query.model_id !== "eleven_v4_turbo" || query.output_format !== "pcm_24000") wrong("settings of the voice");
    const read: string[] = [];
    state.read.push(read);
    let id: string | undefined;
    const refusal = state.mute.shift();
    if (refusal) setTimeout(() => (send({ message: "in words", error: refusal, code: 1008 }), close(1008)), opens);
    return (message: any) => {
      if (!id) {
        if (message.voices?.length !== 1 || !between(message.voice_settings?.stability, 0, 1)) wrong("the first message");
        id = message.voices?.[0] ?? "none";
        state.voices.push(id!);
        return;
      }
      if (message.keep_alive) return;
      if (!Array.isArray(message.inputs) || !message.flush) return void wrong("message " + JSON.stringify(message));
      for (const { text, voice_id } of message.inputs) {
        if (voice_id !== id || !text.trim() || /[[\]/<>]/.test(text)) wrong("input " + text);
        read.push(text.trim());
        spend(text.length);
        if (refusal) continue;
        // In two pieces, the first with half a sample.
        const size = Math.round(([...text].length * pace * 24_000) / 1000) * 2;
        const cut = Math.floor(size / 4) * 2 + 1;
        const audio = (length: number) => Buffer.alloc(length).toString("base64");
        setTimeout(() => {
          send({ audio: audio(cut) });
          send({ audio: audio(size - cut) });
          if (final) send({ is_final_audio_for_turn: true });
        }, 80);
      }
    };
  }
  return { state, connect };
}
export type ElevenService = ReturnType<typeof elevenService>;

/** A WebSocket class that leads to the service. */
export const fakeSocket = ({ connect }: ElevenService) =>
  class {
    readyState = 0;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: ((e: { code: number }) => void) | null = null;
    onopen: (() => void) | null = null;
    #end;
    constructor(url: string) {
      this.#end = connect(url, {
        send: (data) => setTimeout(() => this.onmessage?.({ data })),
        close: (code) => setTimeout(() => ((this.readyState = 3), this.onclose?.({ code }))),
      });
      setTimeout(() => {
        if (this.readyState) return;
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(data: string) {
      if (this.readyState !== 1) throw Error("The socket isn't open");
      this.#end.message(data);
    }
    close() {
      this.readyState = 3;
      this.#end.closed();
    }
  } as unknown as typeof WebSocket;

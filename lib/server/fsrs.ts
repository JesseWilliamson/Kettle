// The memory model (FSRS) that says how well something is remembered: propositions
// (memory.ts) and the words of a language (words.ts).
import { DefaultScheduler } from "ts-fsrs";

// The version is fixed: another one would read the same answers differently.
let fsrs: ReturnType<typeof load> | undefined;
const load = () => DefaultScheduler({ version: "FSRS-7", enableFuzz: false });
export const scheduler = () => (fsrs ??= load());
export type Scheduler = Awaited<ReturnType<typeof load>>;

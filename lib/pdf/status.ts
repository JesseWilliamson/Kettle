// What reading a PDF is waiting for or doing, for the parts of the app that
// show it: the dialogs, the Library and the agents in the sidebar. It is small
// and loads with the page; the reading itself (import.ts) doesn't.
import { create } from "zustand";
import type { Chapter } from "./text";

export type Ask =
  | { kind: "password"; name: string; wrong: boolean; answer: (password: string | null) => void }
  /** A long file. `todo`: its pages that aren't here yet. Without a `cost` it is
      attached to a message, and costs only what is read of it. */
  | { kind: "pages"; name: string; pages: number; todo: number[]; outline: Chapter[]; cost?: (pages: number) => number; answer: (pages: number[] | null) => void }
  /** Several files that are long together. */
  | { kind: "files"; files: { key: number; name: string; pages: number; cost: number }[]; answer: (keys: number[] | null) => void };
type Status = {
  ask?: Ask;
  /** What is being read, and how far it is. */
  reading?: { name: string; doing: string };
  failed?: { name: string; why: string };
};
export const usePdf = create<Status>()(() => ({}));

/** Asks the person something and waits for the answer; null when they leave it. */
export const ask = <T>(question: (answer: (value: T | null) => void) => Ask, signal: AbortSignal) =>
  new Promise<T | null>((resolve) => {
    const answer = (value: T | null) => {
      signal.removeEventListener("abort", leave);
      usePdf.setState({ ask: undefined });
      resolve(value);
    };
    const leave = () => answer(null);
    signal.addEventListener("abort", leave);
    usePdf.setState({ ask: question(answer) });
  });

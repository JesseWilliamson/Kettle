"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isMicShortcut, type Dictation } from "@/lib/dictation";

const onTouch = () => matchMedia("(pointer: coarse)").matches;

/**
 * Keyboard and focus for a text box with a mic. Recording is a mode of the box:
 * while it's on, <VoiceWords> stands in for the text area and <VoiceControls>
 * for the row of tools; <VoiceNote> has a place of its own beside the box.
 *
 * In `scope`, Ctrl/⌘+Shift+M starts and finishes and Escape cancels; both also
 * work with nothing focused while recording. When a recording ends, focus goes
 * back to the text, or on touch to the mic, so the keyboard doesn't jump up. The
 * returned function does the same after a control that had the focus goes away.
 */
export function useVoiceBox(
  dictation: Dictation,
  scope: RefObject<HTMLElement | null>,
  box: RefObject<HTMLTextAreaElement | null>,
  disabled = false,
): () => void {
  const latest = useRef(dictation);
  useLayoutEffect(() => {
    latest.current = dictation;
  });
  const { supported, active } = dictation;
  useEffect(() => {
    if (!supported || disabled) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { active, toggle, cancel } = latest.current;
      const target = e.target as Node | null;
      if (!scope.current?.contains(target) && !(active && target === document.body)) return;
      if (isMicShortcut(e)) toggle();
      else if (e.key === "Escape" && active) cancel();
      else return;
      // This Escape is spent: it mustn't also stop a reply.
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [supported, disabled, scope]);
  useEffect(() => {
    if (disabled) latest.current.release();
  }, [disabled]);

  // Only picks up focus that went missing with the control that had it.
  const refocus = useCallback(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const words = scope.current?.querySelector<HTMLElement>("[data-voice-words]");
    if (words) words.focus({ preventScroll: true });
    else if (onTouch()) scope.current?.querySelector<HTMLElement>("[data-voice-start]")?.focus();
    else box.current?.focus();
  }, [scope, box]);
  const before = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (active) {
      before.current = box.current?.value ?? "";
      return;
    }
    if (before.current === null) return;
    const changed = box.current?.value !== before.current;
    before.current = null;
    const el = box.current;
    if (changed && el) {
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    }
    refocus();
  }, [active, refocus]);
  return refocus;
}

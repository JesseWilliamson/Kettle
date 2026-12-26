"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronUp, Trash2, Undo2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { saidFor, useVoice, voice } from "@/lib/voice";
import type { ChatKey } from "@/lib/voice/listener";

const line = "flex h-7 items-center px-3.5 text-[13px] leading-none max-sm:px-2.5 pointer-coarse:h-9";
const onTouch = () => matchMedia("(pointer: coarse)").matches;

/** The words that will go with the next message: the latest on one dim line,
    which opens all of them. Rendered only while there is something to say. */
export function SpokenWords({ chat }: { chat: ChatKey }) {
  const text = useVoice((s) => s.said.get(chat)?.text ?? "");
  const interim = useVoice((s) => (s.target === chat ? s.interim : ""));
  const shortened = useVoice((s) => !!s.said.get(chat)?.shortened);
  const cleared = useVoice((s) => !!s.said.get(chat)?.cleared);
  const first = useVoice((s) => s.status === "listening" && !s.heard);
  const unheard = useVoice((s) => s.unheard);
  const [open, setOpen] = useState(false);
  const any = !!(text.trim() || interim);
  // Sent, or cleared elsewhere: nothing is left to edit.
  useEffect(() => {
    if (!any && !cleared) setOpen(false);
  }, [any, cleared]);
  const undo = cleared && (
    <Button
      type="button"
      variant="link"
      className="h-7 flex-none gap-1.5 rounded-md px-2 text-[13px] font-semibold pointer-coarse:h-9 [&_svg]:size-3.5!"
      onClick={() => voice.undo(chat)}
    >
      <Undo2 aria-hidden="true" /> Undo
    </Button>
  );
  if (!any && !open) {
    if (cleared)
      return (
        <div className={cn(line, "gap-1 text-muted-foreground")} role="status">
          What you said was cleared.{undo}
        </div>
      );
    if (!first) return null;
    return (
      <p className={cn(line, "truncate text-faint")}>
        {unheard ? "No words yet. Is the right microphone on?" : "Listening. What you say goes with your next message."}
      </p>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex items-center">
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              line,
              "group/said min-w-0 flex-1 gap-2.5 rounded-md text-left text-muted-foreground hover:text-foreground data-[state=open]:text-foreground",
            )}
            aria-label="What you said since your last message. Read or edit it."
          >
            <Tail text={text} interim={interim} />
            {any && (
              <span className="flex-none text-xs text-faint max-sm:hidden">
                {shortened ? "Only the latest words fit" : "Goes with your next message"}
              </span>
            )}
            <ChevronUp
              className="size-4 text-faint transition-transform duration-150 group-hover/said:text-foreground group-data-[state=open]/said:rotate-180"
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        {!open && undo}
      </div>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        className="w-(--radix-popover-trigger-width) min-w-[min(300px,calc(100vw-16px))] p-0"
        aria-label="What you said since your last message"
        // On touch that would bring up the keyboard before you can read.
        onOpenAutoFocus={(e) => onTouch() && e.preventDefault()}
      >
        <h2 className="px-4 pt-3 text-[13px] font-semibold">Said since your last message</h2>
        <Editor chat={chat} text={text} />
        <p className="mx-4 h-5 truncate text-[13px] leading-5 text-faint" aria-hidden="true">
          {interim}
        </p>
        <div className="flex items-center gap-1 py-1.5 pr-1.5 pl-4">
          <p className="mr-auto min-w-0 text-xs leading-[1.4] text-pretty text-muted-foreground">
            {shortened
              ? "This got long, so only the latest words are kept."
              : "Goes with your next message. Edit or delete anything you don’t want to send."}
          </p>
          {undo}
          {any && (
            <Button
              type="button"
              variant="ghost"
              className="h-8 gap-1.5 px-2.5 text-[13px] pointer-coarse:h-10 [&_svg]:size-3.5!"
              onClick={() => voice.clear(chat)}
            >
              <Trash2 aria-hidden="true" /> Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The end of the words on one line. Older ones slip out on the left. */
function Tail({ text, interim }: { text: string; interim: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    el.toggleAttribute("data-more", el.scrollLeft > 0 || text.length > 240);
  }, [text, interim]);
  return (
    <span
      ref={ref}
      className="min-w-0 flex-1 overflow-hidden leading-7 whitespace-nowrap data-more:[mask-image:linear-gradient(90deg,transparent,#000_36px)]"
    >
      {text.slice(-240)}
      {text && interim && " "}
      {/* Hook for tests: words that may still change. */}
      <span className="voice-interim text-faint">{interim}</span>
    </span>
  );
}

/** Words keep arriving at the end while you edit, without moving the caret. */
function Editor({ chat, text }: { chat: ChatKey; text: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number]>([0, 0]);
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop;
    if (document.activeElement === el) el.setSelectionRange(...caret.current);
    el.scrollTop = pinned.current ? el.scrollHeight : top;
  }, [text]);
  useEffect(() => {
    const el = ref.current!;
    caret.current = [el.value.length, el.value.length];
    el.setSelectionRange(...caret.current);
    el.scrollTop = el.scrollHeight;
  }, []);
  const remember = (el: HTMLTextAreaElement) => (caret.current = [el.selectionStart, el.selectionEnd]);
  return (
    <textarea
      ref={ref}
      aria-label="Your words"
      className="mt-1 block max-h-[min(320px,38dvh)] min-h-[52px] w-full resize-none overflow-y-auto overscroll-contain px-4 py-1 text-[14.5px] leading-normal outline-none field-sizing-content placeholder:text-faint max-sm:text-base"
      value={text}
      placeholder="Nothing yet"
      onChange={(e) => {
        remember(e.target);
        voice.edit(chat, e.target.value);
      }}
      onSelect={(e) => remember(e.currentTarget)}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    />
  );
}

/** Whether a chat has words that go with its next message. */
export const useWaiting = (chat: ChatKey) => useVoice((s) => !!saidFor(s, chat).trim());

"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, AtSign, Square, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DraftDrawing, Thinkpad, ThinkpadButton } from "@/components/thinkpad/thinkpad";
import { useWaiting } from "@/components/voice/spoken-words";
import { VoiceRow } from "@/components/voice/voice-row";
import { chatAvailable } from "@/lib/account";
import { chatPad, finishDraft, padInUse, usePad } from "@/lib/thinkpad/pads";
import type { Session, SessionView } from "@/lib/sessions";
import { PropositionPicker } from "./proposition-picker";

const onTouch = () => matchMedia("(pointer: coarse)").matches;
const sendButton =
  "grid size-9 place-items-center rounded-full bg-primary text-primary-foreground transition-[background-color,opacity,scale] duration-120 hover:not-disabled:bg-[color-mix(in_srgb,var(--primary)_85%,var(--background))] active:not-disabled:scale-94 disabled:bg-input disabled:text-faint max-sm:size-[38px] pointer-coarse:size-11";

/** The message box: the text, what is attached to it, and a row of actions.
    The voice row right below it also serves an open question card. */
export function Composer({
  session,
  view,
  placeholder,
  autoFocus,
}: {
  session: Session;
  view: SessionView;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  const disabled = !chatAvailable || view.status === "loading";
  // Words said aloud and drawings are sent too, also on their own.
  const spoken = useWaiting(session.uid);
  const pad = chatPad(view.chatId);
  const { draft, marked } = usePad(pad);
  const canSend = !!(view.draft.trim() || spoken || draft || marked) && !view.busy && !disabled;
  // Grow with the text up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + 2, Math.max(160, innerHeight * 0.4)) + "px";
  }, [view.draft]);
  useEffect(() => {
    if (autoFocus && !onTouch()) box.current?.focus();
  }, [autoFocus, session]);
  useEffect(() => {
    const focus = () => box.current?.focus();
    window.addEventListener("fillament:focus-composer", focus);
    return () => window.removeEventListener("fillament:focus-composer", focus);
  }, []);
  const send = async () => {
    if (!canSend) return;
    const drawn = padInUse(pad) ? await finishDraft(pad) : undefined;
    if (session.send(undefined, undefined, { drawn })) box.current?.focus();
  };
  return (
    <Popover open={picking} onOpenChange={setPicking}>
      <Thinkpad padKey={pad} goesWith="message" />
      <PopoverAnchor asChild>
        <form
          className={cn(
            "flex w-full cursor-text flex-col rounded-[22px] border border-input bg-raised py-2 pr-2 pl-3.5 shadow-soft transition-[border-color,box-shadow] duration-[140ms] focus-within:border-foreground/32 max-sm:rounded-[20px]",
            disabled && "opacity-65",
          )}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {!!view.attachments.length && (
            <ul className="my-0.5 -ml-1 flex flex-wrap gap-1.5" aria-label="Attached propositions">
              {view.attachments.map((a) => (
                <li
                  key={a.id}
                  className="inline-flex h-[30px] max-w-full items-center rounded-full border border-brand-line bg-brand-soft pr-0.5 pl-2.5 text-[13px] font-[550] before:mr-[7px] before:size-[7px] before:flex-none before:rounded-full before:bg-brand"
                  title={a.statement}
                >
                  <span className="truncate">{a.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-0.5 size-[26px] rounded-full max-sm:size-[26px] [&_svg]:size-3.5!"
                    aria-label={"Remove " + a.name}
                    onClick={() => {
                      session.detach(a.id);
                      box.current?.focus();
                    }}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <DraftDrawing padKey={pad} className="my-1 mr-1 -ml-1" />
          <label className="sr-only" htmlFor={"message-" + session.uid}>
            Message
          </label>
          <textarea
            id={"message-" + session.uid}
            ref={box}
            className="mt-1 block min-h-[30px] w-full resize-none py-1 pr-1.5 text-[15.5px] leading-6 outline-none placeholder:text-faint max-sm:text-base max-sm:leading-6"
            rows={1}
            value={view.draft}
            disabled={disabled}
            placeholder={chatAvailable ? placeholder : "Chat isn’t available right now"}
            onChange={(e) => session.setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !onTouch()) {
                e.preventDefault();
                void send();
              } else if (e.key === "Escape" && view.busy) {
                e.preventDefault();
                session.stop();
              }
            }}
          />
          <div className="mt-1.5 -ml-1.5 flex items-center gap-1">
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex h-[34px] items-center gap-1.5 rounded-full border pr-3 pl-2.5 text-[13px] font-[550] text-muted-foreground transition-[background-color,color] duration-120 hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground max-sm:h-[38px]"
                disabled={disabled || view.attachments.length >= 10}
                aria-label="Attach propositions"
                title="Attach propositions from your graph"
              >
                <AtSign className="size-4" />
                <span>Attach</span>
              </button>
            </PopoverTrigger>
            <ThinkpadButton
              padKey={pad}
              disabled={disabled}
              className="h-[34px] gap-1.5 pr-3 pl-2.5 text-[13px] font-[550] text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground max-sm:h-[38px]"
            />
            <i className="flex-1" />
            {/* Two buttons, by key: one that turned into a submit button during
                the click on Stop would send what is waiting. */}
            {view.busy ? (
              <button
                key="stop"
                type="button"
                className={sendButton}
                aria-label="Stop reply"
                title="Stop (Esc)"
                onClick={() => session.stop()}
              >
                <Square className="size-[13px] fill-current stroke-0" />
              </button>
            ) : (
              <button
                key="send"
                type="submit"
                className={sendButton}
                disabled={!canSend}
                aria-label="Send message"
                title="Send (Enter)"
              >
                <ArrowUp className="size-[19px] [stroke-width:2.4]" />
              </button>
            )}
          </div>
        </form>
      </PopoverAnchor>
      <VoiceRow disabled={disabled} className="mt-2 px-1" />
      <PopoverContent
        className="w-[min(440px,calc(100vw-20px))] p-1.5"
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={10}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          box.current?.focus();
        }}
      >
        <PropositionPicker
          attached={view.attachments}
          onPick={(node) => {
            session.attach(node);
            setPicking(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

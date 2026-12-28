"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Plus, Square, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DrawButton, PlotButton } from "@/components/draw/panel";
import { GoingOut, padRest, padRow } from "@/components/draw/picture";
import { dictationKey, MicButton, Recording, useBox, useDictating } from "@/components/voice/dictate";
import { MuteButton, TalkButton, TalkPill, useTalkStatus } from "@/components/voice/talk";
import { onTheirWay } from "@/lib/attachments";
import { chatAvailable } from "@/lib/account";
import { composing } from "@/lib/composing";
import { chatPad, goesAlong, usePad } from "@/lib/draw/pads";
import { useMind } from "@/lib/mind";
import { plots } from "@/lib/plot/drafts";
import { ownModel } from "@/lib/schema/models";
import type { Word } from "@/lib/schema/timeline";
import type { Session, SessionView } from "@/lib/sessions";
import { taughtIn } from "@/lib/speech/lesson";
import { useApp } from "@/lib/store";
import { getReady, takeSaid } from "@/lib/timeline/along";
import { useVoice, voice } from "@/lib/voice";
import { insert } from "@/lib/voice/words";
import { GoingFiles } from "./attachments";
import { AttachMenu, mentionAt, offers, type MenuKeys } from "./attach-menu";
import { ModelMenu } from "./model-menu";

const onTouch = () => matchMedia("(pointer: coarse)").matches;
const sendButton =
  "grid size-9 flex-none place-items-center rounded-full bg-primary text-primary-foreground transition-[background-color,opacity,scale] duration-120 hover:not-disabled:bg-[color-mix(in_srgb,var(--primary)_85%,var(--background))] active:not-disabled:scale-94 disabled:bg-input disabled:text-faint max-sm:size-[38px] pointer-coarse:size-11";

/** The message box: the text, what is attached to it, and a row of actions.
    Dictation and conversations happen in the same box, which keeps its size. */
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
  // Where the caret is, and the @ whose menu was closed.
  const [caret, setCaret] = useState(0);
  const [refused, setRefused] = useState<number>();
  const keys = useRef<MenuKeys>(null);
  const [active, setActiveRow] = useState<{ list: string; row?: string }>();
  const setActive = useCallback((list: string, row?: string) => setActiveRow({ list, row }), []);
  const nodes = useApp((s) => s.graph?.nodes);
  const at = picking ? undefined : mentionAt(view.draft, caret);
  const mention = at && at.start !== refused && offers(nodes, view.attachments, at.query) ? at : undefined;
  useEffect(() => {
    if (!at) setRefused(undefined);
  }, [!at]);
  const open = picking || !!mention;
  const place = useRef<number>(undefined);
  /** Closes the menu; an @ that opened it, and what followed, goes. */
  const closeMenu = () => {
    if (mention) {
      place.current = mention.start;
      setCaret(mention.start);
      session.setDraft(view.draft.slice(0, mention.start) + view.draft.slice(mention.end));
    }
    setPicking(false);
  };
  const disabled = !chatAvailable || view.status === "loading";
  // Drawings and plots are sent too, also on their own.
  const pad = chatPad(view.chatId);
  const drawn = goesAlong(usePad(pad));
  const plotted = plots.goesAlong(plots.use(pad));
  const more = drawn || plotted;
  const canSend = !!(view.draft.trim() || more || view.files.length) && !onTheirWay(view.files) && !view.busy && !disabled;
  // Only a model of the person's own can be known not to (lib/desktop.ts).
  const mine = ownModel(useMind().model);
  const blind = mine?.sees === false && (more || view.files.some((f) => /\.(png|jpe?g|webp|gif|heic|avif)$/i.test(f.name))) ? mine.name : "";
  const chooser = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const choose = (input: HTMLInputElement | null) => {
    closeMenu();
    input?.click();
  };
  useLayoutEffect(() => {
    if (place.current === undefined) return;
    box.current?.setSelectionRange(place.current, place.current);
    place.current = undefined;
  }, [view.draft]);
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
    window.addEventListener("learnbetter:focus-composer", focus);
    return () => window.removeEventListener("learnbetter:focus-composer", focus);
  }, []);
  const form = useRef<HTMLFormElement>(null);
  const dictation = {
    id: "message-" + session.uid,
    main: true,
    root: () => form.current,
    enabled: () => !disabled,
    chat: () => session.view.chatId ?? undefined,
    taught: () => taughtIn(session.view.messages),
    // Here also after this box is gone: the draft belongs to the chat.
    put: (heard: string, said?: Word[]) => {
      const el = box.current;
      const { draft } = session.view;
      const { text, caret } = insert(draft, el?.selectionStart ?? draft.length, el?.selectionEnd ?? draft.length, heard);
      place.current = caret;
      setCaret(caret);
      session.setDraft(text, said);
      getReady(chatPad(session.view.chatId), session.said());
      if (!onTouch()) el?.focus();
    },
  };
  useBox(dictation);
  const dictating = useDictating(dictation.id);
  const status = useTalkStatus(session);
  const speaking = useVoice((s) => s.talking?.phase === "speaking");
  const send = async () => {
    if (!canSend) return;
    const said = session.said();
    const along = more || said ? await takeSaid(pad, said) : {};
    if (!session.send(undefined, undefined, along)) return;
    box.current?.focus();
  };
  return (
    <Popover
      open={open}
      onOpenChange={(to) => {
        if (!to && mention) setRefused(mention.start);
        setPicking(to);
      }}
    >
      <PopoverAnchor asChild>
        <form
          ref={form}
          className={cn(
            "@container/pads flex w-full cursor-text flex-col rounded-[22px] border border-input bg-raised py-2 pr-2 pl-3.5 shadow-soft transition-[border-color,box-shadow] duration-[140ms] focus-within:border-foreground/32 max-sm:rounded-[20px]",
            disabled && "opacity-65",
          )}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {[chooser, camera].map((input, i) => (
            <input
              key={i}
              ref={input}
              type="file"
              hidden
              {...(i ? { accept: "image/*", capture: "environment", "aria-label": "Take a photo" } : { multiple: true, "aria-label": "Files and images" })}
              onChange={(e) => {
                session.addFiles([...(e.target.files ?? [])]);
                // The same file can be chosen again.
                e.target.value = "";
              }}
            />
          ))}
          <GoingFiles
            files={view.files}
            onRemove={(key) => {
              session.removeFile(key);
              box.current?.focus();
            }}
          />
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
          {blind && (
            <p className="my-1 text-[13px] text-pretty text-muted-foreground" role="status">
              {blind} can’t see pictures or drawings. It is only told that there is one.
            </p>
          )}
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
            placeholder={!chatAvailable ? "Chat isn’t available right now" : (status ?? (dictating === "listening" ? "Listening…" : placeholder))}
            aria-autocomplete="list"
            aria-controls={mention && active?.list}
            aria-activedescendant={mention && active?.row}
            onChange={(e) => {
              setCaret(e.target.selectionStart);
              session.setDraft(e.target.value);
            }}
            onPaste={(e) => {
              const { files, types } = e.clipboardData;
              // Copied from a document, words come with a picture of themselves.
              if (!files.length || (types.includes("text/plain") && types.includes("text/html"))) return;
              e.preventDefault();
              session.addFiles([...files]);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onMouseDown={(e) => {
              if (!status || !speaking) return;
              voice.interrupt();
              // A tap is for talking, so it brings up no keyboard.
              if (onTouch()) e.preventDefault();
            }}
            onBlur={() => mention && setRefused(mention.start)}
            onKeyDown={(e) => {
              if (dictating && dictationKey(e)) return;
              if (mention && keys.current?.onKey(e)) e.preventDefault();
              else if (mention && e.key === "Escape") {
                e.preventDefault();
                setRefused(mention.start);
              } else if (e.key === "Enter" && !e.shiftKey && !composing(e) && !onTouch()) {
                e.preventDefault();
                void send();
              } else if (e.key === "Escape" && status && speaking) {
                e.preventDefault();
                voice.interrupt();
              } else if (e.key === "Escape" && view.busy && !useVoice.getState().reading) {
                e.preventDefault();
                session.stop();
              }
            }}
          />
          <div className={cn("mt-1.5 -ml-1.5 flex items-center gap-1", padRow)}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="grid size-[34px] flex-none place-items-center rounded-full border text-muted-foreground transition-[background-color,color] duration-120 hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground max-sm:size-[38px]"
                disabled={disabled}
                aria-label="Attach"
                title="Attach (type @)"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <DrawButton
              disabled={disabled}
              className="size-[34px] text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground max-sm:size-[38px]"
            />
            <PlotButton
              disabled={disabled}
              className="size-[34px] text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground max-sm:size-[38px]"
            />
            <GoingOut padKey={pad} />
            <div className={padRest}>
              {!dictating && <i className="flex-1" />}
              {!dictating && !status && <ModelMenu disabled={disabled} onClosed={() => !onTouch() && box.current?.focus()} />}
              {!dictating && (status ? <MuteButton /> : <MicButton box={dictation} disabled={disabled} focus={() => box.current} />)}
              {/* Buttons of their own, by key: one that turned into a submit button
                  during the click on Stop would send what is waiting. */}
              {dictating ? (
                <Recording key="recording" id={dictation.id} className="[--words-behind:var(--raised)]" />
              ) : status && !canSend ? (
                <TalkPill key="talking" />
              ) : !status && !view.busy && voice.canTalk && !canSend && !view.draft.trim() && !view.files.length ? (
                <TalkButton key="talk" session={session} disabled={disabled} className={sendButton} focus={() => box.current} />
              ) : !status && view.busy ? (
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
              {status && canSend && !dictating && <TalkPill />}
            </div>
          </div>
        </form>
      </PopoverAnchor>
      <PopoverContent
        className="w-auto p-0"
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={10}
        onOpenAutoFocus={(e) => !picking && e.preventDefault()}
        onInteractOutside={(e) => {
          // A click in the box moves the caret, which decides by itself.
          if (mention && e.target === box.current) e.preventDefault();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          box.current?.focus();
        }}
      >
        <AttachMenu
          // Closing, it must not pass for one its button opened: that takes the focus.
          key={picking ? "button" : "typed"}
          keys={keys}
          typed={picking ? undefined : (mention?.query ?? "")}
          attached={view.attachments}
          onActive={setActive}
          onPick={(node) => {
            session.attach(node);
            closeMenu();
          }}
          onFiles={() => choose(chooser.current)}
          onPhoto={onTouch() ? () => choose(camera.current) : undefined}
          onClose={closeMenu}
        />
      </PopoverContent>
    </Popover>
  );
}

"use client";

import { useMemo } from "react";
import { X } from "lucide-react";
import { emojis } from "./emoji";
import { PickerBox } from "./overlays";

/** An icon for a note, by name. */
export default function EmojiPicker({ at, removable, onPick, onLeave }: { at: () => DOMRect | null; removable: boolean; onPick: (icon?: string) => void; onLeave: () => void }) {
  const choices = useMemo(
    () => [
      ...(removable ? [{ id: "none", label: "No icon", icon: <X />, words: "remove", run: () => onPick(undefined) }] : []),
      ...emojis().map(({ emoji, name, words }) => ({ id: emoji, label: name, icon: emoji, words, run: () => onPick(emoji) })),
    ],
    [removable],
  );
  return <PickerBox at={at} label="Icons" choices={choices} onLeave={onLeave} />;
}

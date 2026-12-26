"use client";

import { FileText, MessageSquare, NotebookPen } from "lucide-react";
import { Confirm } from "@/components/confirm";
import { toast } from "@/components/toaster";
import type { Source } from "@/lib/api";
import { plural } from "@/lib/format";
import type { Item } from "@/lib/library";
import { deleteSource, onlyFrom } from "@/lib/store";

const icons = { chat: MessageSquare, note: NotebookPen, file: FileText };
export function ItemIcon({ kind, className }: { kind: Item["kind"]; className?: string }) {
  const Icon = icons[kind];
  return <Icon className={className} aria-hidden="true" />;
}

/** Deleting an imported file also takes what only it added to the graph. */
export function DeleteFile({
  source,
  onClose,
  onDeleted,
}: {
  source?: Source;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const unique = source ? onlyFrom(source.id).length : 0;
  return (
    <Confirm
      open={!!source}
      onOpenChange={(open) => !open && onClose()}
      title={"Delete “" + (source?.name || "") + "”?"}
      action="Delete note"
      run={async () => {
        await deleteSource(source!.id);
        toast("Note deleted.");
        onDeleted?.();
      }}
    >
      <p>
        {unique
          ? plural(unique, "proposition") +
            " came only from this file and will be deleted, with the chains that use them. "
          : "Everything found here also came from other notes or chats, so your graph keeps it. "}
        {unique ? "Propositions also found elsewhere stay in your graph. " : ""}
        This can’t be undone.
      </p>
    </Confirm>
  );
}

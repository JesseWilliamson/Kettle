"use client";

import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setMind, useMind } from "@/lib/mind";
import { effortName, EFFORTS, modelName, MODELS, type Effort, type ModelId } from "@/lib/schema/models";

const heading = "text-xs font-[550] text-muted-foreground";

/** Which model answers and how hard it thinks, from the next message on. */
export function ModelMenu({ disabled, onClosed }: { disabled?: boolean; onClosed: () => void }) {
  const { model, effort } = useMind();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Model: ${modelName(model)}, thinking: ${effortName(effort)}`}
          title="Model and thinking"
          className="flex h-[34px] min-w-0 items-center gap-1 rounded-full px-2.5 text-[13px] whitespace-nowrap text-muted-foreground transition-[background-color,color] duration-120 hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-50 data-[state=open]:bg-accent data-[state=open]:text-foreground max-sm:h-[38px] max-sm:px-2"
        >
          <span className="truncate">
            {modelName(model)}
            <span className="text-faint max-sm:hidden"> {effortName(effort)}</span>
          </span>
          <ChevronDown className="size-3.5 flex-none" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={10}
        className="w-[270px]"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        <DropdownMenuLabel className={heading}>Model</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={model} onValueChange={(v) => setMind({ model: v as ModelId })}>
          {MODELS.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id}>
              <span>
                <span className="block">{m.name}</span>
                <span className="block text-xs text-muted-foreground">{m.about}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className={heading}>Thinking (more takes longer and costs more)</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={effort} onValueChange={(v) => setMind({ effort: v as Effort })}>
          {EFFORTS.map((e) => (
            <DropdownMenuRadioItem key={e.id} value={e.id}>
              {e.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { offered, setMind, useMind, usual } from "@/lib/mind";
import { effortName, effortsOf, modelName, type Effort, type ModelId } from "@/lib/schema/models";

const heading = "px-3 pt-1.5 pb-1 text-[13px] font-normal text-muted-foreground";

function Choice({ value, children }: { value: string; children: ReactNode }) {
  return (
    <Menu.RadioItem
      value={value}
      className="flex cursor-default items-center justify-between gap-3 rounded-[10px] px-3 py-[7px] text-sm outline-hidden select-none focus:bg-accent max-sm:py-2.5"
    >
      <span>{children}</span>
      <Menu.ItemIndicator>
        <Check className="size-4 text-muted-foreground" aria-hidden="true" />
      </Menu.ItemIndicator>
    </Menu.RadioItem>
  );
}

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
          className="h-[34px] min-w-0 truncate rounded-full px-3 text-sm transition-[background-color] duration-120 hover:not-disabled:bg-accent disabled:opacity-50 data-[state=open]:bg-accent max-sm:h-[38px] max-sm:px-2"
        >
          {modelName(model)}
          <span className="text-muted-foreground max-sm:hidden"> {effortName(effort)}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={6}
        collisionPadding={10}
        className="flex w-[250px] flex-col overflow-hidden rounded-[18px] p-1.5"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        <DropdownMenuLabel className={heading}>Select model</DropdownMenuLabel>
        <DropdownMenuRadioGroup aria-label="Model" className="min-h-0 overflow-y-auto" value={model} onValueChange={(v) => setMind({ model: v as ModelId })}>
          {offered.map((m) => (
            <Choice key={m.id} value={m.id}>
              {m.name}
              {m.id === usual.model && <span className="block text-xs text-muted-foreground">Default</span>}
            </Choice>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator className="mx-3" />
        <DropdownMenuLabel className={heading}>Thinking</DropdownMenuLabel>
        <DropdownMenuRadioGroup aria-label="Thinking" className="flex gap-0.5 px-1 pb-1" value={effort} onValueChange={(v) => setMind({ effort: v as Effort })}>
          {effortsOf(model).map((e) => (
            <Menu.RadioItem
              key={e.id}
              value={e.id}
              className="flex-auto cursor-default rounded-full px-2 py-1 text-center text-[13px] whitespace-nowrap text-muted-foreground outline-hidden select-none focus:bg-accent data-[state=checked]:bg-accent data-[state=checked]:text-foreground max-sm:py-2"
            >
              {e.name}
            </Menu.RadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

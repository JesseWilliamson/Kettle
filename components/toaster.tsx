"use client";

import { X } from "lucide-react";
import { cn } from "cn";
import { Toaster as Sonner, toast as sonner } from "sonner";

export type ToastOptions = {
  tone?: "error";
  action?: { label: string; run: () => void };
  /** How long it stays, in milliseconds. */
  ms?: number;
};

// Sonner moves the focus back to where it was once a toast's button loses it,
// which would close a menu opened right after. Buttons marked
// data-dismissible="false" are left alone.

/** Shows a short message at the bottom of the page. Returns an id for dismiss(). */
export const toast = (message: string, { tone, action, ms }: ToastOptions = {}) =>
  sonner.custom(
    (id) => (
      <div
        role={tone === "error" ? "alert" : "status"}
        className={cn(
          "mx-auto flex min-h-10 w-max max-w-[calc(100vw-24px)] items-center gap-1.5 rounded-[12px] border border-input bg-popover py-1 pr-1 pl-3.5 text-[13.5px] font-medium text-popover-foreground shadow-pop [&_:focus-visible]:outline-current",
          tone === "error" && "border-transparent bg-destructive text-white",
        )}
      >
        <span className="py-1.5">{message}</span>
        {action && (
          <button
            data-dismissible="false"
            className="ml-1.5 h-[30px] flex-none rounded-md bg-current/14 px-2.5 font-[650] hover:bg-current/22"
            onClick={action.run}
          >
            <span>{action.label}</span>
          </button>
        )}
        <button
          data-dismissible="false"
          className="grid size-[30px] flex-none place-items-center rounded-md opacity-70 hover:bg-current/14 hover:opacity-100"
          aria-label="Dismiss notification"
          onClick={() => sonner.dismiss(id)}
        >
          <X className="size-[17px]" />
        </button>
      </div>
    ),
    { duration: ms ?? (action ? 7000 : 4500) },
  );
export const dismiss = (id: string | number) => void sonner.dismiss(id);

export const Toaster = () => (
  <Sonner
    position="bottom-center"
    expand
    visibleToasts={3}
    gap={8}
    offset={{ bottom: "max(20px, env(safe-area-inset-bottom))" }}
    mobileOffset={{ bottom: "max(20px, env(safe-area-inset-bottom))", left: 12, right: 12 }}
    containerAriaLabel="Notifications"
    toastOptions={{ unstyled: true, className: "w-full" }}
  />
);

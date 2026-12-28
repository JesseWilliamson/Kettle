"use client";

import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useSessionLock } from "@/lib/session";

/** Covers the page while its account is signed out. */
export function SessionLock() {
  const { locked, check } = useSessionLock();
  return (
    <AlertDialog open={locked}>
      <AlertDialogContent className="w-[min(420px,calc(100vw-32px))] p-[22px]">
        <AlertDialogTitle className="sr-only">Your session ended</AlertDialogTitle>
        <AlertDialogDescription className="mb-4 leading-normal text-foreground">
          Your session ended. Sign in with the same account in a new tab to continue. This page stays open.
        </AlertDialogDescription>
        <Button asChild className="mr-2 text-sm">
          <a href="/auth/login" target="_blank" rel="noopener noreferrer">
            Sign in to Learnbetter
          </a>
        </Button>
        <Button variant="outline" className="bg-secondary text-sm" onClick={() => void check()}>
          Check session
        </Button>
      </AlertDialogContent>
    </AlertDialog>
  );
}

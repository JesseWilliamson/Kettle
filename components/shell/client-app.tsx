"use client";

import dynamic from "next/dynamic";

/** The app draws in the browser only. What it shows is all the account's own,
    and its stores (lib/store.ts, lib/sessions.ts) are shared by the module:
    on the server that would mean shared between accounts. */
export const ClientApp = dynamic(() => import("./app"), { ssr: false });

"use client";

import dynamic from "next/dynamic";

/** Drawings are painted in the browser only. */
export const ClientLab = dynamic(() => import("./lab"), { ssr: false });

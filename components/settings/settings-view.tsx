"use client";

import type { Section } from "@/lib/route";
import { ViewHeader } from "@/components/shell/view-header";

// Not ported yet: see ui/app/SettingsView.tsx.
export default function SettingsView(_: { section: Section }) {
  return (
    <section aria-label="Settings">
      <ViewHeader title={<h1>Settings</h1>} />
    </section>
  );
}

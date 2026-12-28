// What is drawn on the home page takes its colours from the app's settings
// (lib/appearance.ts). Here they are what front.tsx found for the page.
import { preferences } from "@/lib/account";
import { setAppearance } from "@/lib/appearance";

setAppearance(JSON.parse(document.documentElement.dataset.look ?? '{"theme":"system"}'));
// It saves what it is given, for an account; a visitor has chosen nothing.
try {
  preferences.removeItem("learnbetter:appearance");
} catch {}

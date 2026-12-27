// What was chosen, and what this computer's server has.
import { create } from "zustand";
import { z } from "zod";
import { api, type Status } from "./api";
import { USUAL_PACE } from "./engine/pace";
import { firstAccent } from "./speech/languages";
import { Lang } from "./types";

export const Settings = z.object({
  /** Empty until one was chosen. */
  lang: z.union([Lang, z.literal("")]),
  accents: z.record(Lang, z.string().max(40)),
  /** New words a day. */
  pace: z.number().int().min(1).max(50),
});
export type Settings = z.infer<typeof Settings>;
export const useSettings = create<Settings>()(() => ({ lang: "", accents: {}, pace: USUAL_PACE }));
export const accentNow = (lang: string) => useSettings.getState().accents[lang] ?? firstAccent(lang);

export const useServer = create<Partial<Status>>()(() => ({}));
export const serverHas = useServer.getState;
export const askServer = (lang: string) => api.status(lang).then((s) => useServer.setState(s), () => useServer.setState({ claude: undefined, voice: false }));

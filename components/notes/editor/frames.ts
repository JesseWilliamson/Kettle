// Pages of other sites. A known player opens at the address it has for that.
import { interactiveUrl, preferences } from "@/lib/account";
import { safeHref } from "@/lib/editor/schema";

type Player = { host: RegExp; name: string; video?: boolean; to: (url: URL) => string | null };
const time = (t: string | null) => {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t ?? "");
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
};
const youtube = (id: string | null | undefined, url: URL) => (id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0${time(url.searchParams.get("t") ?? url.searchParams.get("start")) ? "&start=" + time(url.searchParams.get("t") ?? url.searchParams.get("start")) : ""}` : null);
const PLAYERS: Player[] = [
  { host: /^(www\.|m\.|music\.)?youtube(-nocookie)?\.com$/, name: "YouTube", video: true, to: (u) => youtube(u.searchParams.get("v") ?? /^\/(?:embed|shorts|live)\/([\w-]+)/.exec(u.pathname)?.[1], u) },
  { host: /^youtu\.be$/, name: "YouTube", video: true, to: (u) => youtube(u.pathname.slice(1).split("/")[0], u) },
  { host: /^(www\.|player\.)?vimeo\.com$/, name: "Vimeo", video: true, to: (u) => (/(\d{5,})(?:\/(\w+))?/.exec(u.pathname) ? `https://player.vimeo.com/video/${/(\d{5,})/.exec(u.pathname)![1]}?dnt=1${/\d{5,}\/(\w+)/.exec(u.pathname) ? "&h=" + /\d{5,}\/(\w+)/.exec(u.pathname)![1] : ""}` : null) },
  { host: /^(www\.)?loom\.com$/, name: "Loom", video: true, to: (u) => (/\/(?:share|embed)\/(\w+)/.exec(u.pathname) ? `https://www.loom.com/embed/${/\/(?:share|embed)\/(\w+)/.exec(u.pathname)![1]}` : null) },
  { host: /^(www\.)?geogebra\.org$/, name: "GeoGebra", to: (u) => (/^\/(?:m|material\/show\/id)\/(\w+)/.exec(u.pathname) ? `https://www.geogebra.org/material/iframe/id/${/^\/(?:m|material\/show\/id)\/(\w+)/.exec(u.pathname)![1]}` : null) },
  { host: /^(www\.)?desmos\.com$/, name: "Desmos", to: (u) => (/^\/(calculator|geometry|3d)\/\w+/.test(u.pathname) ? `https://www.desmos.com${u.pathname}?embed` : null) },
  { host: /^(www\.)?figma\.com$/, name: "Figma", to: (u) => `https://www.figma.com/embed?embed_host=notes&url=${encodeURIComponent(u.href)}` },
  { host: /^(docs|drive)\.google\.com$/, name: "Google", to: (u) => u.href.replace(/\/(edit|view|pub)\b[^/]*$/, "/preview") },
  { host: /^open\.spotify\.com$/, name: "Spotify", to: (u) => `https://open.spotify.com/embed${u.pathname.replace(/^\/embed/, "")}` },
  { host: /^codepen\.io$/, name: "CodePen", to: (u) => u.href.replace("/pen/", "/embed/") },
];
export type Framed = { src: string; name: string; video: boolean; known: boolean; picture: boolean };
/** How an address is shown in a frame, or null where it can't be. */
export function framed(url: string): Framed | null {
  if (!interactiveUrl || !/^https:/i.test(safeHref(url))) return null;
  const to = new URL(url);
  const picture = /\.(png|jpe?g|gif|webp|avif)$/i.test(to.pathname);
  const player = PLAYERS.find((p) => p.host.test(to.hostname));
  const src = player?.to(to);
  return { src: src || to.href, name: player?.name ?? to.hostname.replace(/^www\./, ""), video: !!(src && player?.video), known: !!src, picture };
}
export const embedPage = ({ src, picture, name }: Framed) => new URL("/embed.html", interactiveUrl).href + "#" + new URLSearchParams({ url: src, title: name, ...(picture ? { as: "picture" } : {}) });

// What was put in on this device, or allowed here, opens by itself. Anything
// else, such as a picture in an imported file, waits until somebody asks.
const KEY = "learnbetter:note-frames";
let allowed: string[] | undefined;
const read = () => {
  try {
    return (allowed ??= JSON.parse(preferences.getItem(KEY) || "[]") as string[]);
  } catch {
    return (allowed = []);
  }
};
export const isAllowed = (url: string) => read().includes(url);
export function allow(url: string) {
  if (isAllowed(url)) return;
  allowed = [...read(), url].slice(-300);
  try {
    preferences.setItem(KEY, JSON.stringify(allowed));
  } catch {}
}

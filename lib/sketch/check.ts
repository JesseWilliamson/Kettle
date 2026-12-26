// The teacher's lines to finished pictures, or all that is wrong with them.
import { Problems } from "@/lib/diagram/model";
import { LEAST_SCALE, type Picture } from "@/lib/schema/sketch";
import { style, type Style } from "@/lib/figures/style";
import { layOut, sizes, type LaidOut } from "./lay";
import { read } from "./read";
import { readyFor } from "./text";

/** `advice` is what would make it better; it can be shown as it is. */
export type Pictures = { wide: Picture; narrow: Picture; advice?: string[] };
/** The width of a reply on a phone 340 px wide. */
const PHONE = 308;
/** Whether more than a little of it is out of sight on a phone, at the least size that can be read. */
export const tooWide = (narrow: Picture) => narrow.w * LEAST_SCALE > PHONE * 1.2;
const MOST_PROBLEMS = 8;

export async function laySketch(source: string, look: Style["sketch"] = style().sketch): Promise<{ wide: LaidOut; narrow: LaidOut; advice?: string[] }> {
  await readyFor(source);
  const { scene, problems } = read(source);
  const stop = () => {
    const more = problems.length - MOST_PROBLEMS;
    if (problems.length) throw new Problems([...problems.slice(0, MOST_PROBLEMS), ...(more > 0 ? [`and ${more} more.`] : [])]);
  };
  stop();
  const size = sizes(look);
  const [wide, narrow] = [layOut(scene, size.wide), layOut(scene, size.narrow)];
  for (const line of new Set([...wide.empty, ...narrow.empty])) problems.push(`line ${line}: none of the curve is in view. Check its formula and the axes.`);
  stop();
  const advice: string[] = [];
  if (tooWide(narrow.picture)) advice.push("It is too wide for a phone. Put things below one another instead of side by side, or show fewer.");
  if (narrow.crowded.length) advice.push(`On a phone there is no room for the labels ${narrow.crowded.slice(0, 6).map((l) => `“${l}”`).join(", ")}. Make the parts they belong to bigger, move them apart, or label fewer things.`);
  return { wide, narrow, ...(advice.length ? { advice } : {}) };
}
export async function drawSketch(source: string): Promise<Pictures> {
  const { wide, narrow, ...rest } = await laySketch(source);
  return { wide: wide.picture, narrow: narrow.picture, ...rest };
}

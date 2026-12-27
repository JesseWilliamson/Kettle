// What a proposition's confidence rests on, in words.
import type { Recall } from "@/lib/schema/knowledge";
import { isShort } from "./evidence";
import type { FormId } from "./forms";

const rests: Partial<Record<FormId, string>> = {
  explain: "explained in your own words",
  draw: "drawn from memory",
  use: "used in a new case",
  solve: "solved in full",
};
/** When that is one of the practice sessions there used to be. */
export const restsOn = ({ basis }: Pick<Recall, "basis">) => (!basis ? undefined : isShort(basis) ? "from short questions only" : rests[basis]);

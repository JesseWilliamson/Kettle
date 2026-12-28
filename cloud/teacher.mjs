// Moved to lib/server/teacher.ts. For the old server only.
import { teacherTools as all } from "../lib/server/teacher";
export * from "../lib/server/teacher";
/** The old app can't show something to say. */
export const teacherTools = all.filter((tool) => tool.name !== "ask_to_say");

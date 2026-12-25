/** A change that was refused, with a message for Claude (tools) or the user (marks). */
export class Invalid extends Error {
  override name = "Invalid";
}

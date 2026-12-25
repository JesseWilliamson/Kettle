/** Something refused, with a message for the model (tools) or the person (routes). */
export class Invalid extends Error {
  override name = "Invalid";
}

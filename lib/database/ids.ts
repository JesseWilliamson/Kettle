const base62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Random letters and digits, each as likely. */
export function letters(count: number) {
  let id = "";
  while (id.length < count) for (const n of crypto.getRandomValues(new Uint8Array(count))) if (n < 248 && id.length < count) id += base62[n % 62];
  return id;
}
export const newRowId = () => "note_" + letters(12);
export const newDatabaseId = () => "db_" + letters(12);
export const newPropertyId = () => "p_" + letters(8);
export const newOptionId = () => "o_" + letters(8);
export const newViewId = () => "v_" + letters(8);

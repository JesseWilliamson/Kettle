import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Calls a tag something else in every note, or takes it out of them when `to` is null. */
export const POST = signedIn(({ account, input: { from, to } }) => services().tags.rename(account, from, to));

import { signedIn } from "@/lib/server/http";
import { accountKey } from "@/lib/server/vault";

export const POST = signedIn(async ({ account }) => ({ account, secret: await accountKey(account) }));

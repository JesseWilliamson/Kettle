import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => ({ chats: await services().chats.list(account) }));

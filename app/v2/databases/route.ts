import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => ({ databases: await services().databases.list(account) }));

import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => (await services().databases.read(account, input.id)) ?? message(404, "No such database."));

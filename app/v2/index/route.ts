import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(({ account }) => services().search.catchUp(account, 12000));

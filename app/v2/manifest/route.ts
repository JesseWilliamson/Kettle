import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(({ account }) => services().store.manifestGrant(account));

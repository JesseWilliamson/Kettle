import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(({ account, input }) => services().store.uploadGrants(account, input.blobs), {
  limit: 131072,
});

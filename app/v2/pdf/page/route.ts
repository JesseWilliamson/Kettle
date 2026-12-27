import { signedIn } from "@/lib/server/http";
import { MAX_PAGE_BODY } from "@/lib/server/page-reader";
import { services } from "@/lib/server/services";

/** A page of a PDF, written down from its picture. */
export const POST = signedIn(({ account, input }) => services().readPage(account, input), { limit: MAX_PAGE_BODY });

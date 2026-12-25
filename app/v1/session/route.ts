import { signedIn } from "@/lib/server/http";

export const GET = signedIn(async ({ account, email }) => ({ account, email, signedIn: true }));

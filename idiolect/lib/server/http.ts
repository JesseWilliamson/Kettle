import { z } from "zod";
import { Invalid, Unavailable } from "./errors";

const refuse = (status: number, message: string) => Response.json({ message }, { status });
/** A route that takes JSON of one shape. What goes wrong is said in words for the person. */
export const answering =
  <T extends z.ZodType>(schema: T, run: (input: z.infer<T>, request: Request) => Promise<Response | object>) =>
  async (request: Request) => {
    const input = schema.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return refuse(400, "That can’t be read.");
    try {
      const answer = await run(input.data, request);
      return answer instanceof Response ? answer : Response.json(answer);
    } catch (e) {
      if (e instanceof Invalid) return refuse(400, e.message);
      if (e instanceof Unavailable) return refuse(503, e.message);
      if (request.signal.aborted) return refuse(499, "Stopped.");
      console.error(new URL(request.url).pathname, (e as Error)?.name);
      return refuse(500, "Something went wrong. Try again.");
    }
  };

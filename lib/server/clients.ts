// The outside services the server talks to, behind the smallest shapes the
// code needs so tests and local dev can stand in for them.
import Anthropic from "@anthropic-ai/sdk";
import { oidcFederationProvider } from "@anthropic-ai/sdk/lib/credentials/oidc-federation";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import { S3VectorsClient } from "@aws-sdk/client-s3vectors";
import { GetWebIdentityTokenCommand, STSClient } from "@aws-sdk/client-sts";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Job } from "@/lib/schema/graph";
import type { Check, Verified } from "./interactive/types";
import type { SoundsAnswer, SoundsRequest } from "./sounds";

export type Storage = Pick<S3Client, "send">;
export type Clients = {
  s3: Storage;
  vectors: Pick<S3VectorsClient, "send">;
  sign: (client: any, command: any, options?: any) => Promise<string>;
  ai: Pick<Anthropic, "beta">;
  /** Only in the app on one's own computer (lib/server/desktop): who answers
      chats, whether a model costs nothing by the request (without one: the work
      in the background), and whether anything connected can search the web. */
  chat?: Pick<Anthropic, "beta">;
  unpaid?: (model?: string) => boolean;
  searches?: () => boolean;
  /** Hands an extraction job to the worker. `from` continues a long source. */
  enqueue: (account: string, job: Job, extra?: { from?: number }) => Promise<unknown>;
  /** Runs an interactive page in a browser that can reach nothing. Production
      has none yet (cloud/INTERACTIVE-PRODUCTION.md). */
  verify?: (html: string, checks: Check[], signal: AbortSignal) => Promise<Verified>;
  /** Works out the sounds of a phrase, in Python (cloud/SPEECH.md). null: speech
      is never judged here, so nobody is asked to say anything (say-feature.ts). */
  sounds?: ((request: SoundsRequest) => Promise<SoundsAnswer>) | null;
  /** They are kept where they come from, and not in this storage as well. */
  soundsKept?: boolean;
};

// Workload identity federation: the Lambda role's short-lived AWS STS token is
// exchanged for a Claude API token, so no API key is stored anywhere.
// GetWebIdentityToken is only served by regional STS endpoints.
function claude() {
  const sts = new STSClient({ region: "us-east-1" });
  return new Anthropic({
    credentials: oidcFederationProvider({
      identityTokenProvider: async () =>
        (
          await sts.send(
            new GetWebIdentityTokenCommand({
              Audience: ["https://api.anthropic.com"],
              SigningAlgorithm: "RS256",
              DurationSeconds: 900,
            }),
          )
        ).WebIdentityToken!,
      federationRuleId: process.env.ANTHROPIC_FEDERATION_RULE_ID!,
      organizationId: process.env.ANTHROPIC_ORGANIZATION_ID!,
      serviceAccountId: process.env.ANTHROPIC_SERVICE_ACCOUNT_ID!,
      workspaceId: process.env.ANTHROPIC_WORKSPACE_ID!,
      baseURL: "https://api.anthropic.com",
      fetch,
    }),
  });
}

// Extraction runs in the worker function, invoked asynchronously.
let lambda: LambdaClient | undefined;
const invokeWorker: Clients["enqueue"] = async (account, job, extra = {}) => {
  const FunctionName = process.env.WORKER_FUNCTION;
  if (!FunctionName) throw Error("WORKER_FUNCTION is not set");
  lambda ??= new LambdaClient({});
  await lambda.send(
    new InvokeCommand({
      FunctionName,
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ account, job, ...extra })),
    }),
  );
};

/** A small function of its own, with no address and no rights. */
const invokeSounds: NonNullable<Clients["sounds"]> = async (request) => {
  lambda ??= new LambdaClient({});
  const { FunctionError, Payload } = await lambda.send(new InvokeCommand({ FunctionName: process.env.SOUNDS_FUNCTION, Payload: Buffer.from(JSON.stringify(request)) }));
  // Only that it failed: what it says could repeat the phrase.
  if (FunctionError || !Payload) return { error: "failed" };
  return JSON.parse(Buffer.from(Payload).toString());
};

export const productionClients = (): Clients => ({
  s3: new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" }),
  vectors: new S3VectorsClient({}),
  sign: getSignedUrl,
  ai: claude(),
  enqueue: invokeWorker,
  ...(process.env.SOUNDS_FUNCTION && { sounds: invokeSounds }),
});

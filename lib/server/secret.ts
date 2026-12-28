// Keys of other services. Here they stand in the environment (.env.local); online
// only the name of the secret does, and the key is read from AWS once.
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

const secrets = new Map<string, Promise<string>>();
/** `name`: such as "OPENROUTER", for OPENROUTER_API_KEY or OPENROUTER_SECRET_ARN (`hasKey` in site.ts). */
export async function keyOf(name: string): Promise<string> {
  const here = process.env[name + "_API_KEY"];
  if (here) return here;
  const arn = process.env[name + "_SECRET_ARN"]!;
  let secret = secrets.get(arn);
  if (!secret) {
    secret = new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: arn })).then((r) => r.SecretString!.trim());
    secrets.set(arn, secret);
    // Asked again after a failure.
    secret.catch(() => secrets.delete(arn));
  }
  return secret;
}

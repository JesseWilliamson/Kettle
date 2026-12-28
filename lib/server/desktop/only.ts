// The app on one's own computer can hold two people's data in one process: what
// is on the computer, and the account it is signed in to, one after the other,
// while work for the first is still going on. Each storage is wrapped in this.
type Client = { send: (command: any) => Promise<any> };

/** Storage of one account alone. What asks for anything else in it, by whatever mistake, gets an error, and nothing is read or written. */
export function only<T extends Client>(client: T, account: string): T {
  const mine = (input: Record<string, any>) => {
    if (input.indexName !== undefined) return ["p-", "n-"].some((kind) => input.indexName === kind + account.slice(0, 60));
    const keys = [input.Key, input.Prefix, ...(input.Delete?.Objects ?? []).map((o: { Key: string }) => o.Key)].filter((key) => key !== undefined);
    return keys.length > 0 && keys.every((key) => typeof key === "string" && key.startsWith(`v2/${account}/`));
  };
  return {
    ...client,
    send: async (command: any) => {
      if (!mine(command.input)) throw Error("This isn't in the account's storage: " + command.constructor.name);
      return client.send(command);
    },
  };
}

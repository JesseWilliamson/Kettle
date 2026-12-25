// Until the mermaid package is a dependency; delete this file then.
declare module "mermaid" {
  const mermaid: { initialize(config: object): void; render(id: string, source: string): Promise<{ svg: string }> };
  export default mermaid;
}

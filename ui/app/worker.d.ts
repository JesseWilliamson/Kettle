// Vite bundles `?worker&inline` imports into the page and starts them from a
// blob: URL, which the page's content security policy allows.
declare module "*?worker&inline" {
  const InlineWorker: { new (options?: { name?: string }): Worker };
  export default InlineWorker;
}

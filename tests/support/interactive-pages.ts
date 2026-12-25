/** An interactive page as a builder might hand it in. */
export const page = (script: string, body = '<h2>Test</h2><svg viewBox="0 0 300 100"><rect x="10" y="10" width="200" height="60" fill="var(--accent)"/></svg>', head = "") =>
  `<!doctype html><html><head><title>Test</title>${head}</head><body>${body}<script>${script}</script></body></html>`;

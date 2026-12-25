export const nonblank = (s) => typeof s === "string" && s.trim().length > 0;
const check = (condition, message) => {
  if (!condition) throw Error(message);
};
// Both the Factory import and the Fillamentbot export use the same source-path policy.
export function factoryIssue(value) {
  const { title, acceptance, files } = value ?? {};
  check(
    nonblank(title) &&
      Array.isArray(acceptance) &&
      acceptance.length &&
      acceptance.every(nonblank),
    "Provide a title and acceptance criteria",
  );
  check(
    Array.isArray(files) &&
      files.length &&
      files.every(
        (f) =>
          nonblank(f) &&
          (!f.includes("/") || /^(?:ui|ai|sync|themes)\//.test(f)) &&
          f !== "themes/check.cjs" &&
          (!f.endsWith(".md") ||
            /^(?:README|PARITY|RESEARCH|COVERAGE|AUDIT)\.md$/.test(f) ||
            f.includes("/")) &&
          /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*)*\.(?:tsx?|jsx?|css|md|cjs|mjs)$/.test(
            f,
          ) &&
          !/(?:test|spec|fixture|snapshot|e2e|migration|billing|payment|factory|pilot|node_modules|^accounts\/|^hosted\/|^dist\/|\.config\.)/i.test(
            f,
          ),
      ),
    "Only explicit source or documentation paths are allowed. Tests, fixtures, infrastructure and billing are protected",
  );
  return { title, acceptance, files };
}

import { links, resolve, title, type Vault } from "../vault";
// Work on the same local Markdown links as the graph. Nothing in this index
// is sent to the selected chat provider.
export function neighbourhood(
  v: Vault,
  root: string,
  allowed: (key: string) => boolean = () => true,
) {
  const adjacent = new Map<string, Set<string>>();
  function join(a: string, b: string) {
    if (!adjacent.has(a)) adjacent.set(a, new Set());
    adjacent.get(a)!.add(b);
  }
  if (!root || !allowed(root) || !Object.hasOwn(v, root)) return [];
  for (const [file, txt] of Object.entries(v)) {
    if (!/\.md$/i.test(file) || !allowed(file)) continue;
    for (const ref of links(txt)) {
      const other = resolve(v, ref, file);
      if (other && other !== file && allowed(other) && /\.md$/i.test(other)) {
        join(file, other);
        join(other, file);
      }
    }
  }
  const first = adjacent.get(root) || new Set<string>();
  const branches = [...first]
    .sort((a, b) => adjacent.get(b)!.size - adjacent.get(a)!.size)
    .slice(0, 12);
  const candidates = new Map<string, string[]>();
  for (const via of branches)
    for (const end of adjacent.get(via)!) {
      if (end === root || first.has(end)) continue;
      if (!candidates.has(end)) candidates.set(end, []);
      candidates.get(end)!.push(via);
    }
  const extra = [...candidates].sort((a, b) => b[1].length - a[1].length);
  const paths = branches.map((n) => [root, n]);
  for (let i = 0; i < extra.length && paths.length < 24; i++) {
    const [end, via] = extra[i];
    paths.push([root, via[i % via.length], end]);
  }
  return paths;
}
export function describe(paths: string[][]) {
  const direct = paths.filter((p) => p.length === 2);
  const more = paths.filter((p) => p.length > 2);
  if (!direct.length)
    return "No linked notes found. Add a wiki link to start a path.";
  return (
    "Direct connections\n" +
    direct
      .slice(0, 5)
      .map((p) => "• " + title(p[1]))
      .join("\n") +
    (more.length
      ? "\n\nOne step further\n" +
        more
          .slice(0, 4)
          .map((p) => title(p[1]) + " → " + title(p[2]))
          .join("\n")
      : "")
  );
}

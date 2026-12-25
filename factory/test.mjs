import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  copyFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

function fixture(t, script) {
  const root = mkdtempSync(join(tmpdir(), "filament-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const d of ["factory", "accounts", "dist", "fake-bin"])
    mkdirSync(join(root, d));
  const write = (file, data) =>
    writeFileSync(join(root, file), data, { mode: 0o755 });
  copyFileSync(
    join(import.meta.dirname, "verify.mjs"),
    join(root, "factory/verify.mjs"),
  );
  write(
    "package.json",
    JSON.stringify({
      scripts: { test: script, "test:desktop": "electron desktop.cjs" },
    }),
  );
  write(
    "accounts/package.json",
    JSON.stringify({ scripts: { test: "node --test test.mjs" } }),
  );
  write("package-lock.json", "{}");
  write("accounts/package-lock.json", "{}");
  write("dist/index.html", "prebuilt");
  write("accounts/test.mjs", "");
  write("accounts/browser-test.mjs", "");
  write(
    "fake-bin/npm",
    `#!/bin/sh
set -eu
case "$1" in
  ci) test -f package-lock.json; mkdir -p node_modules/.bin; echo "#!/bin/sh" > node_modules/.bin/electron; chmod +x node_modules/.bin/electron ;;
  run) test "$2" = build; mkdir dist; printf built > dist/index.html ;;
  *) exit 55 ;;
esac`,
  );
  write(
    "package-linux.sh",
    `set -eu
mkdir -p Fillament/resources/app/dist
cp dist/index.html Fillament/resources/app/dist/
touch Fillament/resources/app/electron.cjs
printf '#!/bin/sh\\nexit 0\\n' > Fillament/fillament
chmod +x Fillament/fillament
tar czf Fillament-fixture-linux-x64.tar.gz Fillament`,
  );
  function run(...flags) {
    const out = join(root, ".review");
    const p = spawnSync(
      process.execPath,
      ["factory/verify.mjs", "--out", out, ...flags],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 15000,
        env: {
          ...process.env,
          PATH: join(root, "fake-bin") + ":" + process.env.PATH,
          PRIVATE_TOKEN: "must-not-leak",
        },
      },
    );
    if (p.error) throw p.error;
    const manifest = join(out, "manifest.json");
    return {
      ...p,
      out,
      report: existsSync(manifest) ? JSON.parse(readFileSync(manifest)) : null,
    };
  }
  return { write, run, root };
}

test("locked pipeline builds once and hashes identical offline, hosted and Linux HTML", (t) => {
  const { write, run, root } = fixture(t, "node first.cjs && node second.cjs");
  for (const n of ["first", "second"])
    write(
      n + ".cjs",
      `
    const fs=require('fs'),assert=require('assert/strict');
    assert.equal(fs.readFileSync('dist/index.html','utf8'),'built');
    assert.equal(process.env.PRIVATE_TOKEN,undefined);
    fs.writeFileSync('exclusive','ok',{flag:'wx'});
    fs.writeFileSync(process.env.TMPDIR+'/unique','ok',{flag:'wx'});
  `,
    );
  const { status, report, out, stdout } = run("--package", "--headless");
  assert.equal(status, 0, stdout);
  assert.equal(report.status, "review-required");
  assert.equal(report.checks.length, 5);
  assert.deepEqual(report.checks.at(-1).runs[0].argv.slice(1), [
    "--ozone-platform=headless",
    "--disable-gpu",
    "desktop.cjs",
  ]);
  assert.equal(report.stages.filter((s) => s.name === "build").length, 1);
  assert.equal(report.artifacts["client.html"], report.htmlSHA256);
  assert.equal(report.artifacts["Fillament.html"], report.htmlSHA256);
  assert.equal(readFileSync(join(root, "dist/index.html"), "utf8"), "prebuilt");
  assert.match(
    readFileSync(join(out, "REVIEW.md"), "utf8"),
    /Reviewer handoff/,
  );
});

test("flaky verification never promotes a cached build", (t) => {
  const { write, run, root } = fixture(t, "node flaky.cjs && node unused.cjs");
  write(
    "flaky.cjs",
    `const fs=require("fs"), marker=${JSON.stringify(join(root, ".marker"))};if(!fs.existsSync(marker)){fs.writeFileSync(marker,"");process.exit(2)}`,
  );
  const { status, report } = run("--prebuilt", "--only", "flaky");
  assert.equal(status, 1);
  assert.equal(report.status, "blocked");
  assert.deepEqual(
    report.checks[0].runs.map((x) => x.code),
    [2, 0],
  );
  assert.equal(report.checks[0].status, "flaky");
  assert.deepEqual(report.artifacts, {});
});

test("HTML mutation blocks immediately and cannot change original or sibling", (t) => {
  const { write, run, root } = fixture(t, "node tamper.cjs && node intact.cjs");
  write(
    "tamper.cjs",
    'const fs=require("fs");fs.unlinkSync("dist/index.html");fs.writeFileSync("dist/index.html","changed")',
  );
  write(
    "intact.cjs",
    'require("assert").equal(require("fs").readFileSync("dist/index.html","utf8"),"prebuilt")',
  );
  const { status, report } = run(
    "--prebuilt",
    "--only",
    "tamper,intact",
    "--workers",
    "1",
  );
  assert.equal(status, 1);
  assert.equal(report.checks[0].runs.length, 1);
  assert.equal(report.checks[0].runs[0].intact, false);
  assert.equal(report.checks[1].status, "passed");
  assert.equal(readFileSync(join(root, "dist/index.html"), "utf8"), "prebuilt");
});

test("unknown checks and unsafe settings fail before commands start", (t) => {
  const { run } = fixture(t, "node demo.cjs");
  for (const flags of [
    ["--only", "missing"],
    ["--attempts", "3"],
    ["--workers", "3"],
    ["--package", "--prebuilt"],
  ]) {
    const { status, report } = run(...flags);
    assert.equal(status, 1);
    assert.equal(report, null);
  }
});
test("timeout terminates stalled processes and records blocked status", (t) => {
  const { run, write } = fixture(t, "node stalled.cjs");
  write("stalled.cjs", "setInterval(()=>{},5000)");
  const { status, report } = run(
    "--prebuilt",
    "--only",
    "stalled",
    "--timeout",
    "1",
    "--attempts",
    "1",
  );
  assert.equal(status, 1);
  assert(report.checks[0].runs[0].timedOut);
});

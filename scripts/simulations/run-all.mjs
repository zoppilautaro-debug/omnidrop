// Runs every server simulation in this folder (in-memory Supabase and Pi API,
// no network, no real keys) and prints the total.
// From the project root:
//   node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(here)
  .filter((name) => name.endsWith(".mjs") && name !== "run-all.mjs" && name !== "fake-supabase.mjs")
  .sort();
let total = 0;
const failed = [];
for (const name of files) {
  const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", join(here, name)], {
    encoding: "utf8",
  });
  const passed = /(\d+) checks passed\s*$/.exec(run.stdout ?? "");
  if (run.status === 0 && passed) {
    total += Number(passed[1]);
    console.log(`ok    ${name}: ${passed[1]}`);
  } else {
    failed.push(name);
    console.log(`FAIL  ${name}`);
    process.stdout.write(`${run.stdout ?? ""}${run.stderr ?? ""}\n`);
  }
}
console.log(`\n${files.length - failed.length}/${files.length} simulations passed, ${total} checks`);
process.exit(failed.length > 0 ? 1 : 0);

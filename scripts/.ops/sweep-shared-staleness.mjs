import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, dirname, normalize, resolve } from "node:path";
import { getEnv } from "./_db.mjs";

const FUNCS = resolve(getEnv("BASE") ?? process.cwd(), "supabase/functions");
const SHARED = join(FUNCS, "_shared");

const IMPORT_RE = /(?:from\s*|import\s*)\s*["'](\.[^"']+)["']/g;

function collectShared(entry) {
  // Two sets on purpose. `seen` used to serve as both the visited list and the
  // result list, so a shared module was added to the results and then skipped
  // when it reached the front of the queue -- the walk never looked inside any
  // _shared file. That made a transitive dependency (find-leads -> osm.ts ->
  // website-email-enrichment.ts) invisible to the staleness check.
  const shared = new Set();
  const visited = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    if (!existsSync(file)) continue;
    let src;
    try { src = readFileSync(file, "utf8").replace(/\/\/.*$/gm, ""); } catch { continue; }
    for (const m of src.matchAll(IMPORT_RE)) {
      const full = normalize(join(dirname(file), m[1]));
      if (full.startsWith(SHARED)) shared.add(full);
      if (full.startsWith(FUNCS)) queue.push(full);
    }
  }
  return [...shared].filter((f) => f.startsWith(SHARED));
}

const fns = await fetch(
  `https://api.supabase.com/v1/projects/${getEnv("SUPABASE_PROJECT_REF")}/functions`,
  { headers: { Authorization: `Bearer ${getEnv("SUPABASE_ACCESS_TOKEN")}`, "Connection": "close" } },
).then((r) => r.json());

const rows = fns
  .sort((a, b) => a.updated_at - b.updated_at)
  .map((f) => {
    const dir = join(FUNCS, f.slug);
    const entry = join(dir, "index.ts");
    if (!existsSync(entry)) return { slug: f.slug, deployed: f.updated_at, deps: [], version: f.version, stale: null };
    const deps = collectShared(entry);
    const changes = deps.map((d) => {
      const m = statSync(d).mtimeMs;
      return { file: d.replace(SHARED + "\\", "").replace(SHARED + "/", ""), changedAt: m };
    }).sort((a, b) => b.changedAt - a.changedAt);
    const stale = changes.filter((c) => c.changedAt > f.updated_at);
    return {
      slug: f.slug, deployed: f.updated_at, version: f.version,
      deps: changes, stale,
      verifyJwt: f.verify_jwt,
    };
  });

// Local functions that are NOT yet deployed are a first-deploy state, not a
// staleness state: there is no bundle to compare against, so they are reported
// as NEW and never count toward the abort condition (staleCount == 0 stays 0).
const localSlugs = readdirSync(FUNCS)
  .filter((s) => !s.startsWith("_") && existsSync(join(FUNCS, s, "index.ts")));
const localOnly = localSlugs.filter((s) => !fns.some((f) => f.slug === s)).sort();

// Scoped mode: `--exempt <slug>...` removes deployed-and-stale targets from the
// abort condition only. deploy-fn.sh passes the functions it is about to deploy,
// because deploying them IS the fix for their own staleness (pre-2026-09-12 the
// gate aborted even when every stale function was named as a target, forcing a
// one-off direct `supabase functions deploy` bypass). Non-targeted stale
// bundles still abort. Exit code reflects NON-exempt staleness; the printed
// count remains the full, truthful fleet-wide tally either way.
const argv = process.argv.slice(2);
const exempt = new Set(argv[0] === "--exempt" ? argv.slice(1) : []);
const wasScoped = argv[0] === "--exempt";

let staleCount = 0;
const staleSlugs = [];
for (const r of rows) {
  const depl = new Date(r.deployed).toISOString().slice(0, 16);
  if (!r.deps?.length) { console.log(`SKIP  ${r.slug.padEnd(18)} v${r.version}  no _shared imports  (deployed ${depl})`); continue; }
  const depTxt = r.deps.map((d) => `${d.file}@${new Date(d.changedAt).toISOString().slice(0, 16)}`).join(", ");
  if (r.stale?.length) {
    staleCount++;
    staleSlugs.push(r.slug);
    const off = r.stale.map((s) => `${s.file} (wrote ${new Date(s.changedAt).toISOString().slice(0,16)}, deployed ${depl})`).join("; ");
    console.log(`STALE ${r.slug.padEnd(18)} v${r.version}  last dup ${depl}  -> ${off}`);
  } else {
    console.log(`ok    ${r.slug.padEnd(18)} v${r.version}  last dup ${depl}  deps: ${depTxt}`);
  }
}
for (const s of localOnly) {
  const deps = collectShared(join(FUNCS, s, "index.ts"));
  const depTxt = deps.length
    ? "imports: " + deps.map((d) => d.replace(SHARED + "\\", "").replace(SHARED + "/", "")).join(", ")
    : "no _shared imports";
  console.log(`NEW   ${s.padEnd(18)}  not deployed yet (first deploy)  ${depTxt}`);
}
console.log(`\n${staleCount} function(s) running a stale shared-module bundle.`);
const targeted = staleSlugs.filter((s) => exempt.has(s));
const blocking = staleSlugs.filter((s) => !exempt.has(s));
if (wasScoped) {
  console.log(`(scoped pre-deploy run: exempting deploy targets ${[...exempt].join(", ") || "(none)"}; post-deploy sweep runs UNSCOPED)`);
}
if (targeted.length) {
  console.log(`note: ${targeted.length} stale function(s) are the target(s) of this deploy and are exempt from this pre-deploy abort: ${targeted.join(", ")}`);
}
if (blocking.length) {
  console.log(`ABORT check: stale function(s) OUTSIDE this deploy's targets: ${blocking.join(", ")}`);
}
// Do NOT process.exit(): forcing an immediate exit while the Management-API
// socket is still held on win32 can crash libuv and corrupt the exit code the
// deploy gate depends on. Closing via "Connection: close" + a natural exit with
// process.exitCode keeps 0/1 deterministic.
process.exitCode = blocking.length ? 1 : 0;
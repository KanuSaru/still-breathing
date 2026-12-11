#!/usr/bin/env node
// still-breathing: are the links on your site still breathing?
//
//   npx still-breathing out/                    every link in a built site
//   npx still-breathing README.md docs/         files and folders
//   npx still-breathing out --markdown > report.md
//
// Exit code: 0 nothing dead, 1 something dead, 2 it couldn't run.

import fs from "node:fs";
import { collect, checkLinks, internalResults, textReport, markdownReport, jsonReport, summarize, DEFAULT_EXTENSIONS } from "../src/index.js";

const HELP = `Usage: still-breathing <file or folder>... [options]

  --markdown            print a Markdown report (for an issue or a pull request)
  --json                print JSON
  --ignore <text>       skip addresses containing this text; /like this/ is a pattern. Repeatable
  --ext <a,b,c>         file types to read inside folders (default: ${DEFAULT_EXTENSIONS.join(",")})
  --timeout <seconds>   how long to wait for each link (default 15)
  --concurrency <n>     links checked at once (default 8)
  --moved               also list links that work but end up at another address
  --internal            also check the links between your own pages
  --root <folder>       with --internal: where a link starting with / points (default: the folder given)
  --base <path>         with --internal: the path the site is served under, like /repo/
  --strict              also fail when a link couldn't be checked
  --local               also check links to localhost
  --quiet               no progress while it runs
  -h, --help
`;

const args = process.argv.slice(2);
const targets = [];
const o = { ignore: [], format: "text", timeout: 15, concurrency: 8, strict: false, quiet: false, ext: null, local: false, moved: false, internal: false, root: undefined, base: undefined };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const value = () => {
    const v = args[++i];
    if (v === undefined) fail(`${a} needs a value`);
    return v;
  };
  if (a === "-h" || a === "--help") { process.stdout.write(HELP); process.exit(0); }
  else if (a === "--markdown") o.format = "markdown";
  else if (a === "--json") o.format = "json";
  else if (a === "--strict") o.strict = true;
  else if (a === "--quiet") o.quiet = true;
  else if (a === "--local") o.local = true;
  else if (a === "--moved") o.moved = true;
  else if (a === "--internal") o.internal = true;
  else if (a === "--root") o.root = value();
  else if (a === "--base") o.base = value();
  else if (a === "--ignore") {
    const v = value();
    const m = v.match(/^\/(.+)\/([a-z]*)$/);
    o.ignore.push(m ? new RegExp(m[1], m[2]) : v);
  } else if (a === "--ext") o.ext = value().split(",").map((s) => s.trim()).filter(Boolean);
  else if (a === "--timeout") o.timeout = Number(value());
  else if (a === "--concurrency") o.concurrency = Number(value());
  else if (a.startsWith("-")) fail(`unknown option ${a}`);
  else targets.push(a);
}
if (!targets.length) { process.stderr.write(HELP); process.exit(2); }
if (!(o.timeout > 0) || !(o.concurrency > 0)) fail("--timeout and --concurrency need a number above zero");

function fail(message) {
  process.stderr.write(`still-breathing: ${message}\n`);
  process.exit(2);
}

let found;
try {
  if (o.root !== undefined && !fs.statSync(o.root, { throwIfNoEntry: false })?.isDirectory()) fail(`--root: ${o.root} isn't a folder`);
  found = collect(targets, { extensions: o.ext ?? undefined, ignore: o.ignore, local: o.local, internal: o.internal, root: o.root, base: o.base });
} catch (err) {
  fail(err.code === "ENOENT" ? `can't find ${err.path}` : err.message);
}
const urls = [...found.links.keys()];
const own = internalResults(found.internal);
const progress = !o.quiet && process.stderr.isTTY;
if (!o.quiet) {
  const between = own.length ? `, and ${own.length} between your own pages` : "";
  process.stderr.write(`still-breathing: ${urls.length} links to other sites${between}, in ${found.files} files\n`);
}

const results = await checkLinks(urls, {
  timeout: o.timeout * 1000,
  concurrency: o.concurrency,
  onResult: (r, done, total) => {
    if (progress) process.stderr.write(`\r  ${done}/${total}`);
  },
});
if (progress) process.stderr.write("\r" + " ".repeat(20) + "\r");

// your own pages first: a broken one there is yours to fix
const all = [...own, ...results];
const places = new Map([...found.links, ...[...found.internal].map(([key, v]) => [key, v.places])]);
const report = o.format === "markdown" ? markdownReport : o.format === "json" ? jsonReport : textReport;
process.stdout.write(report(all, places, { moved: o.moved }) + "\n");
const { dead, unsure } = summarize(all);
process.exit(dead.length || (o.strict && unsure.length) ? 1 : 0);

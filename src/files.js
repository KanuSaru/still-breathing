// Collects links from files and folders, remembering where each one was found.

import fs from "node:fs";
import path from "node:path";
import { extractLinks, extractInternalLinks, normalize } from "./extract.js";

export const DEFAULT_EXTENSIONS = ["html", "htm", "md", "mdx", "markdown", "txt"];
const HTML = new Set(["html", "htm"]);
const MARKDOWN = new Set(["md", "mdx", "markdown"]);

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/**
 * Is there something at this link, the way a static host would serve it?
 * A file; a folder with an index page; or the same name with .html (how GitHub Pages
 * and most hosts serve /about from about.html). A link ending in / needs the folder.
 * From Markdown a folder counts on its own, since GitHub shows its contents, and a
 * name without .md counts too, the way VitePress and Docusaurus link their pages.
 */
function exists(target, fromHtml, folder) {
  if (isDir(target)) return !fromHtml || isFile(path.join(target, "index.html")) || isFile(path.join(target, "index.htm"));
  if (folder) return false;
  if (isFile(target)) return true;
  const also = fromHtml ? [".html", ".htm"] : [".md", ".mdx", ".html"];
  return also.some((ext) => isFile(target + ext));
}
const SKIP = new Set(["node_modules", ".git", ".next", ".cache"]);

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

/**
 * @param {string[]} targets files or folders. A file named directly is always read; inside folders only `extensions` are.
 * @param {{ extensions?: string[], ignore?: (string | RegExp)[], local?: boolean, internal?: boolean, root?: string, base?: string }} [opts]
 *   local: also keep links to localhost. internal: also check the links between your own pages.
 *   root: the folder a link starting with / points into (default: the folder it was found in, or for a file named directly, the current folder).
 *   base: the path the site is served under (/repo/ for user.github.io/repo/), dropped from links that start with it
 * @returns {{ links: Map<string, { file: string, line: number }[]>, internal: Map<string, { places: { file: string, line: number }[], found: boolean }>, files: number }}
 *   links: address (without #fragment) -> where it appears. internal: file the link points to (from the current folder) -> where it appears and whether it's there
 */
export function collect(targets, opts = {}) {
  const exts = new Set((opts.extensions ?? DEFAULT_EXTENSIONS).map((e) => e.replace(/^\./, "").toLowerCase()));
  const ignore = opts.ignore ?? [];
  // a g or y pattern remembers where it last matched, which would make it skip every other link
  const matches = (p, url) => ((p.lastIndex = 0), p.test(url));
  const skip = (url) => ignore.some((p) => (p instanceof RegExp ? matches(p, url) : url.includes(p)));
  const links = new Map();
  const internal = new Map();
  // "/repo" or "repo/" are taken as "/repo/"
  const base = opts.base ? `/${opts.base.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "") : "";
  let files = 0;
  const note = (map, key, file, line, extra) => {
    if (!map.has(key)) map.set(key, extra ? { places: [], ...extra } : []);
    // an HTML page and a Markdown file can judge the same folder differently: if either finds nothing, it's reported
    if (extra && !extra.found) map.get(key).found = false;
    const places = extra ? map.get(key).places : map.get(key);
    if (!places.some((p) => p.file === file && p.line === line)) places.push({ file, line });
  };
  const readInternal = (text, file, ext, root) => {
    const html = HTML.has(ext);
    if (!html && !MARKDOWN.has(ext)) return;
    for (const { path: link, line } of extractInternalLinks(text, { html })) {
      let p = link.replace(/[?#].*$/, "");
      if (!p) continue;
      try { p = decodeURIComponent(p); } catch {}
      if (base && (p === base.slice(0, -1) || p.startsWith(base))) p = "/" + p.slice(base.length);
      // like a browser, nothing climbs above the site's /, whether the link starts with / or ..
      const from = path.relative(root, path.dirname(path.resolve(file)));
      const inside = !from.startsWith("..") && !path.isAbsolute(from);
      const target = p.startsWith("/") || inside
        ? path.join(root, path.posix.normalize(path.posix.join("/", p.startsWith("/") ? "" : from.split(path.sep).join("/"), p)))
        : path.resolve(path.dirname(file), p);
      const folder = p.endsWith("/");
      let key = path.relative(process.cwd(), target).split(path.sep).join("/") || ".";
      if (folder && !key.endsWith("/")) key += "/";
      if (skip(link) || skip(key)) continue;
      note(internal, key, file, line, { found: exists(target, html, folder) });
    }
  };
  const read = (file, root) => {
    const ext = path.extname(file).slice(1).toLowerCase();
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return;
    }
    files++;
    for (const { url, line } of extractLinks(text, { html: ext === "html" || ext === "htm" })) {
      const key = normalize(url);
      if (!key || skip(key)) continue;
      // links to your own machine only work on your machine
      if (!opts.local && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(key)) continue;
      note(links, key, file, line);
    }
    if (opts.internal) readInternal(text, file, ext, root);
  };
  for (const target of targets) {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      const root = path.resolve(opts.root ?? target);
      for (const file of walk(target)) if (exts.has(path.extname(file).slice(1).toLowerCase())) read(file, root);
    } else read(target, path.resolve(opts.root ?? "."));
  }
  return { links, internal, files };
}

/**
 * The links between your own pages as results, like checkLinks gives for the others.
 * @param {Map<string, { places: unknown[], found: boolean }>} internal from collect()
 */
export function internalResults(internal) {
  return [...internal].map(([url, { found }]) =>
    found ? { url, state: "ok", status: null, detail: "ok" } : { url, state: "dead", status: null, detail: "no such file" },
  );
}

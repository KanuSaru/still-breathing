import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { extractLinks, extractInternalLinks, normalize, checkLink, checkLinks, collect, internalResults, movedLinks, markdownReport, textReport } from "../src/index.js";

let server, base;
const hits = [];
before(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const send = (status, headers = {}) => { res.writeHead(status, headers); res.end(req.method === "HEAD" ? undefined : "x"); };
    if (req.url === "/ok") return send(200);
    if (req.url === "/gone") return send(404);
    if (req.url === "/gone-for-good") return send(410);
    if (req.url === "/no-head") return send(req.method === "HEAD" ? 405 : 200);
    if (req.url === "/robots-only") return send(403);
    if (req.url === "/broken") return send(500);
    if (req.url === "/moved") return send(301, { location: "/ok" });
    if (req.url === "/slow") return void setTimeout(() => send(200), 600);
    send(404);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("finds links in HTML attributes only", () => {
  const html = `<a href="https://a.example/x?y=1&amp;z=2">a</a>\n<img src='https://b.example/i.png'>\n<script>var u = "https://not-a-link.example/";</script>\n<a href="/local">l</a><a href=mailto:me@x.y>m</a>`;
  assert.deepEqual(extractLinks(html, { html: true }), [
    { url: "https://a.example/x?y=1&z=2", line: 1 },
    { url: "https://b.example/i.png", line: 2 },
  ]);
});

test("stops an address in text at an escaped quote or bracket", () => {
  const text = 'Load it: &lt;script src=&quot;https://cdn.example/lib.js&quot;&gt;&lt;/script&gt;\nOr &#39;https://b.example/x&#39;';
  assert.deepEqual(extractLinks(text).map((l) => l.url), ["https://cdn.example/lib.js", "https://b.example/x"]);
});

test("finds links in text and trims what isn't part of them", () => {
  const md = "See [the docs](https://a.example/docs), or https://b.example/page.\nA wiki link: https://en.wikipedia.org/wiki/Neko_(software) and “https://c.example/q?x=1”!";
  assert.deepEqual(
    extractLinks(md).map((l) => l.url),
    ["https://a.example/docs", "https://b.example/page", "https://en.wikipedia.org/wiki/Neko_(software)", "https://c.example/q?x=1”"].map((u) => u.replace("”", "")),
  );
  assert.equal(extractLinks(md)[2].line, 2);
});

test("normalize drops the #fragment and rejects nonsense", () => {
  assert.equal(normalize("https://a.example/page#part"), "https://a.example/page");
  assert.equal(normalize("not a url"), null);
});

test("tells ok, dead and unsure apart", async () => {
  const state = async (p, o) => (await checkLink(base + p, { retries: 0, ...o })).state;
  assert.equal(await state("/ok"), "ok");
  assert.equal(await state("/gone"), "dead");
  assert.equal(await state("/gone-for-good"), "dead");
  assert.equal(await state("/robots-only"), "unsure");
  assert.equal(await state("/broken"), "unsure");
  assert.equal(await state("/slow", { timeout: 100 }), "unsure");
});

test("asks again with GET when HEAD is refused, and follows redirects", async () => {
  const r = await checkLink(base + "/no-head", { retries: 0 });
  assert.equal(r.state, "ok");
  assert.ok(hits.includes("HEAD /no-head") && hits.includes("GET /no-head"));
  const moved = await checkLink(base + "/moved", { retries: 0 });
  assert.equal(moved.state, "ok");
  assert.equal(moved.finalUrl, base + "/ok");
});

test("a domain that doesn't exist is dead", async () => {
  const fake = async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }); };
  const r = await checkLink("https://this-domain-is-gone.example/", { fetch: fake });
  assert.equal(r.state, "dead");
});

test("checks a list once each, in the order given", async () => {
  const urls = [base + "/ok", base + "/gone", base + "/ok", base + "/robots-only"];
  let seen = 0;
  const results = await checkLinks(urls, { retries: 0, onResult: () => seen++ });
  assert.deepEqual(results.map((r) => r.state), ["ok", "dead", "unsure"]);
  assert.equal(seen, 3);
});

test("reads folders, remembers where links were, and reports them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "still-breathing-"));
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "node_modules", "skip.md"), `${base}/gone`);
  fs.writeFileSync(path.join(dir, "index.html"), `<a href="${base}/ok#top">ok</a>\n<a href="${base}/gone">gone</a>`);
  fs.writeFileSync(path.join(dir, "notes.md"), `first line\n[again](${base}/gone) and http://localhost:3000/dev and ${base}/skip-me`);
  assert.equal(collect([dir]).links.size, 0); // links to your own machine are left out by default
  fs.writeFileSync(path.join(dir, "app.js"), `fetch("${base}/broken")`);
  const { links, files } = collect([dir], { ignore: ["skip-me", "localhost"], local: true });
  assert.equal(files, 2); // .js files aren't read unless asked for
  assert.deepEqual([...links.keys()].sort(), [base + "/gone", base + "/ok"]);
  assert.deepEqual(links.get(base + "/gone").map((p) => `${path.basename(p.file)}:${p.line}`), ["index.html:2", "notes.md:2"]);
  const results = await checkLinks([...links.keys()], { retries: 0 });
  const md = markdownReport(results, links);
  assert.match(md, /2 links checked:\*\* 1 ok, 1 dead, 0 unsure/);
  assert.match(md, /### Dead \(1\)/);
  assert.match(textReport(results, links), /notes\.md:2/);

  // the command line: exit code 1 when something is dead, 0 when it's ignored
  const run = (extra) => new Promise((resolve) => execFile(process.execPath, [new URL("../bin/still-breathing.js", import.meta.url).pathname, dir, "--quiet", "--local", "--ignore", "localhost", "--ignore", "skip-me", ...extra], (err, stdout) => resolve({ code: err?.code ?? 0, stdout })));
  const bad = await run([]);
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /Dead \(1\)/);
  const fine = await run(["--ignore", "/gone"]);
  assert.equal(fine.code, 0);
  fs.rmSync(dir, { recursive: true });
});

test("an ignore pattern with a g flag skips every match, not every other one", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-"));
  fs.writeFileSync(path.join(dir, "a.md"), ["a", "b", "c", "d"].map((x) => `https://example.com/${x}`).join("\n"));
  assert.equal(collect([dir], { ignore: [/example/g] }).links.size, 0);
  assert.equal(collect([dir], { ignore: [/https/y] }).links.size, 0, "and with a y flag");
  assert.equal(collect([dir], { ignore: [/example/y] }).links.size, 4, "y still only matches at the start");
});

test("a | in an address doesn't break its row in the Markdown table", () => {
  const md = markdownReport([{ url: "https://example.com/a|b", state: "dead", status: 404, detail: "not found" }], new Map());
  const row = md.split("\n").find((l) => l.includes("example.com"));
  assert.equal(row, "| https://example.com/a\\|b | 404 not found |  |");
});

test("finds links between your own pages in HTML and Markdown, but not in code", () => {
  const html = [
    `<a href="/notes/old">a</a> <img src="../i.png"> <a href="#top">t</a> <a href="mailto:a@b.c">m</a>`,
    `<a href="//cdn.example/x">c</a> <a href="https://a.example/">e</a> <a href="{{ url }}">t</a> <link href="/site.css?v=2">`,
    `<script>self.__next_f.push("<a href=\\"/x\\">"); t.src=v;s=b.getElementsByTagName(e)[0];</script>`,
    `<!-- <a href="old.html"> --> <p>&lt;a href=&quot;/about&quot; class=&quot;x&quot;&gt;</p> a.href=y;`,
    `<a class="x" href=/bare>b</a> <a href="JAVASCRIPT:void(0)">j</a> <a href="?page=2">2</a> <svg><use href="#icon"/></svg>`,
  ].join("\n");
  assert.deepEqual(extractInternalLinks(html, { html: true }), [
    { path: "/notes/old", line: 1 },
    { path: "../i.png", line: 1 },
    { path: "/site.css?v=2", line: 2 },
    { path: "/bare", line: 5 },
  ]);
  const md = [
    "See [docs](docs/a.md) and ![pic](<my pic.png> \"title\"), and [![badge](b.svg)](c.md).",
    "```", "[not](this.md)", "[nor](that.md)", "```",
    "~~~", "[not](tilde.md)", "~~~",
    "Nor `[this](one.md)`, but [ref] and a footnote.[^1]",
    "",
    "    [indented](code.md)",
    "",
    "<!-- [hidden](comment.md) -->",
    "[ref]: ../b.md#part",
    "[^1]: See the docs",
    "[web]: https://a.example/",
    "```", "[unclosed](fence.md)",
  ].join("\n");
  assert.deepEqual(extractInternalLinks(md), [
    { path: "docs/a.md", line: 1 },
    { path: "my pic.png", line: 1 },
    { path: "c.md", line: 1 },
    { path: "b.svg", line: 1 },
    { path: "../b.md#part", line: 14 },
  ]);
});

test("checks links between your own pages against the files, when asked", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-site-"));
  const site = path.join(dir, "out");
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(site, f)), { recursive: true }); fs.writeFileSync(path.join(site, f), text); };
  write("index.html", [
    `<a href="/notes/">notes</a> <a href="/about">about</a> <a href="/notes/old-post/">old</a> <a href="/about/">no</a>`,
    `<img src="img/my%20cat.png"> <link href="/../site.css?v=1"> <a href="/empty/">empty</a> <a href="/repo/about">based</a>`,
  ].join("\n"));
  write("notes/index.html", `<a href="../">home</a> <a href="../missing.png">x</a> <a href="/notes/#top">top</a>`);
  write("about.html", "about");
  write("site.css", "");
  write("img/my cat.png", "");
  fs.mkdirSync(path.join(site, "empty"));
  write("docs/guide.md", "[back](../about.html), [the folder](../empty), [setup](setup) and [gone](./nope.md)");
  write("docs/setup.md", "");

  const cwd = process.cwd();
  process.chdir(dir);
  try {
    assert.equal(collect(["out"]).internal.size, 0, "only when asked");
    const { internal } = collect(["out"], { internal: true });
    const found = Object.fromEntries([...internal].map(([k, v]) => [k, v.found]));
    assert.deepEqual(found, {
      "out/notes/": true, // a folder with an index page
      "out/about": true, // about.html, as a host serves it
      "out/notes/old-post/": false,
      "out/about/": false, // a trailing / needs the folder
      "out/img/my cat.png": true, // %20 is a space
      "out/site.css": true, // ?v=1 isn't part of the file, and .. stops at the site's /
      "out/empty/": false, // a folder without an index page is a 404 on a site
      "out/repo/about": false,
      "out/": true,
      "out/missing.png": false,
      "out/about.html": true,
      "out/empty": true, // from Markdown, a folder is fine: GitHub lists it
      "out/docs/setup": true, // and a page without .md, as docs sites link them
      "out/docs/nope.md": false,
    });
    assert.deepEqual(internal.get("out/notes/").places.map((p) => `${p.file}:${p.line}`), ["out/index.html:1", "out/notes/index.html:1"]);
    assert.deepEqual(internalResults(new Map([["out/x", { places: [], found: false }]])), [{ url: "out/x", state: "dead", status: null, detail: "no such file" }]);
    assert.ok(collect(["out"], { internal: true, base: "/repo" }).internal.get("out/about").places.length === 2, "base: /repo/about is /about");
    // a / link points into the folder given, or into root
    assert.ok(collect(["out/notes/index.html"], { internal: true, root: "out" }).internal.get("out/notes/").found);
    assert.ok(!collect(["out/notes/index.html"], { internal: true }).internal.has("out/notes/"), "without root, / is the current folder");

    const run = (extra) => new Promise((resolve) => execFile(process.execPath, [new URL("../bin/still-breathing.js", import.meta.url).pathname, "out", "--quiet", ...extra], (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr })));
    assert.equal((await run([])).code, 0, "without --internal, nothing changes for existing users");
    const bad = await run(["--internal"]);
    assert.equal(bad.code, 1);
    assert.match(bad.stdout, /Dead \(6\)/);
    assert.match(bad.stdout, /out\/notes\/old-post\/\n {4}—  no such file\n {4}in out\/index\.html:1/);
    assert.equal((await run(["--internal", "--base", "/repo/", "--ignore", "/old-post|missing|nope|empty\\/$|about\\/$/"])).code, 0);
    const noRoot = await run(["--internal", "--root", "nowhere"]);
    assert.equal(noRoot.code, 2);
    assert.match(noRoot.stderr, /--root: nowhere isn't a folder/);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true });
  }
});

test("lists links that moved, the ones landing on a front page first", () => {
  const r = (url, finalUrl, state = "ok") => ({ url, state, status: 200, detail: "ok", finalUrl });
  const results = [
    r("http://a.example/page", "https://a.example/page"), // only https
    r("https://a.example/page", "https://www.a.example/page/"), // only www. and a slash
    r("https://b.example/old", "https://b.example/new"),
    r("https://c.example/post/1", "https://c.example/"),
    r("https://d.example/", "https://d.example/en/"),
    r("https://g.example/?p=123", "https://g.example/"), // an old post by number
    r("https://e.example/gone", "https://e.example/", "dead"),
    { url: "https://f.example/", state: "ok", status: 200, detail: "ok" },
  ];
  assert.deepEqual(movedLinks(results), [
    { url: "https://c.example/post/1", finalUrl: "https://c.example/", frontPage: true },
    { url: "https://g.example/?p=123", finalUrl: "https://g.example/", frontPage: true },
    { url: "https://b.example/old", finalUrl: "https://b.example/new", frontPage: false },
    { url: "https://d.example/", finalUrl: "https://d.example/en/", frontPage: false },
  ]);
  const links = new Map([["https://b.example/old", [{ file: "a.md", line: 3 }]]]);
  assert.doesNotMatch(textReport(results, links), /Moved/, "only when asked");
  const text = textReport(results, links, { moved: true });
  assert.match(text, /Moved \(4\)/);
  assert.match(text, /https:\/\/b\.example\/old\n {4}→ https:\/\/b\.example\/new {2}\(works, but ends somewhere else\)\n {4}in a\.md:3/);
  assert.match(text, /4 moved\.$/);
  const md = markdownReport(results, links, { moved: true });
  assert.match(md, /### Moved \(4\)/);
  assert.match(md, /\| https:\/\/c\.example\/post\/1 \| https:\/\/c\.example\/ \(front page\) \| {2}\|/);
});

test("says which version it is when it asks", async () => {
  const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  let ua;
  await checkLink("https://a.example/", { fetch: async (u, init) => { ua = init.headers["user-agent"]; return new Response(null, { status: 200 }); } });
  assert.match(ua, new RegExp(`still-breathing/${version.replace(/\./g, "\\.")};`));
});

test("Markdown edge cases: Windows line ends, empty blocks, lists, prose that looks like a reference", () => {
  const paths = (md) => extractInternalLinks(md).map((l) => l.path);
  assert.deepEqual(paths("```\r\nx\r\n```\r\n[a](b.md)\r\nand `code`\r\n\r\nmore` [c](d.md)"), ["b.md", "d.md"]);
  assert.deepEqual(paths("```\n```\n[shown](a.md)\n```\n[hidden](b.md)\n```\n[shown](c.md)"), ["a.md", "c.md"]);
  assert.deepEqual(paths("- a\n\n    - b [x](nested.md)\n\n1. one\n\n    more [y](para.md)\n\ntext\n\n    [code](not.md)"), ["nested.md", "para.md"]);
  assert.deepEqual(paths('[Note]: see the docs\n[ref]: real.md "Title"\n[other]: <spaced name.md>'), ["real.md", "spaced name.md"]);
  assert.deepEqual(paths("[x](docs/a_(1).md) and [y](plain.md)"), ["docs/a_(1).md", "plain.md"]);
});

test("HTML edge cases: script files, custom tags, SVG sprites, line breaks in tags", () => {
  const html = [
    `<script src="/js/app.js"></script><template-card><a href="/after-custom">x</a></template-card>`,
    `<svg><use xlink:href="/sprite.svg#i"/></svg> <A HREF="/upper">u</A> <a`,
    `  href="/next-line">n</a> <div data-src="/not-this"></div>`,
  ].join("\n");
  assert.deepEqual(extractInternalLinks(html, { html: true }).map((l) => `${l.path}:${l.line}`), [
    "/js/app.js:1", "/after-custom:1", "/sprite.svg#i:2", "/upper:2", "/next-line:2",
  ]);
});

test("a relative link can't climb above the site either, and base takes any spelling", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-up-"));
  fs.mkdirSync(path.join(dir, "out"));
  fs.writeFileSync(path.join(dir, "out", "index.html"), `<a href="../about">up</a>\n<a href="/repo/about">based</a>`);
  fs.writeFileSync(path.join(dir, "out", "about.html"), "");
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    assert.ok(collect(["out"], { internal: true }).internal.get("out/about").found, "../about from the top is /about, as in a browser");
    for (const base of ["repo", "/repo", "/repo/", "repo/"]) {
      assert.ok(collect(["out"], { internal: true, base }).internal.get("out/about").places.length === 2, base);
    }
    assert.ok(collect(["out"], { internal: true, base: "/" }).internal.has("out/repo/about"), "/ is no base at all");
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true });
  }
});

test("a tracking tag on a front page doesn't make it a lost page", () => {
  const r = (url, finalUrl) => ({ url, state: "ok", status: 200, detail: "ok", finalUrl });
  assert.equal(movedLinks([r("https://a.example/?utm_source=x", "https://a.example/")]).length, 1);
  assert.equal(movedLinks([r("https://a.example/?utm_source=x", "https://a.example/")])[0].frontPage, false);
  assert.equal(movedLinks([r("https://a.example/?page_id=7&utm_medium=y", "https://a.example/")])[0].frontPage, true);
});

# still-breathing

[![npm](https://img.shields.io/npm/v/still-breathing)](https://www.npmjs.com/package/still-breathing) [![tests](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml/badge.svg)](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml)

English · [Español](README.es.md)

Are the links on your site still breathing?

A small link checker for personal sites, notes and docs. Point it at a built site or a folder of Markdown; it asks every outside link whether it still answers, can check that the links between your own pages lead somewhere, tells you which ones died and **where each one is**, and can open a GitHub issue for you once a month.

- **No dependencies**, nothing to configure. Node 18 or newer.
- **Honest about what it can't know.** Many sites turn robots away. Those links are reported as "couldn't tell", apart from the ones that are really gone, so one fussy site doesn't cry wolf.
- **Polite.** A few links at a time, never more than two at once on the same site.

## Use it

```bash
npx still-breathing out/                 # a built site
npx still-breathing out/ --internal      # and the links between its pages
npx still-breathing README.md docs/      # files and folders
```

```
Dead (2)
  out/notes/old-post/
    —  no such file
    in out/index.html:31
  https://example.com/an-old-page
    404  not found
    in out/notes/index.html:42, out/learn/index.html:310

Couldn't tell (1): check these by hand
  https://www.linkedin.com/in/someone
    999  the site turns robots away
    in out/index.html:88

96 links: 93 ok, 2 dead, 1 unsure.
```

It exits with `1` when something is dead, so it can fail a build or trigger the next step of a workflow.

## The three answers

| | What it means |
| --- | --- |
| **ok** | The address answered, directly or after a redirect |
| **dead** | `404`, `410`, or the domain no longer exists. For a link between your own pages: there's no file there |
| **unsure** | The site blocks robots (`401`, `403`, `429`…), took too long, or had a server error. Open it by hand |

## What it reads

- In **HTML** it reads `href` and `src`, so only real links count, not addresses that happen to sit inside a script.
- In **anything else** (Markdown, text, code) it takes every `http(s)://` address it finds.
- With `--internal`, **links between your own pages** come from `href` and `src` in HTML tags (`/notes/old-post`, `../img.png`, not in scripts or comments) and from `[text](path)` and `[label]: path` links in Markdown (not in code, and not from HTML written inside the Markdown).
- Inside folders it reads `html, htm, md, mdx, markdown, txt`. A file you name directly is always read. `node_modules`, `.git` and hidden folders are skipped.
- Links to `localhost` are left out. The same address found in ten places is checked once and reported with all ten.

## Your own pages

With `--internal`, a link between your own pages is fine when its file is there, the way a static host would serve it:

- the file itself (`?query` and `#part` aside, `%20` read as a space)
- a folder with an `index.html`, for `/notes/`
- the name plus `.html`, for `/about` served from `about.html`. A link ending in `/` needs the folder.

From Markdown, a folder is fine on its own, since GitHub lists what's in it, and so is a page named without `.md`, as VitePress and Docusaurus link them.

A link starting with `/` points into the folder you gave it: for `npx still-breathing out/ --internal`, `/notes/` is `out/notes/`. For a file named directly it's the current folder; `--root` sets it. If your site is served under a path, like `user.github.io/repo/`, give it with `--base /repo/`. Sites whose host rewrites addresses (`_redirects`, `vercel.json`) will see those links as dead: leave them out with `--ignore`.

In the report and the JSON, these links show as the file they point to (`out/notes/old-post/`) rather than an address, and `--ignore` applies both to the link as written and to that file.

## Moved links

A link that redirects still counts as ok, but a dead page often redirects to the site's front page. `--moved` lists every link that ends up at another address, with the ones landing on a front page first. Moving to `https`, adding or dropping `www.` or a trailing slash doesn't count.

## Options

| | |
| --- | --- |
| `--markdown` | A Markdown report with tables, for an issue or a pull request |
| `--json` | Everything as JSON |
| `--ignore <text>` | Skip addresses containing this text. `--ignore /pattern/` takes a regular expression. Repeatable |
| `--ext <a,b,c>` | File types to read inside folders |
| `--timeout <seconds>` | How long to wait for each link. Default 15 |
| `--concurrency <n>` | Links checked at once. Default 8 |
| `--moved` | Also list links that work but end up at another address |
| `--internal` | Also check the links between your own pages |
| `--root <folder>` | With `--internal`: where a link starting with `/` points. Default: the folder given |
| `--base <path>` | With `--internal`: the path the site is served under, like `/repo/` |
| `--strict` | Also fail when a link couldn't be checked |
| `--local` | Also check links to localhost |
| `--quiet` | No progress while it runs |

## Every month, by itself

`examples/monthly-check.yml` is a GitHub Actions workflow. Copy it to `.github/workflows/links.yml`: on the 1st of each month it builds your site, checks its links, and opens an issue labeled `dead-links` listing what died and where. If that issue is still open the next month, it adds a comment instead of opening another.

## From code

```js
import { collect, checkLinks, markdownReport } from "still-breathing";

const { links, internal } = collect(["out"], { ignore: ["example.com"], internal: true });
const results = await checkLinks([...links.keys()], { onResult: (r, done, total) => console.log(done, total, r.state) });
console.log(markdownReport(results, links, { moved: true }));
```

`internal` holds the links between your own pages, each with `found` and where it appears; `internalResults(internal)` turns them into results like the others. Also exported: `extractLinks(text, { html })`, `extractInternalLinks(text, { html })`, `checkLink(url)`, `movedLinks(results)`, `textReport`, `jsonReport` and `summarize`.

## License

MIT, Erick Donado.

// Finds the links in a piece of text.
//
// In HTML it reads href and src attributes, so only real links count (not URLs that
// happen to appear in a script). In anything else (Markdown, plain text, code) it takes
// every http(s) address it sees.
//
// Links between your own pages (/notes/old-post, ../img.png) are found separately, by
// extractInternalLinks: in HTML from the same attributes, in Markdown from [text](path).

const ATTR = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const BARE = /https?:\/\/[^\s<>"'`\\^{}|“”‘’«»]+/g;

// An escaped quote or angle bracket ends an address found in text: they show up when HTML
// is written out as text, like a <script src="…"> in a code block, and never inside a URL.
const ESCAPED_END = /&(?:quot|apos|lt|gt|#0*3[49]|#x0*2[27]|#x0*3[ce]|#0*6[02]);?/i;

const entities = (s) => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/").replace(/&quot;/g, '"');

/** Drops what usually isn't part of the address: closing punctuation, an unmatched bracket. */
function trim(url) {
  let u = url;
  for (;;) {
    const last = u[u.length - 1];
    if (".,;:!?'\"*_~".includes(last)) u = u.slice(0, -1);
    else if (last === ")" && count(u, "(") < count(u, ")")) u = u.slice(0, -1);
    else if (last === "]" && count(u, "[") < count(u, "]")) u = u.slice(0, -1);
    else break;
  }
  return u;
}
const count = (s, ch) => s.split(ch).length - 1;

/**
 * @param {string} text
 * @param {{ html?: boolean }} [opts] html: true reads attributes only
 * @returns {{ url: string, line: number }[]} in order, with the line each was found on
 */
export function extractLinks(text, opts = {}) {
  const out = [];
  const lineAt = lineCounter(text);
  if (opts.html) {
    for (const m of text.matchAll(ATTR)) {
      const raw = entities((m[1] ?? m[2] ?? m[3] ?? "").trim());
      if (/^https?:\/\//i.test(raw)) out.push({ url: raw, line: lineAt(m.index) });
    }
  } else {
    for (const m of text.matchAll(BARE)) {
      const url = trim(m[0].split(ESCAPED_END)[0]);
      if (url.length > 10) out.push({ url, line: lineAt(m.index) });
    }
  }
  return out;
}

// [text](path "title"), ![alt](path), [text](<path with spaces>), [![badge](img)](path)
const MD_LINK = /!?\[(?:[^[\]\n]|\[[^\]\n]*\])*\]\(\s*(?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;
// ![alt](img) on its own, for the image inside a badge link
const MD_IMG = /!\[[^[\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;
// [label]: path, but not a footnote ([^1]: text)
const MD_REF = /^[ \t]{0,3}\[(?!\^)[^\]\n]+\]:[ \t]*(?:<([^>\n]+)>|(\S+))(?=[ \t]*(?:$|["'(]))/gm;
// href or src inside a real tag
const TAG_ATTR = /<[a-z][a-z0-9-]*\b[^>]*?\s(?:xlink:href|href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
// a scheme (https:, mailto:, data:…) or //host: not a page of this site
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
// templates written out as text, like href="{{ url }}" or src="${path}", escaped HTML
// (href=\"…\" or &quot;), and quotes, which no path has
const TEMPLATE = /[{}<>$`\\"']|%7B|&quot;|&#0*3[49];/i;

const blank = (m) => m.replace(/[^\n]/g, " ");

/** Blanks out what isn't a link of the page, keeping every line where it was. */
function withoutScripts(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, blank)
    // what's inside goes; the opening tag stays, for <script src="…">
    .replace(/(<(script|style|template)(?=[\s/>])[^>]*>)([\s\S]*?)(<\/\2\s*>|(?![\s\S]))/gi, (m, open, tag, inside, close) => open + blank(inside) + close);
}

/** Blanks out code (fenced, indented and `inline`) and comments, so examples in them don't count. */
function withoutCode(md) {
  let s = md
    // a fence runs to its closing fence, or to the end of the file
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*(?:(?:\n[\s\S]*?)??\n\1\2[ \t]*(?=\n|(?![\s\S]))|[\s\S]*)/gm, blank)
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, blank);
  // indented code: lines of four spaces or a tab after a blank line, unless they belong to a list
  const lines = s.split("\n");
  for (let i = 0, code = false, list = false; i < lines.length; i++) {
    const line = lines[i];
    const indented = /^(?: {4}|\t)/.test(line);
    if (!line.trim()) continue;
    if (!indented) list = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]/.test(line);
    code = indented && !list && (code || i === 0 || !lines[i - 1].trim());
    if (code) lines[i] = blank(line);
  }
  s = lines.join("\n");
  // inline code doesn't cross a blank line
  return s.replace(/(`+)(?:(?!\n[ \t]*\n)[\s\S])+?\1/g, blank);
}

/**
 * The links to other pages and files of the same site, as written.
 * @param {string} text
 * @param {{ html?: boolean }} [opts] html: true reads href and src in tags; otherwise it reads Markdown links
 * @returns {{ path: string, line: number }[]} in order, with the line each was found on
 */
export function extractInternalLinks(input, opts = {}) {
  const text = input.replace(/\r/g, " ");
  const out = [];
  const lineAt = lineCounter(text);
  const keep = (raw, index) => {
    const p = raw.trim();
    if (!p || p.startsWith("#") || p.startsWith("?") || ELSEWHERE.test(p) || TEMPLATE.test(p)) return;
    out.push({ path: p, line: lineAt(index) });
  };
  if (opts.html) {
    for (const m of withoutScripts(text).matchAll(TAG_ATTR)) keep(entities(m[1] ?? m[2] ?? m[3] ?? ""), m.index);
  } else {
    const md = withoutCode(text);
    const seen = new Set();
    const found = [...md.matchAll(MD_LINK), ...md.matchAll(MD_IMG), ...md.matchAll(MD_REF)]
      .filter((m) => !seen.has(m.index) && seen.add(m.index))
      .sort((a, b) => a.index - b.index);
    for (const m of found) keep(m[1] ?? m[2] ?? "", m.index);
  }
  return out;
}

function lineCounter(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (index) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** The address without its #fragment, which never reaches the server. */
export function normalize(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

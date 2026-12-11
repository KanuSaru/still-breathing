export type LinkState = "ok" | "dead" | "unsure";

export interface LinkResult {
  /** the address; for a link between your own pages, the file it points to, from the current folder */
  url: string;
  /** ok: it answered. dead: 404, 410 or the domain is gone. unsure: blocked, slow or a server error. */
  state: LinkState;
  status: number | null;
  detail: string;
  /** where it ended up, if it redirected */
  finalUrl?: string;
}

export interface CheckOptions {
  /** milliseconds to wait for each request. Default 15000 */
  timeout?: number;
  /** extra tries when the answer wasn't clear. Default 1 */
  retries?: number;
  userAgent?: string;
  fetch?: typeof fetch;
}

export interface CheckAllOptions extends CheckOptions {
  /** links checked at once. Default 8 */
  concurrency?: number;
  /** links checked at once on the same site. Default 2 */
  perHost?: number;
  onResult?: (result: LinkResult, done: number, total: number) => void;
}

export interface Place {
  file: string;
  line: number;
}

export interface InternalLink {
  /** where the link appears */
  places: Place[];
  /** whether there's a file there: the file, a folder with an index page, or the name plus .html (from Markdown, also a folder on its own or the name plus .md) */
  found: boolean;
}

export interface MovedLink {
  url: string;
  finalUrl: string;
  /** it now lands on the site's front page: often a page that's gone */
  frontPage: boolean;
}

export interface ReportOptions {
  /** also list links that work but end up at another address */
  moved?: boolean;
}

export function extractLinks(text: string, opts?: { html?: boolean }): { url: string; line: number }[];
/** Links to other pages and files of the same site, as written: href and src in HTML, [text](path) in Markdown. */
export function extractInternalLinks(text: string, opts?: { html?: boolean }): { path: string; line: number }[];
export function normalize(url: string): string | null;
export function checkLink(url: string, opts?: CheckOptions): Promise<LinkResult>;
export function checkLinks(urls: string[], opts?: CheckAllOptions): Promise<LinkResult[]>;
export const DEFAULT_EXTENSIONS: string[];
export function collect(
  targets: string[],
  opts?: {
    extensions?: string[];
    ignore?: (string | RegExp)[];
    /** also keep links to localhost */
    local?: boolean;
    /** also check the links between your own pages. Default false */
    internal?: boolean;
    /** the folder a link starting with / points into. Default: the folder it was found in, or for a file named directly, the current folder */
    root?: string;
    /** the path the site is served under (/repo/ for user.github.io/repo/), dropped from links that start with it */
    base?: string;
  },
): {
  /** links to other sites: address (without #fragment) -> where it appears */
  links: Map<string, Place[]>;
  /** links between your own pages: the file they point to (from the current folder) -> where and whether it's there */
  internal: Map<string, InternalLink>;
  files: number;
};
/** The links between your own pages as results: ok, or dead with "no such file". */
export function internalResults(internal: Map<string, InternalLink>): LinkResult[];
/** Links that work but end up somewhere else (not counting https, www. or a trailing slash), front-page landings first. */
export function movedLinks(results: LinkResult[]): MovedLink[];
export function summarize(results: LinkResult[]): Record<LinkState, LinkResult[]>;
export function textReport(results: LinkResult[], links?: Map<string, Place[]>, opts?: ReportOptions): string;
export function markdownReport(results: LinkResult[], links?: Map<string, Place[]>, opts?: ReportOptions): string;
export function jsonReport(results: LinkResult[], links?: Map<string, Place[]>): string;

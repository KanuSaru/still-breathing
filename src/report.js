// Turns results into something to read: plain text for a terminal, Markdown for an issue, or JSON.

import { movedLinks } from "./check.js";

const where = (places, max = 3) => {
  const shown = places.slice(0, max).map((p) => `${p.file}:${p.line}`);
  return shown.join(", ") + (places.length > max ? ` and ${places.length - max} more` : "");
};

export function summarize(results) {
  const by = { ok: [], dead: [], unsure: [] };
  for (const r of results) by[r.state].push(r);
  return by;
}

const movedNote = (m) => (m.frontPage ? "now sends you to the front page: probably gone" : "works, but ends somewhere else");

/** @param {{ moved?: boolean }} [opts] moved: also list links that work but end up at another address */
export function textReport(results, links, opts = {}) {
  const { ok, dead, unsure } = summarize(results);
  const lines = [];
  const block = (title, list) => {
    if (!list.length) return;
    lines.push("", title);
    for (const r of list) {
      lines.push(`  ${r.url}`);
      lines.push(`    ${r.status ?? "—"}  ${r.detail}${r.finalUrl ? `  (ends at ${r.finalUrl})` : ""}`);
      const places = links?.get(r.url);
      if (places?.length) lines.push(`    in ${where(places)}`);
    }
  };
  block(`Dead (${dead.length})`, dead);
  block(`Couldn't tell (${unsure.length}): check these by hand`, unsure);
  const moved = opts.moved ? movedLinks(results) : [];
  if (moved.length) {
    lines.push("", `Moved (${moved.length}): update these to where they end up`);
    for (const m of moved) {
      lines.push(`  ${m.url}`, `    → ${m.finalUrl}  (${movedNote(m)})`);
      const places = links?.get(m.url);
      if (places?.length) lines.push(`    in ${where(places)}`);
    }
  }
  lines.push("", `${results.length} links: ${ok.length} ok, ${dead.length} dead, ${unsure.length} unsure.` + (opts.moved ? ` ${moved.length} moved.` : ""));
  return lines.join("\n").replace(/^\n/, "");
}

/** @param {{ moved?: boolean }} [opts] moved: also list links that work but end up at another address */
export function markdownReport(results, links, opts = {}) {
  const { ok, dead, unsure } = summarize(results);
  const moved = opts.moved ? movedLinks(results) : [];
  const out = [`**${results.length} links checked:** ${ok.length} ok, ${dead.length} dead, ${unsure.length} unsure.` + (opts.moved ? ` ${moved.length} moved.` : "")];
  const cell = (text) => text.replace(/\|/g, "\\|");
  const table = (title, note, list) => {
    if (!list.length) return;
    out.push("", `### ${title}`, "", note, "", "| Link | Answer | Found in |", "| --- | --- | --- |");
    for (const r of list) {
      const places = links?.get(r.url) ?? [];
      out.push(`| ${cell(r.url)} | ${r.status ?? "—"} ${r.detail} | ${places.length ? cell(where(places)) : ""} |`);
    }
  };
  table(`Dead (${dead.length})`, "These are gone. Replace or remove them.", dead);
  table(`Couldn't tell (${unsure.length})`, "These sites turned the check away or were slow. Open them by hand.", unsure);
  if (moved.length) {
    out.push("", `### Moved (${moved.length})`, "", "These still work, but end up at another address. Update them, and look twice at the ones that now land on a front page.", "", "| Link | Ends at | Found in |", "| --- | --- | --- |");
    for (const m of moved) {
      const places = links?.get(m.url) ?? [];
      out.push(`| ${cell(m.url)} | ${cell(m.finalUrl)}${m.frontPage ? " (front page)" : ""} | ${places.length ? cell(where(places)) : ""} |`);
    }
  }
  return out.join("\n");
}

export function jsonReport(results, links) {
  return JSON.stringify(
    results.map((r) => ({ ...r, places: links?.get(r.url) ?? [] })),
    null,
    2,
  );
}

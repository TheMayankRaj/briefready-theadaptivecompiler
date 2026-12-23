export function context(p) {
  return (p.sources || []).filter(
    (s) => !s.removed && !s.reply && s.kind !== "suggestion",
  );
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function utf16ToCodePointOffset(str, utf16Index) {
  return Array.from(str.slice(0, utf16Index)).length;
}

export function verify(citation, sources) {
  if (!citation) return null;
  const s = sources.find((v) => v.id === citation.source);
  if (!s) return null;
  const q = String(citation.quote ?? "");
  if (s.kind === "image") {
    if (!q) {
      return {
        source: s.id,
        type: "image",
        filename: s.filename,
        attachment_id: s.id,
        quote: "",
        visual: true,
      };
    }
    return null;
  }
  if (!q.trim()) return null;
  const parts = s.pages && s.pages.length ? s.pages : [s.text || ""];
  for (let index = 0; index < parts.length; index++) {
    const text = parts[index];
    let start16 = text.indexOf(q);
    let end16 = start16 >= 0 ? start16 + q.length : -1;
    if (start16 < 0) {
      const words = q.trim().split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      const pattern = words.map(escapeRegex).join("\\s+");
      if (pattern.length > 4000) continue;
      const match = new RegExp(pattern, "i").exec(text);
      if (!match) continue;
      start16 = match.index;
      end16 = match.index + match[0].length;
    }
    const start = utf16ToCodePointOffset(text, start16);
    const end = utf16ToCodePointOffset(text, end16);
    return {
      source: s.id,
      type: s.kind,
      filename: s.filename || null,
      attachment_id: s.attachment_id || (s.filename ? s.id : null),
      message_id: s.filename ? null : s.id,
      page: s.pages && s.pages.length ? index + 1 : null,
      quote: text.slice(start16, end16),
      start,
      end,
    };
  }
  return null;
}

export function ground(analysis, sources) {
  for (const r of [...(analysis.requirements || []), ...(analysis.relationships || [])]) {
    const refs = [];
    for (const c of r.evidence || []) {
      const e = verify(c, sources);
      if (e) refs.push(e);
    }
    r.evidence = r.status === "missing" ? [] : refs;
    const verified = r.evidence.filter((e) => !e.visual);
    const uniqueVerified = new Set(verified.map((e) => `${e.source}\0${e.quote}`)).size;
    if (!("status" in r)) {
      r.status = verified.length ? "confirmed" : "inferred";
    } else if (
      r.status !== "inferred" &&
      r.status !== "missing" &&
      uniqueVerified < (r.status === "conflicting" ? 2 : 1)
    ) {
      r.status = "inferred";
      r.reason = "Visual interpretation or insufficient exact evidence. Confirm with the client.";
      r.question = `Should we include ${r.title}?`;
    }
  }
  for (const d of analysis.deliverables || []) {
    const req = (analysis.requirements || []).find((r) => r.id === d.related);
    if (
      d.status === "confirmed" &&
      (!req ||
        req.status !== "confirmed" ||
        !(req.evidence || []).some((e) =>
          (e.quote || "").toLowerCase().includes((d.title || "").toLowerCase()),
        ))
    ) {
      d.status = "proposed";
    }
  }
  return analysis;
}

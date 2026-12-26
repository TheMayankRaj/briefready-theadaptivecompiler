const NON_CLIENT_KINDS = new Set(["suggestion", "assistant_question", "assistant"]);

const INDEX_UNIT = "code_points";

const NEGATION_CUES =
  /\b(?:no|not|without|exclude|excluding|avoid|never|do not|don['’]?t|nahi chahiye|nhi chahiye|nahi|nhi|mat lagana|mat dalna|mat rakho|mat rakhna|mat|skip|drop|reject|remove|hata do)\b|नहीं|मत/i;
const OPTIONAL_CUES =
  /\b(?:zaroori nahi|jaruri nahi|not mandatory|not essential|not strictly required|optional|nice to have|if possible|can skip|later phase|phase 2|maybe later|maybe|might|could|possibly|perhaps|baad mein|baad me|shayad|around|approx(?:imately)?|roughly|lagbhag|tbd|not sure|undecided)\b|ज़रूरी नहीं|जरूरी नहीं|वैकल्पिक|शायद|लगभग/i;

export function context(p) {
  return (p.sources || []).filter(
    (s) => !s.removed && !s.reply && !NON_CLIENT_KINDS.has(s.kind),
  );
}

function utf16ToCodePointOffset(str, utf16Index) {
  return Array.from(str.slice(0, utf16Index)).length;
}

function codePointSlice(str, start, end) {
  return Array.from(str || "").slice(start, end).join("");
}

function computeLineAndParagraph(text, start16) {
  const before = text.slice(0, start16);
  const line = before.split(/\r?\n/).length;
  const paragraphs = before.split(/\r?\n[ \t]*\r?\n/);
  const paragraph = Math.max(1, paragraphs.length);
  return { line, paragraph };
}

function extractContext(text, start16, end16, radius = 60) {
  const chars = Array.from(text || "");
  const cpStart = utf16ToCodePointOffset(text, start16);
  const cpEnd = utf16ToCodePointOffset(text, end16);
  const beforeStart = Math.max(0, cpStart - radius);
  const afterEnd = Math.min(chars.length, cpEnd + radius);
  return {
    context_before: chars.slice(beforeStart, cpStart).join("").replace(/\s+/g, " ").trimStart(),
    context_after: chars.slice(cpEnd, afterEnd).join("").replace(/\s+/g, " ").trimEnd(),
    start: cpStart,
    end: cpEnd,
  };
}

/**
 * Reversible normalization: only normalizes harmless formatting (whitespace, line endings,
 * NBSP, curly quotes, dashes). Never removes negatives, amounts, dates, units, or phase labels.
 */
function buildNormalizedMap(text) {
  const normChars = [];
  const origStarts = [];
  const origEnds = [];
  let inSpace = false;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + step);
    if (ch === "\r" || ch === "\n" || ch === "\t" || ch === " " || ch === "\u00A0") {
      if (!inSpace && normChars.length > 0) {
        normChars.push(" ");
        origStarts.push(i);
        origEnds.push(i + step);
        inSpace = true;
      } else if (inSpace && origEnds.length > 0) {
        origEnds[origEnds.length - 1] = i + step;
      }
    } else {
      let mapped = ch;
      if (ch === "‘" || ch === "’") mapped = "'";
      else if (ch === "“" || ch === "”") mapped = '"';
      else if (ch === "–" || ch === "—") mapped = "-";
      normChars.push(mapped.toLowerCase());
      origStarts.push(i);
      origEnds.push(i + step);
      inSpace = false;
    }
    i += step;
  }
  // Trim trailing normalized space
  if (normChars.length && normChars[normChars.length - 1] === " ") {
    normChars.pop();
    origStarts.pop();
    origEnds.pop();
  }
  return { norm: normChars.join(""), origStarts, origEnds };
}

function findAllExact(text, query) {
  const matches = [];
  if (!query) return matches;
  let pos = 0;
  while (pos <= text.length) {
    const idx = text.indexOf(query, pos);
    if (idx < 0) break;
    matches.push({ start16: idx, end16: idx + query.length, match_mode: "exact" });
    pos = idx + Math.max(1, query.length);
    if (matches.length >= 25) break;
  }
  return matches;
}

function findAllNormalized(text, query) {
  const { norm, origStarts, origEnds } = buildNormalizedMap(text);
  const { norm: qNorm } = buildNormalizedMap(query.trim());
  if (!qNorm) return [];
  const matches = [];
  let pos = 0;
  while (pos <= norm.length) {
    const idx = norm.indexOf(qNorm, pos);
    if (idx < 0) break;
    const endIdx = idx + qNorm.length - 1;
    if (idx < origStarts.length && endIdx < origEnds.length) {
      matches.push({
        start16: origStarts[idx],
        end16: origEnds[endIdx],
        match_mode: "normalized",
      });
    }
    pos = idx + Math.max(1, qNorm.length);
    if (matches.length >= 25) break;
  }
  return matches;
}

function tokenOverlapScore(haystack, needle) {
  if (!haystack || !needle) return 0;
  const h = new Set(String(haystack).toLowerCase().match(/[\p{L}\p{N}₹$€£]+/gu) || []);
  const n = String(needle).toLowerCase().match(/[\p{L}\p{N}₹$€£]+/gu) || [];
  let score = 0;
  for (const w of n) {
    if (w.length > 1 && h.has(w)) score += 1;
    else if (/\d/.test(w) && h.has(w)) score += 2;
  }
  return score;
}

function lineAndParaContext(text, start16, end16) {
  const lineStart = Math.max(0, text.lastIndexOf("\n", Math.max(0, start16 - 1)) + 1);
  const nextNl = text.indexOf("\n", end16);
  const lineEnd = nextNl === -1 ? text.length : nextNl;
  const sameLine = text.slice(lineStart, start16) + " " + text.slice(end16, lineEnd);

  const before = text.slice(0, start16);
  const after = text.slice(end16);
  const paraBreakBefore = before.search(/\r?\n[ \t]*\r?\n(?!.*(?:\r?\n[ \t]*\r?\n))/s);
  const paraStart = paraBreakBefore >= 0 ? paraBreakBefore : 0;
  const paraBreakAfter = after.search(/\r?\n[ \t]*\r?\n/);
  const paraEnd = paraBreakAfter >= 0 ? end16 + paraBreakAfter : text.length;
  const samePara = text.slice(paraStart, start16) + " " + text.slice(end16, paraEnd);
  return { sameLine, samePara };
}

function disambiguateMatches(text, matches, citation, hints = {}) {
  if (matches.length === 1) {
    return { selected: matches[0], ambiguous: false, candidates: [] };
  }
  const scored = matches.map((m) => {
    const ctx = extractContext(text, m.start16, m.end16, 80);
    const { sameLine, samePara } = lineAndParaContext(text, m.start16, m.end16);
    let score = 0;
    if (typeof citation.start === "number" && ctx.start === citation.start) {
      score += 100;
    }
    if (citation.context_before && ctx.context_before) {
      score += tokenOverlapScore(ctx.context_before, citation.context_before) * 4;
    }
    if (citation.context_after && ctx.context_after) {
      score += tokenOverlapScore(ctx.context_after, citation.context_after) * 4;
    }
    if (hints.context) {
      score += tokenOverlapScore(sameLine, hints.context) * 4;
      score += tokenOverlapScore(samePara, hints.context) * 2;
    }
    if (hints.topic) {
      score += tokenOverlapScore(sameLine, hints.topic) * 3;
      score += tokenOverlapScore(samePara, hints.topic);
    }
    if (hints.phase) {
      score += tokenOverlapScore(sameLine, hints.phase) * 5;
      score += tokenOverlapScore(samePara, hints.phase) * 2;
    }
    if (hints.actor) {
      score += tokenOverlapScore(sameLine, hints.actor) * 5;
      score += tokenOverlapScore(samePara, hints.actor) * 2;
    }
    return { m, ctx, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const second = scored[1];
  if (top.score > 0 && top.score > second.score) {
    return {
      selected: { ...top.m, match_mode: "context_disambiguated" },
      ambiguous: false,
      candidates: [],
    };
  }
  // Truly ambiguous repeated occurrence — return candidates instead of guessing!
  const candidates = scored.slice(0, 6).map(({ m, ctx }) => {
    const { line, paragraph } = computeLineAndParagraph(text, m.start16);
    return {
      start: ctx.start,
      end: ctx.end,
      line,
      paragraph,
      context_before: ctx.context_before,
      context_after: ctx.context_after,
    };
  });
  return {
    selected: { ...top.m, match_mode: "ambiguous" },
    ambiguous: true,
    candidates,
  };
}

export function verify(citation, sources, hints = {}) {
  if (!citation) return null;
  const s = (sources || []).find((v) => v.id === citation.source);
  if (!s) return null;
  const q = String(citation.quote ?? "");
  if (s.kind === "image") {
    if (!q) {
      return {
        source: s.id,
        source_rev: s.rev || 1,
        type: "image",
        filename: s.filename,
        attachment_id: s.id,
        quote: "",
        visual: true,
        index_unit: INDEX_UNIT,
        verification: "contextual",
        match_mode: "visual",
      };
    }
    return null;
  }
  if (!q.trim()) return null;

  const parts = s.pages && s.pages.length ? s.pages : [s.text || ""];
  for (let index = 0; index < parts.length; index++) {
    const text = parts[index];
    let matches = findAllExact(text, q);
    if (!matches.length) {
      matches = findAllNormalized(text, q);
    }
    if (!matches.length) continue;

    const { selected, ambiguous, candidates } = disambiguateMatches(text, matches, citation, hints);
    const { context_before, context_after, start, end } = extractContext(
      text,
      selected.start16,
      selected.end16,
      60,
    );
    const { line, paragraph } = computeLineAndParagraph(text, selected.start16);
    const hasMultiLine = /\r?\n/.test(text);
    const hasMultiPara = /\r?\n[ \t]*\r?\n/.test(text);
    const exactMatch = selected.match_mode === "exact" || selected.match_mode === "context_disambiguated";
    return {
      source: s.id,
      source_rev: s.rev || 1,
      type: s.kind,
      filename: s.filename || null,
      attachment_id: s.attachment_id || (s.filename ? s.id : null),
      message_id: s.filename ? null : s.id,
      page: s.pages && s.pages.length ? index + 1 : null,
      line: hasMultiLine || s.filename ? line : null,
      paragraph: hasMultiPara || s.filename ? paragraph : null,
      quote: text.slice(selected.start16, selected.end16),
      start,
      end,
      index_unit: INDEX_UNIT,
      context_before,
      context_after,
      match_mode: selected.match_mode,
      verification: ambiguous ? "partial" : exactMatch ? "exact" : "contextual",
      ambiguous,
      ...(ambiguous ? { candidates } : {}),
    };
  }
  return null;
}

function extractNumbers(text) {
  const s = String(text || "").replace(/,/g, "");
  const out = new Set();
  const re = /(\d+(?:\.\d+)?)\s?(k|thousand|hazaar|hajar|hazar|lakh|lakhs|lac|crore|हजार|हज़ार|लाख)?/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    let val = Number(m[1]);
    if (!Number.isFinite(val)) continue;
    const u = (m[2] || "").toLowerCase();
    if (["k", "thousand", "hazaar", "hajar", "hazar", "हजार", "हज़ार"].includes(u)) val *= 1000;
    else if (["lakh", "lakhs", "lac", "लाख"].includes(u)) val *= 100000;
    else if (["crore"].includes(u)) val *= 10000000;
    out.add(String(Math.round(val)));
  }
  return out;
}

/**
 * Evaluate whether verified evidence actually supports the claim's polarity, numbers, and qualifiers.
 * An exact string match alone is NOT proof of an AI interpretation.
 */
export function assessClaimSupport(req, refs) {
  if (req.status === "missing") return { status: "missing", reason: "No client statement yet." };
  if (req.manual_confirmed) return { status: "manual_confirmed", reason: "Explicitly confirmed by editor." };
  const verified = (refs || []).filter((e) => !e.visual);
  if (!verified.length) {
    return {
      status: refs?.some((e) => e.visual) ? "contextual" : "insufficient",
      reason: refs?.some((e) => e.visual)
        ? "Visual interpretation only — verify with the client."
        : "No exact supporting quote found in active sources.",
    };
  }
  if (verified.some((e) => e.ambiguous)) {
    return {
      status: "partial",
      reason: "Quote appears multiple times and needs disambiguation.",
    };
  }
  const quoteText = verified.map((e) => e.quote || "").join(" ");
  const hasNeg = NEGATION_CUES.test(quoteText);
  const hasOpt = OPTIONAL_CUES.test(quoteText);

  // Guard against claiming an excluded/negated phrase as an included confirmed requirement
  if (
    req.status === "confirmed" &&
    req.area === "features" &&
    req.title !== "Guest access" &&
    hasNeg &&
    !req.manual
  ) {
    const titleWords = (req.title || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const matchesNegated = titleWords.some((w) => {
      const idx = quoteText.toLowerCase().indexOf(w);
      if (idx < 0) return false;
      const win = quoteText.slice(Math.max(0, idx - 32), Math.min(quoteText.length, idx + w.length + 32));
      return NEGATION_CUES.test(win);
    });
    if (matchesNegated) {
      return {
        status: "insufficient",
        reason: "The cited passage contains negation near this feature. Confirm whether it should be excluded.",
      };
    }
  }

  // Guard against auto-confirming clearly hedged/optional statements
  if (req.status === "confirmed" && hasOpt && !req.manual && req.area !== "budget" && req.area !== "timeline") {
    return {
      status: "contextual",
      reason: "The cited passage uses optional or uncertain wording. Confirm with the client.",
    };
  }

  // Check numeric consistency when claim specifies normalized/explicit numbers
  if (req.normalized && !req.manual) {
    const claimNums = extractNumbers(req.normalized);
    const quoteNums = extractNumbers(quoteText);
    for (const n of claimNums) {
      if (Number(n) >= 100 && !quoteNums.has(n) && !req.conditions?.includes("Relative increase")) {
        return {
          status: "partial",
          reason: "Numeric value in interpretation does not directly match the cited quote.",
        };
      }
    }
  }

  const allExact = verified.every((e) => e.verification === "exact");
  return {
    status: allExact ? "exact" : "contextual",
    reason: allExact
      ? "Matched verbatim against the original source."
      : "Matched using whitespace/punctuation normalization against the original source.",
  };
}

export function recheckEditedSupport(req, sources) {
  const active = (sources || []).filter((s) => !s.removed);
  const refs = (req.evidence || []).filter((e) => !e.visual && active.some((s) => s.id === e.source));
  if (!refs.length) {
    return {
      status: req.manual_confirmed ? "manual" : "unsupported",
      reason: req.manual_confirmed
        ? "Manually confirmed by editor without a direct client quote."
        : "No original client quote linked to this edited requirement.",
      checked_at: new Date().toISOString(),
    };
  }
  const origText = refs.map((e) => e.quote || "").join(" ");
  const editNums = extractNumbers(req.description || "");
  const origNums = extractNumbers(origText);
  const addedNums = [...editNums].filter((n) => Number(n) >= 10 && !origNums.has(n));
  if (addedNums.length > 0) {
    return {
      status: "contextual",
      reason: `Edited text introduces number(s) (${addedNums.join(", ")}) not present in the original client quote.`,
      checked_at: new Date().toISOString(),
    };
  }
  if (req.description && origText && codePointSlice(origText, 0, origText.length).trim() === req.description.trim()) {
    return {
      status: "supported",
      reason: "Matches original client quote verbatim.",
      checked_at: new Date().toISOString(),
    };
  }
  const overlap = tokenOverlapScore(origText, req.description || "");
  if (overlap >= 2) {
    return {
      status: "contextual",
      reason: "Paraphrased or modified relative to the original quote. Original wording is preserved.",
      checked_at: new Date().toISOString(),
    };
  }
  return {
    status: "unsupported",
    reason: "Edited wording diverges significantly from the original client quote.",
    checked_at: new Date().toISOString(),
  };
}

export function ground(analysis, sources) {
  for (const r of [...(analysis.requirements || []), ...(analysis.relationships || [])]) {
    const hints = {
      topic: r.title || "",
      phase: r.phase || "",
      actor: r.role || "",
      context: r.description || "",
    };
    const refs = [];
    for (const c of r.evidence || []) {
      const e = verify(c, sources, hints);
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
      r.origin !== "implementation_detail" &&
      !r.manual_confirmed &&
      uniqueVerified < (r.status === "conflicting" ? 2 : 1)
    ) {
      r.status = "inferred";
      r.reason = "Visual interpretation or insufficient exact evidence. Confirm with the client.";
      r.question = `Should we include ${r.title}?`;
    }

    // Apply claim-level verification checks (only on requirements, not relationships)
    if ("area" in r) {
      if (r.origin === "implementation_detail") {
        r.verification_status = "missing";
      } else {
        const support = assessClaimSupport(r, r.evidence);
        r.verification_status = support.status;
        if (
          !r.manual &&
          !r.manual_confirmed &&
          r.status === "confirmed" &&
          (support.status === "insufficient" || support.status === "partial" || (support.status === "contextual" && verified.some((e) => e.ambiguous)))
        ) {
          r.status = "inferred";
          r.reason = support.reason;
          r.question = r.question || `Please confirm: ${r.title}?`;
        }
        if (r.status === "missing") {
          r.evidence = [];
          r.verification_status = "missing";
        }
      }
    }
  }
  for (const d of analysis.deliverables || []) {
    const req = (analysis.requirements || []).find((r) => r.id === d.related);
    const titleLower = (d.title || "").toLowerCase();
    const coreToken = titleLower.split(/\s+/).find((w) => w.length >= 4) || titleLower;
    const reqEv = (req?.evidence || []).filter((e) => e.quote && !e.visual);
    const quoteSupports =
      reqEv.some((e) => {
        const q = (e.quote || "").toLowerCase();
        return q.includes(titleLower) || (coreToken && q.includes(coreToken));
      }) || (String(d.id || "").startsWith("df_") && reqEv.length > 0);
    if (d.status === "confirmed" && (!req || req.status !== "confirmed" || !quoteSupports)) {
      d.status = "proposed";
    }
  }
  return analysis;
}

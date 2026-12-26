import { FEATURES, PATTERNS, VAGUE_SRC, guides } from "./analysis.js";
import { context } from "./evidence.js";
import { compose, series } from "./instruction.js";

export const BRIEF_VERSION = 3;

const SUPPORT = new Set([
  "inferred",
  "unclear",
  "missing",
  "conflicts",
  "pending",
  "questions",
  "request",
  "references",
]);

const TITLES = [
  ["title", "Project title"],
  ["instruction", "Final Project Instruction"],
  ["overview", "Project overview"],
  ["background", "Background"],
  ["objectives", "Project objectives"],
  ["audience", "Target audience"],
  ["scope", "Project scope"],
  ["functional", "Functional requirements"],
  ["features", "Features and functionality"],
  ["quality", "Quality requirements"],
  ["technical", "Technical requirements"],
  ["dependencies", "Dependencies"],
  ["constraints", "Constraints"],
  ["responsibilities", "Responsibilities"],
  ["budget", "Budget"],
  ["timeline", "Timeline"],
  ["deliverables", "Expected outcomes"],
  ["acceptance", "Acceptance criteria"],
  ["excluded", "Out of scope"],
  ["inferred", "Assumptions"],
  ["unclear", "Open details"],
  ["missing", "Missing information"],
  ["conflicts", "Unresolved conflicts"],
  ["pending", "Pending decisions"],
  ["questions", "Clarification questions"],
  ["request", "Original client request"],
  ["references", "Supporting evidence"],
];

const GENERIC = {
  overview: "We are defining the scope of this project. The details below reflect our current requirements.",
  budget: "We have yet to agree on a project budget.",
  timeline: "We have yet to agree on a delivery date.",
};

function sentence(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim().replace(/^[ ,;:]+|[ ,;:]+$/g, "");
  if (!text) return "";
  const ending = ".!?।".includes(text[text.length - 1]) ? "" : ".";
  return text[0].toUpperCase() + text.slice(1) + ending;
}

function clientVoice(raw) {
  let text = String(raw || "").trim();
  text = text.replace(/^(?:(?:hey|hi|hello|please|pls|plz|basically|so)\b[ ,!]+)+/i, "");
  text = text.replace(/\b(?:my|mine)\b/gi, "our");
  text = text.replace(/^i['’]?m\b/i, "we are");
  text = text.replace(/^i (?:have|run|own)\b/i, (m) => "we " + m.slice(2).toLowerCase());
  text = text.replace(/^(we .+?),\s*(?:i |we )?need (.+)$/i, "$1 and need $2");
  text = text.replace(/\b(?:asap|as soon as possible|quickly|jaldi)\b/gi, "");
  text = text.replace(/^(?:(?:i|we)\s+)?(?:wanna|want|need|would like|require|looking for)\s+(?:to\s+)?/i, "");
  text = text.replace(/^(?:pls |please )?(?:build|create|make|develop|design) (?:us |me )?/i, "");
  text = text.replace(
    /\b(?:very|really|super)\s+(?=modern|fast|simple|beautiful|affordable|easy|user.friendly|premium|scalable)/gi,
    "",
  );
  text = text.replace(/\bsite\b(?=\s+(?:for|with|where|that)\b|$)/gi, "website");
  text = text.replace(/\bsee menu\b/gi, "view the menu");
  text = text.replace(/\s*,?\s+with\b/gi, " with");
  text = text.replace(/\s+/g, " ").replace(/^[ ,.!]+|[ ,.!]+$/g, "");
  text = text.replace(/^a (?=[aeiou])/i, "an ");
  text = text.replace(/^an (?=[bcdfghjklmnpqrstvwxyz])/i, "a ");
  return text;
}

function objective(raw) {
  const clean = clientVoice(raw);
  if (!clean) return GENERIC.overview;
  if (/[\u0900-\u097f]/.test(clean)) return sentence(clean.replace(/मुझे/g, "हमें"));
  if (/^(?:our|the) .+ (?:is|are|will|must|should|needs?)\b/i.test(clean)) return sentence(clean);
  if (/^(a |an |the |our )/i.test(clean)) return sentence("We need " + clean);
  if (/^deliver /i.test(clean)) return sentence("We expect " + clean.slice(8) + " at handover");
  if (/^(?:(?:simple|modern|new|responsive) )?(?:website|mobile app|app|online store|portal|dashboard|logo|brochure|campaign)\b/i.test(clean)) {
    const article = "aeiou".includes(clean[0].toLowerCase()) ? "an " : "a ";
    return sentence("We need " + article + clean[0].toLowerCase() + clean.slice(1));
  }
  if (/^(generate|improve|grow|reduce|increase|promote|launch|reach|sell|restore|collect|support|provide|analyse|analyze|help|connect|manage|automate|offer|track|enable)\b/i.test(clean)) {
    return sentence("Our objective is to " + clean[0].toLowerCase() + clean.slice(1));
  }
  if (/^(we|our|the|this)\b/i.test(clean)) return sentence(clean);
  return sentence("Our project will focus on " + clean);
}

function localText(r) {
  let raw = String(r.description || "").trim();
  const area = r.area;
  if (area === "objectives") return objective(raw);
  if (area === "timeline") {
    raw = raw.replace(/^(?:the |our |my )?timeline\s*(?:is\b|:|·|=)?\s*/i, "");
    if (raw.toLowerCase() === "no deadline") return "We have no fixed deadline.";
    if (/^(?:i |we )?need it (?:in|within|by|before|on) /i.test(raw)) {
      raw = raw.replace(/^(?:i |we )?need it /i, "");
    }
    if (/^(?:within|by|before|in|after|on|no later than)\b/i.test(raw)) {
      return sentence("We need delivery " + raw[0].toLowerCase() + raw.slice(1));
    }
    if (/^\d+\s*(?:days?|weeks?|months?)$/i.test(raw)) {
      return sentence("Our delivery timeframe is " + raw);
    }
    if (/\b(?:launch|delivered|due|delivery|complete|deadline|finish)\b/i.test(raw)) {
      return sentence(raw.replace(/^I\b/, "We"));
    }
    const m = PATTERNS.timeline.exec(raw);
    if (m && /^(?:by|before|in) /i.test(m[0])) return sentence("We need delivery " + m[0]);
    if (m && raw.slice(0, m.index).trim().toLowerCase().endsWith("within")) {
      return sentence("We need delivery within " + m[0]);
    }
    return sentence("Our target delivery timeframe is " + (m ? m[0] : raw));
  }
  if (area === "budget") {
    raw = raw.replace(/^(?:(?:we|i) have a |our |my |the )?(?:project )?budget\s*(?:is |of |:|·|=)?\s*/i, "");
    if (/^(?:no budget limit|unlimited budget)$/i.test(raw)) {
      return "We have set no upper limit on the budget.";
    }
    if (/^(?:[₹$£€\d]|inr\b|rs\b|usd\b|up to|around|between|approximately|about)/i.test(raw)) {
      return sentence("Our budget is " + raw);
    }
    return sentence(raw);
  }
  if (area === "audience") {
    const m = /\b(?:target (?:audience|market)|audience|intended for|for)\b\s*(?:(?:is|are)\b\s*|[:·]\s*)?(.+)/i.exec(raw);
    if (m) {
      const group = m[1].split(/\s+with\s+|,\s*(?=budget|by |within )/i)[0];
      return sentence("This project is intended for " + group);
    }
    if (/के लिए|ke liye/i.test(raw)) return "";
    return sentence("This project is intended for " + raw);
  }
  if (area === "technical") {
    const terms = raw.match(new RegExp(PATTERNS.technical.source, "gi"));
    if (terms && !/\b(no|avoid|except|not|without)\b/i.test(raw)) {
      return sentence("We require " + series(terms));
    }
  }
  if (area === "scope") {
    if (/^(?:customers|users|staff) (?:should|need|must|can) /i.test(raw)) return sentence(clientVoice(raw));
    if (/^(?:we|i) (?:want|need|would like) to /i.test(raw)) return objective(raw);
    if (/^(?:we|our|users|customers|the|it|this|all|orders|staff)\b/i.test(raw)) return sentence(raw);
    if (/^(?:include|add|support|offer)\b/i.test(raw)) {
      return sentence("The scope should " + raw[0].toLowerCase() + raw.slice(1));
    }
    return objective(raw);
  }
  return sentence(raw);
}

function numbers(value) {
  return new Set(String(value || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
}

export function supported(text, evidence) {
  const tn = numbers(text);
  const en = numbers(evidence);
  for (const n of tn) if (!en.has(n)) return false;
  const patterns = [
    new RegExp(PATTERNS.technical.source, "gi"),
    /[$£€₹]|\b(?:usd|inr|eur|gbp|days?|weeks?|months?|hours?|lakh|crore)\b/gi,
  ];
  for (const pat of patterns) {
    const tSet = new Set((String(text || "").toLowerCase().match(pat)) || []);
    const eSet = new Set((String(evidence || "").toLowerCase().match(pat)) || []);
    for (const item of tSet) if (!eSet.has(item)) return false;
  }
  return FEATURES.every(([, pat]) => !pat.test(text) || pat.test(evidence));
}

export function preservesTerms(text, evidence) {
  const values = /[$₹€£]|\d+(?:\.\d+)?(?:\s*[kKmM]\b|%)?|\b(?:inr|usd|gbp|eur|lakh|crore|days?|weeks?|months?|hours?)\b/gi;
  const terms = (v) =>
    (String(v || "").replace(/,/g, "").match(values) || []).map((t) => t.toLowerCase().replace(/\s+/g, ""));
  if (JSON.stringify(terms(text)) !== JSON.stringify(terms(evidence))) return false;
  const qualifiers = [
    /\b(?:around|about|approximately|roughly|approx|estimated)\b/i,
    /\b(?:up to|no more than|at most|capped at|cannot exceed|maximum|max)\b/i,
    /\b(?:at least|minimum|min|no less than)\b/i,
    /\b(?:before|prior to)\b/i,
  ];
  return qualifiers.every((q) => q.test(evidence) === q.test(text));
}

function conflictIds(a) {
  const blocked = new Set();
  for (const e of a.relationships || []) {
    if (e.type === "conflict") {
      blocked.add(e.source);
      blocked.add(e.target);
    }
  }
  for (const conflict of a.requirements || []) {
    if (conflict.status !== "conflicting") continue;
    blocked.add(conflict.id);
    if (conflict.sides?.a?.id) blocked.add(conflict.sides.a.id);
    if (conflict.sides?.b?.id) blocked.add(conflict.sides.b.id);
    for (const aid of conflict.affected_ids || []) blocked.add(aid);
    for (const r of a.requirements || []) {
      if (r.status !== "confirmed" && r.status !== "excluded") continue;
      if (
        r.area === conflict.area &&
        (r.evidence || []).some((ev) =>
          (conflict.evidence || []).some((other) => ev.source === other.source && ev.quote === other.quote),
        )
      ) {
        blocked.add(r.id);
      }
    }
  }
  return blocked;
}

function sectionsFor(p) {
  const a = p.analysis;
  const lines = {};
  for (const [k] of TITLES) lines[k] = [];
  lines.title.push(p.title);

  const active = context(p);
  const original = active.filter((s) => s.kind === "message");
  lines.request = original.length
    ? original.map((s) => s.text)
    : active.filter((s) => s.filename).map((s) => s.text || s.filename || "");

  const labels = {};
  (p.sources || []).forEach((s, i) => {
    labels[s.id] =
      s.original_name ||
      s.filename ||
      `${s.kind ? s.kind[0].toUpperCase() + s.kind.slice(1) : "Source"} ${i + 1}`;
  });

  const facts = {};
  const blocked = conflictIds(a);
  const disputed = new Set();
  for (const r of a.requirements || []) {
    if (blocked.has(r.id)) {
      for (const ev of r.evidence || []) disputed.add(ev.quote);
    }
  }
  if (disputed.has(p.title)) lines.title = ["Project proposal"];

  for (const r of a.requirements || []) {
    if (r.status === "rejected") continue;
    if (r.area === "objectives" && disputed.has(r.description)) continue;
    if ((r.status === "confirmed" || r.status === "excluded") && !blocked.has(r.id)) {
      facts[r.id] = r;
    } else if (["unclear", "missing", "inferred"].includes(r.status)) {
      lines[r.status].push(`${r.title} — ${r.description}`);
      lines.pending.push(r.title);
    } else if (r.status === "conflicting") {
      const kind = r.conflict_kind === "possible_dependency" ? "Possible dependency" : "Verified contradiction";
      lines.conflicts.push(`${kind}: ${r.title} — ${r.incompatibility || r.description}`);
      lines.pending.push(`Conflict · ${r.title} — ${r.description}`);
    }
    if (r.status === "missing") continue;
    if (r.manual_confirmed && !(r.evidence || []).length) {
      lines.references.push(`${r.title} · Manual confirmation (no client quote)`);
    }
    for (const e of r.evidence || []) {
      let label = labels[e.source] || "Source";
      if (e.page) label += ` p. ${e.page}`;
      if (e.paragraph) label += ` para ${e.paragraph}`;
      if (e.line) label += ` line ${e.line}`;
      if (e.verification && e.verification !== "exact") label += ` (${e.verification})`;
      const quote = e.visual ? "Visual interpretation" : `“${e.quote}”`;
      lines.references.push(`${r.title} · ${label} · ${quote}`);
    }
  }
  lines.questions = (p.questions || []).filter((q) => q.status === "open").map((q) => q.text);

  const local = a.engine === "Local rules";
  if (p.title === a.title) {
    const confirmedText = Object.values(facts)
      .filter((r) => r.status === "confirmed")
      .flatMap((r) => (r.evidence || []).map((e) => e.quote))
      .join(" ");
    const domainKeys = Object.keys(guides(confirmedText));
    if (
      !confirmedText ||
      !supported(p.title, confirmedText) ||
      (local && !domainKeys.includes((a.domain || "").split(", ")[0]))
    ) {
      lines.title = ["Project proposal"];
    }
  }
  if (
    local &&
    p.title === a.title &&
    (a.requirements || []).some((r) => (r.description || "").slice(0, 54) === p.title)
  ) {
    const d = (p.deliverables || []).find((x) => x.status === "confirmed" && x.related in facts);
    let named = d ? d.title : "";
    if (
      named.toLowerCase() === "site" ||
      (!named && Object.values(facts).some((r) => /\bsite\b/i.test(r.description || "")))
    ) {
      named = "website";
    }
    lines.title = [named ? `${named[0].toUpperCase() + named.slice(1)} proposal` : "Project proposal"];
  }

  let features = [];
  const excluded = [];
  const confirmedFeatureTitles = new Set(
    Object.values(facts)
      .filter((r) => r.area === "features" && r.status === "confirmed")
      .map((r) => r.title.toLowerCase()),
  );
  const excludedFeatureTitles = new Set(
    Object.values(facts)
      .filter((r) => r.area === "features" && r.status === "excluded")
      .map((r) => r.title.toLowerCase()),
  );
  const hasScopeQualifier = (r) =>
    Boolean(
      r.phase ||
        r.role ||
        (r.conditions && !/^(?:exclusive constraint|optional)/i.test(r.conditions)) ||
        (confirmedFeatureTitles.has(r.title.toLowerCase()) &&
          excludedFeatureTitles.has(r.title.toLowerCase())),
    );
  for (const r of Object.values(facts)) {
    let part = r.area;
    if (r.status === "excluded") {
      if (local && !r.manual && part === "features" && !hasScopeQualifier(r)) {
        excluded.push(r.title.toLowerCase());
      } else {
        lines.excluded.push(sentence(r.description));
      }
      continue;
    }
    if (local && !r.manual && part === "features") {
      const name = r.title.toLowerCase();
      if (
        ["instagram campaign", "lead generation", "language support", "feedback analysis"].includes(name) &&
        Object.values(facts).some((other) => other.area === "objectives" && other.description === r.description)
      ) {
        continue;
      }
      if (
        hasScopeQualifier(r) ||
        ["language support", "data source", "output format", "instagram campaign"].includes(name)
      ) {
        lines.features.push(sentence(r.description));
      } else {
        features.push(name);
      }
      continue;
    }
    if (local && !r.manual && part === "objectives") {
      let raw = r.description || "";
      const others = Object.values(facts).filter((x) => x.area === "features" && x.description === raw);
      if (others.length && /\b(?:website|site|app|portal|platform|store)\b/i.test(raw)) {
        const parts = raw.split(/\s+(?:with|including|that includes)\s+/i);
        if (parts.length >= 2) {
          let remainder = parts.slice(1).join(" ");
          for (const [, pat] of FEATURES) remainder = remainder.replace(new RegExp(pat.source, "gi"), "");
          remainder = remainder.replace(new RegExp(VAGUE_SRC, "gi"), "");
          remainder = remainder.replace(/\b(and|a|an|the|or)\b|[ ,&]/gi, "");
          if (!remainder) raw = parts[0];
        }
      }
      lines.overview.push(objective(raw.replace(/[ ,]+$/, "")));
      continue;
    }
    if (local && !r.manual && part === "scope" && /^deliver /i.test(r.description || "")) {
      lines.deliverables.push(objective(r.description));
      continue;
    }
    if (
      local &&
      part === "scope" &&
      /^(?:wanna|(?:(?:we|i) )?(?:want|would like) to) launch /i.test(r.description || "")
    ) {
      const target = r.description.split(/\blaunch /i).slice(1).join("launch ");
      lines.timeline.push(sentence("We aim to launch " + target));
      continue;
    }
    if (local && part === "scope" && /^our (customers|users|audience) (are|is) /i.test(r.description || "")) {
      part = "audience";
    }
    if (local && part === "scope" && /^(?:we|i) (?:want|need|would like) to /i.test(r.description || "")) {
      part = "objectives";
    }
    const prose = local ? localText(r) : sentence(r.description);
    if (prose) {
      if (!lines[part]) lines[part] = [];
      lines[part].push(prose);
    }
  }

  if (features.length) {
    const actions = {
      "online ordering": "place orders online",
      "product catalogue": "browse the product catalogue",
      "online payment": "pay online",
      "user login": "sign in",
      "account registration": "create an account",
      "shopping cart": "add products to a shopping cart",
      checkout: "complete checkout",
      "guest access": "use the service without creating an account",
      bookings: "make a booking",
      search: "search",
      delivery: "request delivery",
      "contact form": "submit enquiries through the contact form",
      "whatsapp integration": "reach the business via WhatsApp",
    };
    features = [...new Set(features)];
    if (features.includes("online ordering") && features.includes("product catalogue")) {
      features = features.filter((f) => f !== "product catalogue");
      features.unshift("product catalogue");
    }
    const verbs = features.filter((k) => actions[k]).map((k) => actions[k]);
    if (verbs.length) lines.features.push(sentence("Users should be able to " + series(verbs)));
    let extra = features.filter((k) => !actions[k]);
    if (extra.includes("mobile support")) {
      lines.features.push("The design should adapt to mobile screens.");
      extra = extra.filter((k) => k !== "mobile support");
    }
    if (extra.length) lines.features.push(sentence("The scope includes " + series(extra)));
  }

  if (excluded.length) {
    lines.excluded.push(sentence(`We have excluded ${series(excluded)} from the scope`));
  }
  if (!lines.overview.length && lines.objectives.length) {
    lines.overview.push(lines.objectives.shift());
  }
  if (!lines.overview.length) lines.overview.push(GENERIC.overview);

  for (const key of ["budget", "timeline"]) {
    if (!lines[key].length && key in (a.areas || {})) {
      const urgent =
        key === "timeline" &&
        local &&
        (a.requirements || []).some(
          (r) =>
            r.area === "timeline" &&
            r.status === "unclear" &&
            /^(?:asap|as soon as possible|quickly|soon|jaldi|जल्दी)$/i.test(r.title || ""),
        );
      lines[key].push(
        urgent
          ? "We would like the project completed as soon as possible. The delivery date remains open."
          : GENERIC[key],
      );
    }
  }

  const deliverables = (p.deliverables || []).filter(
    (d) =>
      d.status === "confirmed" &&
      !blocked.has(d.related) &&
      (d.manual || (d.related in facts && facts[d.related].status === "confirmed")),
  );
  for (const d of deliverables) {
    if (lines.deliverables.some((line) => line.toLowerCase().includes(d.title.toLowerCase()))) {
      continue;
    }
    if (local && !d.manual && lines.overview.some((line) => line.toLowerCase().includes(d.title.toLowerCase()))) {
      continue;
    }
    const name = String(d.title || "").trim();
    if (!name) continue;
    const article = /^(?:the|our|an?) /i.test(name)
      ? ""
      : "aeiou".includes(name[0].toLowerCase())
        ? "an "
        : "a ";
    lines.deliverables.push(sentence(`We expect ${article}${name} at handover`));
    if (
      d.manual &&
      d.description &&
      !Object.values(facts).some((r) => r.description === d.description)
    ) {
      lines.deliverables.push(sentence(d.description));
    }
  }

  lines.instruction = [compose(lines, a.requirements, facts, deliverables)];
  return lines;
}

export function buildBrief(p) {
  const lines = sectionsFor(p);
  const old = {};
  for (const s of p.brief || []) old[s.id] = s;
  p.brief = [];
  for (const [key, title] of TITLES) {
    const supporting = SUPPORT.has(key);
    const uniqueLines = [...new Set((lines[key] || []).filter(Boolean))];
    const generated = uniqueLines.join(supporting ? "\n" : "\n\n");
    const item = old[key] ? { ...old[key] } : {};
    if (item.manual) {
      if (item.generated !== generated) {
        item.changed = true;
        if (!item.previous) item.previous = item.text;
      }
      item.generated = generated;
      item.supporting = supporting;
    } else if (generated) {
      Object.assign(item, {
        id: key,
        title,
        text: generated,
        generated,
        manual: false,
        changed: false,
        supporting,
      });
    } else {
      continue;
    }
    p.brief.push(item);
  }
  p.brief_version = BRIEF_VERSION;
}

const NEGATION_TOKENS = /\b(?:no|not|never|without|exclude[sd]?|excluding|do not|don't|avoid|prohibit(?:ed)?|nahi|mat)\b|नहीं|मत/gi;

export function checkRewriteSafety(original, candidate, sectionId = "") {
  const orig = String(original || "").trim();
  const cand = String(candidate || "").trim();
  if (!cand) return { ok: false, reason: "Rewrite returned empty text; original kept." };
  const figures = (txt) => (String(txt || "").replace(/,/g, "").match(/[₹€£$]?\d+(?:\.\d+)?%?/g) || []).sort();
  if (JSON.stringify(figures(cand)) !== JSON.stringify(figures(orig))) {
    return { ok: false, reason: "Rewrite changed numbers, prices, or percentages; original kept." };
  }
  const origNegs = (orig.match(NEGATION_TOKENS) || []).length;
  const candNegs = (cand.match(NEGATION_TOKENS) || []).length;
  if (origNegs > 0 && candNegs === 0) {
    return { ok: false, reason: "Rewrite dropped a negative condition or exclusion; original kept." };
  }
  if (sectionId === "excluded" && origNegs > 0 && candNegs < origNegs) {
    return { ok: false, reason: "Rewrite omitted an exclusion wording; original kept." };
  }
  if (!supported(cand, orig)) {
    return { ok: false, reason: "Rewrite introduced terms, currencies, or scope not in the original; original kept." };
  }
  if ((sectionId === "budget" || sectionId === "timeline") && !preservesTerms(cand, orig)) {
    return { ok: false, reason: "Rewrite changed a budget or timeline qualifier; original kept." };
  }
  return { ok: true, reason: "" };
}

export function checkBrief(p) {
  const a = p.analysis || { requirements: [], relationships: [] };
  const reqs = a.requirements || [];
  const deliverables = p.deliverables || [];
  const issues = [];

  // 1. Unresolved conflicts
  for (const r of reqs.filter((x) => x.status === "conflicting")) {
    issues.push({
      id: `conflict_${r.id}`,
      severity: "high",
      kind: "unresolved_conflict",
      title: `Unresolved conflict: ${r.title}`,
      detail: r.incompatibility || r.reason || "Resolve before finalizing the brief.",
      target_tab: "review",
      target_filter: "conflicting",
      target_id: r.id,
    });
  }

  // 2. Unsupported confirmations
  for (const r of reqs) {
    if (r.status !== "confirmed") continue;
    const unsupportedEdit = r.edit_support && r.edit_support.status === "unsupported";
    const missingProof = !(r.evidence || []).length && !r.manual_confirmed;
    if (unsupportedEdit || missingProof) {
      issues.push({
        id: `unsup_${r.id}`,
        severity: "high",
        kind: "unsupported_confirmation",
        title: `Unsupported confirmation: ${r.title}`,
        detail: unsupportedEdit
          ? r.edit_support.reason
          : "Marked confirmed without linked source evidence or explicit manual confirmation.",
        target_tab: "review",
        target_filter: "confirmed",
        target_id: r.id,
      });
    }
  }

  // 3. Missing critical information
  const criticalAreas = new Set(["objectives", "scope", "budget", "timeline", "deliverables", "responsibilities"]);
  for (const r of reqs.filter((x) => x.status === "missing" && criticalAreas.has(x.area))) {
    issues.push({
      id: `miss_${r.id}`,
      severity: r.area === "objectives" || r.area === "scope" ? "high" : "medium",
      kind: "missing_critical",
      title: `Missing: ${r.title}`,
      detail: r.question || r.reason || "Client confirmation is still missing.",
      target_tab: "review",
      target_filter: "missing",
      target_id: r.id,
    });
  }

  // 4. Incomplete acceptance criteria
  const accMissing = reqs.some((r) => r.area === "acceptance" && ["missing", "unclear"].includes(r.status));
  if (accMissing) {
    issues.push({
      id: "acc_incomplete",
      severity: "medium",
      kind: "incomplete_acceptance",
      title: "Incomplete acceptance criteria",
      detail: "Acceptance criteria or success measures are still missing or unclear.",
      target_tab: "review",
      target_filter: reqs.some((r) => r.area === "acceptance" && r.status === "unclear") ? "unclear" : "missing",
    });
  }

  // 5. Pending decisions (unclear, assumptions, pending reply changes)
  const pendingReqs = reqs.filter((r) => r.status === "unclear" || r.status === "inferred");
  if (pendingReqs.length) {
    issues.push({
      id: "pending_reqs",
      severity: "medium",
      kind: "pending_decision",
      title: `${pendingReqs.length} pending decision(s) or assumption(s)`,
      detail: pendingReqs.slice(0, 4).map((r) => r.title).join(", ") + (pendingReqs.length > 4 ? "…" : ""),
      target_tab: "clarify",
    });
  }
  const pendingChanges = (p.changes || []).filter((c) => c.decision === "pending");
  if (pendingChanges.length) {
    issues.push({
      id: "pending_changes",
      severity: "high",
      kind: "pending_decision",
      title: `${pendingChanges.length} unreviewed client reply proposal(s)`,
      detail: "Accept or reject pending proposals in Client clarification before finalizing.",
      target_tab: "clarify",
    });
  }

  // 6. Stale brief sections (manual edit disagrees with updated generated draft)
  for (const s of p.brief || []) {
    if (s.changed) {
      issues.push({
        id: `stale_${s.id}`,
        severity: "high",
        kind: "stale_section",
        title: `Out-of-sync section: ${s.title}`,
        detail: "This manual edit differs from the latest project details. Compare and choose Keep mine, Use updated version, or Merge.",
        target_tab: "brief",
        target_section: s.id,
      });
    }
  }

  // 7. Inconsistent or duplicate deliverables
  const seenDeliv = new Set();
  for (const d of deliverables) {
    const key = String(d.title || "").trim().toLowerCase();
    if (seenDeliv.has(key)) {
      issues.push({
        id: `dup_d_${d.id}`,
        severity: "low",
        kind: "inconsistent_deliverable",
        title: `Duplicate deliverable: ${d.title}`,
        detail: "Remove or merge duplicate checklist items.",
        target_tab: "brief",
        target_pane: "checklist",
        target_id: d.id,
      });
    }
    seenDeliv.add(key);
    if (d.related) {
      const linked = reqs.find((r) => r.id === d.related);
      if (!linked || linked.status === "rejected" || linked.status === "excluded") {
        issues.push({
          id: `stale_d_${d.id}`,
          severity: "medium",
          kind: "inconsistent_deliverable",
          title: `Check deliverable: ${d.title}`,
          detail: !linked
            ? "Linked requirement no longer exists."
            : `Linked requirement “${linked.title}” is ${linked.status}.`,
          target_tab: "brief",
          target_pane: "checklist",
          target_id: d.id,
        });
      }
    }
  }

  const highCount = issues.filter((i) => i.severity === "high").length;
  const draft = issues.length > 0;
  const summary = !draft
    ? "No issues detected. The brief, instructions, and deliverables are consistent and ready to export."
    : `${issues.length} issue(s) found (${highCount} high priority). You can still export this brief as a clearly marked Draft.`;

  return { draft, ready: !draft, issue_count: issues.length, high_count: highCount, summary, issues };
}

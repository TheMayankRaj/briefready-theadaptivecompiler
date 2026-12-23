import { GAPS, analyse, analyseHybrid, memory, offline } from "./analysis.js";
import { context, verify } from "./evidence.js";
import {
  analyseWithGemini,
  assistantWithGemini,
  canTryGemini,
  proposeWithGemini,
} from "./gemini.js";
import { buildBrief } from "./proposal.js";
import { Problem, findById, now, uid, validateString } from "./store.js";

const PRIORITIES = { high: 0, medium: 1, low: 2 };

export function refresh(p) {
  const [mem, hints] = memory(p);
  p.memory = mem;
  p.hints = hints;
}

export function addMessage(p, text, kind = "message", meta = {}) {
  validateString(text, 20000);
  const used = (p.sources || [])
    .filter((v) => !v.removed)
    .reduce((acc, v) => acc + (v.text || "").length, 0);
  if (used + text.length > 160000) {
    throw new Problem("Project text limit reached.");
  }
  const s = { id: uid(), kind, text, at: now(), ...meta };
  p.sources.push(s);
  if (!s.reply && !["suggestion", "approval", "editor decision", "interpretation"].includes(kind)) {
    p.dirty = true;
    refresh(p);
  }
  return s;
}

function addHistory(p, oldReq, newReq, reason, action) {
  p.history.unshift({
    id: uid(),
    requirement: newReq.id,
    before: oldReq ? structuredClone(oldReq) : null,
    after: structuredClone(newReq),
    at: now(),
    reason,
    type: action,
    source: newReq.evidence || [],
  });
}

function applyAnalysis(p, a) {
  if (p.title === "Untitled project") {
    p.title = a.title.slice(0, 100);
  }
  const prev = {};
  for (const r of (p.analysis && p.analysis.requirements) || []) prev[r.id] = r;

  const aliases = {};
  const activeIds = new Set((p.sources || []).filter((s) => !s.removed).map((s) => s.id));
  const ctx = context(p);

  for (const old of Object.values(prev)) {
    if (!old.manual || (old.evidence || []).some((e) => !activeIds.has(e.source))) continue;
    const refs = new Set((old.evidence || []).map((e) => e.source));
    for (const s of ctx) {
      if (s.origin && refs.has(s.origin)) refs.add(s.id);
    }
    const duplicateIds = new Set();
    for (const r of a.requirements) {
      if (
        r.id === old.id ||
        (r.area === old.area &&
          r.status !== "conflicting" &&
          ((r.title === old.title && r.status === "missing") ||
            ((r.evidence || []).some((e) => refs.has(e.source)) &&
              (r.title === old.title || ["timeline", "budget", "audience", "scope"].includes(r.area)))))
      ) {
        aliases[r.id] = old.id;
        duplicateIds.add(r.id);
      }
    }
    a.requirements = [...a.requirements.filter((r) => !duplicateIds.has(r.id)), old];
  }

  for (const group of [...(a.perspectives || []), ...(a.paragraphs || [])]) {
    group.related = (group.related || []).map((x) => aliases[x] || x);
  }
  for (const d of a.deliverables || []) {
    d.related = aliases[d.related] || d.related;
  }
  for (const edge of a.relationships || []) {
    edge.source = aliases[edge.source] || edge.source;
    edge.target = aliases[edge.target] || edge.target;
  }
  a.relationships = (a.relationships || []).filter((e) => e.source !== e.target);

  for (const r of a.requirements) {
    const old = prev[r.id];
    if (old && JSON.stringify(old) !== JSON.stringify(r)) {
      addHistory(p, old, r, "New analysis", "analysis");
    }
  }

  const incomingOutputs = a.deliverables || [];
  delete a.deliverables;
  p.analysis = a;
  p.dirty = false;

  const previous = {};
  for (const d of p.deliverables || []) previous[d.id] = d;
  const hidden = new Set(p.hidden_outputs || []);
  p.deliverables = incomingOutputs
    .filter((d) => !hidden.has(d.id))
    .map((d) => previous[d.id] || { ...d, done: false });
  for (const [key, d] of Object.entries(previous)) {
    if (d.manual && !p.deliverables.some((x) => x.id === key)) {
      if (!a.requirements.some((r) => r.id === d.related)) d.related = "";
      p.deliverables.push(d);
    }
  }
  recompute(p);
}

export function projectAnalysis(p) {
  applyAnalysis(p, analyse(p));
}

export async function projectAnalysisHybrid(p) {
  const a = await analyseHybrid(p, { canTryGemini, analyseWithGemini });
  applyAnalysis(p, a);
}

export function recompute(p) {
  const a = p.analysis;
  const reqs = a.requirements || [];
  const nodes = new Set(
    [...reqs, ...(p.deliverables || [])].filter((r) => r.status !== "rejected").map((r) => r.id),
  );
  a.relationships = (a.relationships || []).filter((e) => nodes.has(e.source) && nodes.has(e.target));
  for (const d of p.deliverables || []) {
    if (
      nodes.has(d.related) &&
      !a.relationships.some((e) => e.target === d.id && e.source === d.related)
    ) {
      a.relationships.push({
        source: d.related,
        target: d.id,
        type: "delivery",
        reason: "This checklist item is linked to the requirement. Changes may affect delivery.",
        status: "inferred",
        evidence: [],
      });
    }
  }

  const asked = {};
  for (const q of p.questions || []) asked[q.related] = q;
  const questions = [];
  for (const r of reqs) {
    if (["missing", "unclear", "conflicting", "inferred"].includes(r.status)) {
      const base = r.question || `Could you clarify ${r.title}?`;
      const q = asked[r.id] ? { ...asked[r.id] } : { id: uid(), related: r.id, text: base, status: "open" };
      q.priority = r.priority;
      q.reason = r.reason || r.impact || r.description;
      q.original = base;
      if (q.resolved) {
        q.status = "open";
        q.resolved = false;
      }
      questions.push(q);
    } else if (asked[r.id] && (r.status === "confirmed" || r.status === "excluded")) {
      questions.push({ ...asked[r.id], status: "answered", resolved: true });
    }
  }
  p.questions = questions.sort((x, y) => (PRIORITIES[x.priority] ?? 2) - (PRIORITIES[y.priority] ?? 2));

  const areas = {};
  for (const r of reqs) {
    if (r.status === "rejected") continue;
    const value =
      r.status === "missing"
        ? "missing"
        : r.status === "confirmed" || r.status === "excluded"
          ? "defined"
          : "unclear";
    const key = r.area;
    if (!(key in areas) || value === "missing" || (value === "unclear" && areas[key] === "defined")) {
      areas[key] = value;
    }
  }
  if ((p.deliverables || []).length && !("deliverables" in areas)) {
    areas.deliverables = p.deliverables.every((d) => d.status === "confirmed") ? "defined" : "unclear";
  }
  a.areas = areas;
  const areaVals = Object.values(areas);
  a.score = Math.round((100 * areaVals.filter((v) => v === "defined").length) / Math.max(areaVals.length, 1));
  refresh(p);
  buildBrief(p);
}

export function proposals(p, sources) {
  if (!sources.length) {
    throw new Problem("Add a client reply or attach a file.");
  }
  const reqs = p.analysis.requirements || [];
  const openReq = reqs.filter((r) => ["missing", "unclear", "conflicting", "inferred"].includes(r.status));
  const changes = [];
  for (const r of offline(sources, false).requirements) {
    if (r.status === "conflicting" || !r.evidence?.length) continue;
    const matches = [...openReq, ...reqs].filter((x) => x.area === r.area);
    let related = matches.find((x) => x.title === r.title) || null;
    if (!related && matches.length && !["features", "scope", "quality"].includes(r.area)) {
      related = matches[0];
    }
    changes.push({
      related: related ? related.id : "",
      title: r.title,
      area: r.area,
      description: r.description,
      status: r.status,
      reason: `The client supplied a new detail about ${r.area}.`,
      impact: (GAPS[r.area] || ["", "", "Review scope, dependencies and delivery effort."])[2],
      evidence: r.evidence[0],
    });
  }
  if (!changes.length) {
    throw new Problem("No supported changes found. Add more detail.");
  }
  commitProposals(p, sources, changes, reqs);
}

function commitProposals(p, sources, changes, reqs) {
  for (const c of changes) {
    const e = verify(c.evidence, sources);
    if (!e) {
      throw new Problem("A reply quotation could not be verified. Please retry.");
    }
    if (e.visual) c.status = "inferred";
    const old = c.related ? findById(reqs, c.related) : null;
    c.evidence = e;
    c.id = uid();
    c.before = old ? structuredClone(old) : null;
    c.decision = "pending";
    p.changes.push(c);
  }
  for (const s of sources) s.submitted = true;
}

export async function proposalsHybrid(p, sources) {
  if (!sources.length) {
    throw new Problem("Add a client reply or attach a file.");
  }
  const reqs = p.analysis.requirements || [];
  if (canTryGemini(p)) {
    const aiResult = await proposeWithGemini(sources, reqs, p.questions || [], p.title);
    if (aiResult.ok && aiResult.changes.length) {
      const validChanges = [];
      for (const c of aiResult.changes) {
        const e = verify(c.evidence, sources);
        if (!e) continue;
        const relatedExists = c.related && reqs.some((r) => r.id === c.related);
        validChanges.push({
          ...c,
          related: relatedExists ? c.related : "",
          evidence: e,
        });
      }
      if (validChanges.length) {
        commitProposals(p, sources, validChanges, reqs);
        return;
      }
    }
  }
  proposals(p, sources);
}

export function decide(p, c, approve, data = {}) {
  if (c.decision !== "pending") {
    throw new Problem("Already reviewed.");
  }
  if (!approve) {
    c.decision = "rejected";
    return;
  }
  const reqs = p.analysis.requirements || [];
  const old = c.related ? findById(reqs, c.related) : null;
  if (JSON.stringify(old) !== JSON.stringify(c.before)) {
    throw new Problem("The requirement changed. Reject this proposal and submit the reply again.");
  }
  const text = validateString(data.description !== undefined ? data.description : c.description);
  const evidence = c.evidence;
  const source = findById(p.sources, evidence.source);
  if (!evidence.visual) {
    addMessage(p, evidence.quote, "approval", {
      origin: source.id,
      attachment_id: evidence.attachment_id || null,
    });
  } else {
    addMessage(p, text, "interpretation", { origin: source.id });
  }
  const newReq = {
    id: old ? old.id : "r" + uid(),
    area: c.area,
    title: c.title,
    description: text,
    evidence: [evidence],
    status: c.status,
    reason: c.reason,
    impact: c.impact,
    priority: "high",
    question: "",
    manual: true,
  };
  if (text !== c.description) {
    const note = addMessage(p, text, "editor decision");
    const verifiedNote = verify({ source: note.id, quote: text }, [note]);
    if (verifiedNote) newReq.evidence.push(verifiedNote);
  }
  addHistory(p, old, newReq, c.reason, "approval");
  if (old) {
    Object.assign(old, newReq);
  } else {
    reqs.push(newReq);
  }
  for (const role of p.analysis.perspectives || []) {
    if ((role.related || []).includes(newReq.id)) {
      role.finding = newReq.description;
    }
  }
  for (const edge of p.analysis.relationships || []) {
    if (edge.source === newReq.id || edge.target === newReq.id) {
      edge.status = "inferred";
      edge.evidence = [];
      edge.reason = `Review this connection in light of the approved ${newReq.area} change. It may affect delivery.`;
    }
  }
  c.decision = "approved";
  c.applied = text;
  if (c.area === "deliverables") {
    p.deliverables.push({
      id: "d" + uid(),
      title: c.title,
      description: text,
      related: newReq.id,
      status: c.status === "confirmed" ? "confirmed" : "proposed",
      manual: true,
      done: false,
    });
  }
  recompute(p);
}

export function editRequirement(p, r, data = {}) {
  const old = structuredClone(r);
  let action = "edit";
  if (data.restore) {
    const entry = findById(p.history, data.restore);
    if (entry.requirement !== r.id || !entry.before) {
      throw new Problem("No earlier version.");
    }
    for (const k of Object.keys(r)) delete r[k];
    Object.assign(r, structuredClone(entry.before));
    action = "restore";
  } else {
    for (const key of ["title", "description"]) {
      if (key in data) {
        r[key] = validateString(data[key], key === "title" ? 180 : 4000);
      }
    }
    if ("status" in data) {
      if (r.status !== "inferred" || !["confirmed", "inferred", "rejected"].includes(data.status)) {
        throw new Problem("Invalid assumption status.");
      }
      r.status = data.status;
      if (r.status === "inferred") r.kept = true;
    }
    if ((r.status === "confirmed" || r.status === "excluded") && JSON.stringify(r) !== JSON.stringify(old)) {
      const source = addMessage(p, `${r.title} — ${r.description}`, "editor decision");
      const ev = verify({ source: source.id, quote: source.text }, [source]);
      if (ev) r.evidence.push(ev);
    }
    r.manual = true;
  }
  addHistory(p, old, r, validateString(data.reason || "Updated in review", 500), action);
  recompute(p);
}

export function helper(p, text) {
  const a = p.analysis || { requirements: [], relationships: [] };
  if (!p.analysis) {
    const hintText = (p.hints || []).map((x) => x.text).join(" ");
    return `Add your request and run Analyse Project to see open decisions. ${hintText}`.trim();
  }
  if (/depend|impact|change|deadline|deliver/i.test(text)) {
    const names = {};
    for (const x of [...(a.requirements || []), ...(p.deliverables || [])]) {
      names[x.id] = x.title;
    }
    const lines = (a.relationships || [])
      .slice(0, 10)
      .map((e) => `${names[e.source] || e.source} to ${names[e.target] || e.target} · ${e.reason}`);
    return (
      lines.join("\n") ||
      "No dependencies have been identified. Check scope and delivery dates with the client."
    );
  }
  if (text.toLowerCase().includes("overview")) {
    return `Start with the intended outcome for ${p.title}. Add who benefits and how success will be measured. Keep estimates and open questions separate.`;
  }
  const open = (a.requirements || [])
    .filter((r) => ["unclear", "missing", "conflicting", "inferred"].includes(r.status))
    .map((r) => `${r.title} — ${r.question || r.reason || r.description}`);
  return open.join("\n") || "No open decisions are recorded. Review the brief with the client.";
}

export async function helperHybrid(p, text, tab) {
  if (canTryGemini(p)) {
    const aiResult = await assistantWithGemini(p, text, tab);
    if (aiResult.ok) return aiResult.text;
  }
  return helper(p, text);
}

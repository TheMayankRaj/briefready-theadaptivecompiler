import { GAPS, analyse, analyseHybrid, computeReadiness, memory, offline } from "./analysis.js";
import { context, recheckEditedSupport, verify } from "./evidence.js";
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
  const s = {
    id: uid(),
    kind,
    text,
    at: now(),
    rev: 1,
    versions: [],
    ...meta,
  };
  p.sources.push(s);
  if (
    !s.reply &&
    !["suggestion", "assistant_question", "assistant", "approval", "editor decision", "interpretation"].includes(kind)
  ) {
    p.dirty = true;
    refresh(p);
  }
  return s;
}

function computeAffectedIds(p, reqId) {
  const affected = new Set([reqId]);
  const a = p.analysis || {};
  for (const edge of a.relationships || []) {
    if (edge.source === reqId) affected.add(edge.target);
    if (edge.target === reqId) affected.add(edge.source);
  }
  for (const d of p.deliverables || []) {
    if (d.related === reqId) affected.add(d.id);
  }
  return [...affected];
}

function diffRequirementFields(oldReq, newReq) {
  if (!oldReq) return ["created"];
  const keys = ["title", "description", "status", "area", "priority", "polarity", "conditions", "normalized"];
  return keys.filter((k) => JSON.stringify(oldReq[k]) !== JSON.stringify(newReq[k]));
}

function addHistory(p, oldReq, newReq, reason, action, meta = {}) {
  const statusMap = {
    approval: "approved",
    reject: "rejected",
    restore: "restored",
    conflict: "conflict_flagged",
    analysis: "updated",
    edit: "edited",
  };
  p.history.unshift({
    id: uid(),
    requirement: newReq.id,
    requirement_title: newReq.title || oldReq?.title || newReq.id,
    before: oldReq ? structuredClone(oldReq) : null,
    after: structuredClone(newReq),
    at: now(),
    reason,
    type: action,
    decision_status: meta.decision_status || statusMap[action] || "recorded",
    changed_fields: meta.changed_fields || diffRequirementFields(oldReq, newReq),
    affected: meta.affected || computeAffectedIds(p, newReq.id),
    restored_from: meta.restored_from || null,
    source: newReq.evidence || [],
    ...(meta.side_snapshots ? { side_snapshots: meta.side_snapshots } : {}),
    ...(meta.resolution ? { resolution: meta.resolution } : {}),
  });
}

function isProtectedDecision(p, old) {
  if (!old) return false;
  if (old.manual || old.approved || old.status === "rejected" || old.kept) return true;
  return (p.history || []).some(
    (h) => h.requirement === old.id && ["approval", "edit", "restore"].includes(h.type),
  );
}

function applyAnalysis(p, a) {
  if (!p.user_titled && p.title === "Untitled project") {
    p.title = a.title.slice(0, 100);
  }
  const prev = {};
  for (const r of (p.analysis && p.analysis.requirements) || []) prev[r.id] = r;

  const aliases = {};
  const activeIds = new Set((p.sources || []).filter((s) => !s.removed).map((s) => s.id));
  const ctx = context(p);
  const pendingConflicts = [];
  const coreAreas = new Set(["timeline", "budget", "audience", "scope", "objectives", "constraints", "responsibilities"]);

  for (const old of Object.values(prev)) {
    const protectedItem = isProtectedDecision(p, old);
    if (!protectedItem) continue;
    const hasMissingSource = (old.evidence || []).some((e) => !activeIds.has(e.source));
    if (hasMissingSource && !old.manual && !old.approved) continue;

    const refs = new Set((old.evidence || []).map((e) => e.source));
    for (const s of ctx) {
      if (s.origin && refs.has(s.origin)) refs.add(s.id);
    }
    const duplicateIds = new Set();
    const contradicting = [];
    for (const r of a.requirements) {
      const sameId = r.id === old.id;
      const sameAreaTitle = r.area === old.area && r.title === old.title;
      const sameSourceCore =
        r.area === old.area &&
        (r.evidence || []).some((e) => refs.has(e.source)) &&
        (r.title === old.title || coreAreas.has(r.area));
      if (sameId || (r.status !== "conflicting" && ((sameAreaTitle && r.status === "missing") || sameSourceCore))) {
        const statusConflict =
          (old.status === "confirmed" && r.status === "excluded") ||
          (old.status === "excluded" && r.status === "confirmed") ||
          (old.status === "rejected" && r.status === "confirmed");
        const contentConflict =
          !statusConflict &&
          r.status !== "missing" &&
          coreAreas.has(old.area) &&
          (r.evidence || []).some((e) => !refs.has(e.source) && e.quote && e.quote !== old.original_wording);
        if (statusConflict || contentConflict) {
          contradicting.push(r);
        } else {
          aliases[r.id] = old.id;
          duplicateIds.add(r.id);
        }
      } else if (
        r.status !== "missing" &&
        r.status !== "conflicting" &&
        (sameAreaTitle || (r.area === old.area && ["budget", "timeline"].includes(old.area)))
      ) {
        const isOpposite =
          (old.status === "confirmed" && r.status === "excluded") ||
          (old.status === "excluded" && r.status === "confirmed") ||
          (old.status === "rejected" && r.status === "confirmed");
        const hasNewEvidence = (r.evidence || []).some(
          (e) => !refs.has(e.source) && e.quote && e.quote !== old.original_wording,
        );
        if ((isOpposite || hasNewEvidence) && r.description !== old.description) {
          contradicting.push(r);
        }
      }
    }
    a.requirements = [...a.requirements.filter((r) => !duplicateIds.has(r.id)), old];
    for (const c of contradicting) {
      if ((c.evidence || []).length) {
        pendingConflicts.push({ old, incoming: c });
      }
    }
  }

  for (const { old, incoming } of pendingConflicts) {
    const newEv = incoming.evidence[0];
    const alreadyPending = (p.changes || []).some(
      (ch) =>
        ch.decision === "pending" &&
        ch.related === old.id &&
        ch.evidence?.source === newEv.source &&
        ch.evidence?.quote === newEv.quote,
    );
    if (!alreadyPending) {
      p.changes.push({
        id: uid(),
        related: old.id,
        title: incoming.title || old.title,
        area: old.area,
        description: incoming.description,
        status: incoming.status,
        reason: "New evidence conflicts with an earlier approved or edited decision. Your previous choice was kept.",
        impact: incoming.impact || old.impact || "Review before changing the approved decision.",
        evidence: newEv,
        before: structuredClone(old),
        decision: "pending",
      });
      addHistory(
        p,
        old,
        old,
        "Reanalysis found conflicting evidence; kept approved/edited choice and opened a proposal.",
        "conflict",
        { decision_status: "conflict_flagged" },
      );
    }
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
    if (old) {
      if (!r.original_wording && old.original_wording) {
        r.original_wording = old.original_wording;
      }
      if (JSON.stringify({ ...old, rev: 0 }) !== JSON.stringify({ ...r, rev: 0 })) {
        r.rev = (old.rev || 1) + 1;
        addHistory(p, old, r, "New analysis", "analysis");
      } else {
        r.rev = old.rev || 1;
      }
    } else if (typeof r.rev !== "number") {
      r.rev = 1;
    }
  }

  const incomingOutputs = a.deliverables || [];
  delete a.deliverables;
  p.analysis = a;
  p.dirty = false;

  const previous = {};
  const previousByTitle = {};
  for (const d of p.deliverables || []) {
    previous[d.id] = d;
    if (d.title) previousByTitle[d.title.toLowerCase().trim()] = d;
  }
  const hidden = new Set(p.hidden_outputs || []);
  const reconciled = [];
  const usedTitles = new Set();
  const activeReqIds = new Set(
    (a.requirements || [])
      .filter((r) => r.status !== "rejected" && r.status !== "excluded")
      .map((r) => r.id),
  );
  for (const incoming of incomingOutputs) {
    if (hidden.has(incoming.id)) continue;
    if (incoming.related && !activeReqIds.has(incoming.related)) continue;
    const normTitle = String(incoming.title || "").toLowerCase().trim();
    if (!normTitle || usedTitles.has(normTitle)) continue;
    usedTitles.add(normTitle);
    const prevMatch = previous[incoming.id] || previousByTitle[normTitle];
    if (prevMatch) {
      reconciled.push({
        ...incoming,
        id: prevMatch.id,
        done: Boolean(prevMatch.done),
        ...(prevMatch.manual ? { manual: true, title: prevMatch.title, description: prevMatch.description } : {}),
      });
    } else {
      reconciled.push({ ...incoming, done: false });
    }
  }
  for (const d of Object.values(previous)) {
    const normTitle = String(d.title || "").toLowerCase().trim();
    if (d.manual && !reconciled.some((x) => x.id === d.id) && !usedTitles.has(normTitle)) {
      if (d.related && !a.requirements.some((r) => r.id === d.related)) d.related = "";
      usedTitles.add(normTitle);
      reconciled.push(d);
    }
  }
  p.deliverables = reconciled;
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
  for (const q of p.questions || []) {
    if (q && q.related && !asked[q.related]) asked[q.related] = q;
  }
  const seenRelated = new Set();
  const questions = [];
  for (const r of reqs) {
    if (seenRelated.has(r.id)) continue;
    if (["missing", "unclear", "conflicting", "inferred"].includes(r.status)) {
      seenRelated.add(r.id);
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
      seenRelated.add(r.id);
      questions.push({ ...asked[r.id], status: "answered", resolved: true });
    }
  }
  p.questions = questions.sort((x, y) => (PRIORITIES[x.priority] ?? 2) - (PRIORITIES[y.priority] ?? 2));

  const readiness = computeReadiness(p);
  a.readiness = readiness;
  a.areas = readiness.area_map;
  a.score = readiness.score;
  refresh(p);
  buildBrief(p);
}

const BARE_AFFIRMATION = /^(?:yes|yep|yeah|ok|okay|sure|fine|agreed|confirmed|haan|ha|han|theek hai|thik hai|हाँ|हां|ठीक है|जी)[.!?।]*$/i;

function guardAmbiguousAffirmation(p, sources) {
  const openQuestions = (p.questions || []).filter((q) => q.status === "open");
  if (openQuestions.length <= 1) return;
  const hasScopedQuestion = sources.some((s) => Boolean(s.question || s.hint));
  if (hasScopedQuestion) return;
  const combined = sources.map((s) => (s.text || "").trim()).filter(Boolean).join(" ").trim();
  if (combined && BARE_AFFIRMATION.test(combined)) {
    throw new Problem(
      "This reply is ambiguous across multiple open questions. Specify which question the client answered.",
      "AMBIGUOUS_REPLY",
      422,
    );
  }
}

export function proposals(p, sources) {
  if (!sources.length) {
    throw new Problem("Add a client reply or attach a file.");
  }
  guardAmbiguousAffirmation(p, sources);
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
      ...(r.normalized ? { normalized: r.normalized } : {}),
      ...(r.polarity ? { polarity: r.polarity } : {}),
      ...(r.conditions ? { conditions: r.conditions } : {}),
      ...(r.change_kind ? { change_kind: r.change_kind } : {}),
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
  guardAmbiguousAffirmation(p, sources);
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
    const old = c.related ? (p.analysis.requirements || []).find((x) => x.id === c.related) : null;
    if (old) {
      addHistory(p, old, old, `Rejected proposed reply update: ${c.title}`, "reject", {
        decision_status: "rejected",
      });
    }
    return;
  }
  const reqs = p.analysis.requirements || [];
  const old = c.related ? findById(reqs, c.related) : null;
  if (JSON.stringify(old) !== JSON.stringify(c.before)) {
    throw new Problem("The requirement changed. Reject this proposal and submit the reply again.", "CONFLICT", 409);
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
    ...(old ? structuredClone(old) : {}),
    id: old ? old.id : "r" + uid(),
    area: c.area,
    title: c.title,
    description: text,
    evidence: [evidence],
    original_wording: evidence.quote || old?.original_wording || "",
    status: c.status,
    reason: c.reason,
    impact: c.impact,
    priority: "high",
    question: "",
    manual: true,
    approved: true,
    origin: old?.origin || "reply_approval",
    rev: (old?.rev || 0) + 1,
  };
  if (c.normalized && text === c.description) {
    newReq.normalized = c.normalized;
  } else {
    delete newReq.normalized;
  }
  if (c.polarity) newReq.polarity = c.polarity;
  if (c.conditions) newReq.conditions = c.conditions;
  else delete newReq.conditions;
  if (c.change_kind) newReq.change_kind = c.change_kind;
  else delete newReq.change_kind;
  if (text !== c.description) {
    newReq.edit_support = recheckEditedSupport(newReq, p.sources);
    const note = addMessage(p, text, "editor decision");
    const verifiedNote = verify({ source: note.id, quote: text }, [note]);
    if (verifiedNote) newReq.evidence.push(verifiedNote);
  } else {
    newReq.verification_status = evidence.verification || "exact";
  }
  addHistory(p, old, newReq, c.reason, "approval", { decision_status: "approved" });
  if (old) {
    for (const k of Object.keys(old)) {
      if (!(k in newReq)) delete old[k];
    }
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
  let meta = {};
  if (data.restore) {
    const entryIndex = (p.history || []).findIndex((h) => h.id === data.restore);
    if (entryIndex === -1) {
      throw new Problem("Item not found.", "NOT_FOUND", 404);
    }
    const entry = p.history[entryIndex];
    if (entry.requirement !== r.id || !entry.before) {
      throw new Problem("No earlier version.");
    }
    const linkedIds = new Set(computeAffectedIds(p, r.id));
    // p.history is newest-first; items at index < entryIndex happened AFTER the target entry.
    const laterDependents = p.history
      .slice(0, entryIndex)
      .filter((h) => {
        if (h.type === "analysis" && h.changed_fields?.length === 0) return false;
        return h.requirement === r.id || linkedIds.has(h.requirement);
      })
      .map((h) => ({
        id: h.id,
        requirement: h.requirement,
        title: h.requirement_title || h.after?.title || h.requirement,
        type: h.type,
        at: h.at,
        reason: h.reason,
        decision_status: h.decision_status || "edited",
      }));
    if (laterDependents.length > 0 && data.confirm_overwrite !== true) {
      throw new Problem(
        "Later edits depend on this requirement. Review the impact and confirm before restoring.",
        "DEPENDENTS_CONFLICT",
        409,
        { dependents: laterDependents },
      );
    }
    const preservedOriginal = r.original_wording;
    for (const k of Object.keys(r)) delete r[k];
    Object.assign(r, structuredClone(entry.before));
    if (!r.original_wording && preservedOriginal) r.original_wording = preservedOriginal;
    r.rev = (old.rev || 1) + 1;

    // Reopen conflict sides, edges, and remove any custom resolution item when undoing a conflict resolution
    if (entry.side_snapshots) {
      const reqs = p.analysis?.requirements || [];
      for (const snap of [entry.side_snapshots.a, entry.side_snapshots.b]) {
        if (!snap?.id) continue;
        const target = reqs.find((x) => x.id === snap.id);
        if (target) {
          for (const k of Object.keys(target)) delete target[k];
          Object.assign(target, structuredClone(snap));
        } else {
          reqs.push(structuredClone(snap));
        }
      }
      if (entry.side_snapshots.created_id) {
        p.analysis.requirements = reqs.filter((x) => x.id !== entry.side_snapshots.created_id);
      }
      if (Array.isArray(entry.side_snapshots.conflict_edges)) {
        const rels = p.analysis.relationships || [];
        const keys = new Set(rels.map((e) => `${e.source}|${e.target}|${e.type}`));
        for (const ce of entry.side_snapshots.conflict_edges) {
          const k = `${ce.source}|${ce.target}|${ce.type}`;
          if (!keys.has(k)) {
            rels.push(structuredClone(ce));
            keys.add(k);
          }
        }
        p.analysis.relationships = rels;
      }
    }

    action = "restore";
    meta = {
      decision_status: entry.type === "conflict_resolution" ? "conflict_reopened" : "restored",
      restored_from: entry.id,
      ...(entry.side_snapshots ? { reopened_conflict: r.id } : {}),
    };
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
      if (r.status === "confirmed") {
        r.approved = true;
        r.manual_confirmed = true;
        r.verification_status = "manual_confirmed";
        delete r.rejected_reason;
      }
      if (r.status === "rejected") {
        r.approved = true;
        r.rejected_reason = validateString(data.reason || "Rejected during review", 500);
      }
    }
    const textChanged =
      ("title" in data && r.title !== old.title) ||
      ("description" in data && r.description !== old.description);
    if (textChanged) {
      r.edit_support = recheckEditedSupport(r, p.sources);
    }
    r.manual = true;
    r.rev = (old.rev || 1) + 1;
    if (!r.original_wording && old.original_wording) r.original_wording = old.original_wording;
    meta = {
      decision_status:
        data.status === "confirmed"
          ? "manual_confirmed"
          : data.status === "rejected"
            ? "rejected"
            : "edited",
    };
  }
  const defaultReason =
    data.status === "confirmed"
      ? "Manually confirmed during review"
      : data.status === "rejected"
        ? "Rejected during review"
        : "Updated in review";
  addHistory(p, old, r, validateString(data.reason || defaultReason, 500), action, meta);
  recompute(p);
}

export function getAssistantSuggestions(p) {
  if (!p?.analysis) {
    return [
      "Summarize what I have added so far",
      "What information is still missing?",
    ];
  }
  const reqs = p.analysis.requirements || [];
  const prompts = ["Summarize this project", "What information is missing?"];
  if (reqs.some((r) => r.status === "confirmed")) {
    prompts.push("Show confirmed scope with proof");
  }
  if (reqs.some((r) => r.status === "conflicting")) {
    prompts.push("Explain active conflicts");
  }
  if ((p.analysis.relationships || []).length) {
    prompts.push("What are the key dependencies and impacts?");
  }
  if ((p.history || []).length) {
    prompts.push("What changed recently?");
  }
  prompts.push("Give me a developer handover summary");
  prompts.push("List open client questions");
  return prompts.slice(0, 6);
}

function isChangeRequestPrompt(text) {
  return /^\s*(?:please\s+|can you\s+|could you\s+)?(?:change|update|set|add|remove|delete|modify|replace|increase|decrease|mark|approve|reject|resolve)\b/i.test(
    String(text || ""),
  ) && !/\b(?:what|which|show|list|summarize|explain|give me|tell me)\b/i.test(String(text || "").slice(0, 26));
}

export function helperDetailed(p, text) {
  const q = String(text || "").trim();
  const ql = q.toLowerCase();
  const suggested_prompts = getAssistantSuggestions(p);
  const references = [];
  const detailsLines = [];

  const pushReqRef = (r) => {
    if (!r) return;
    const ev = (r.evidence || [])[0];
    references.push({
      kind: ev ? "evidence" : "requirement",
      label: r.title,
      req_id: r.id,
      ...(ev ? { source: ev.source, quote: ev.quote || "", line: ev.line, paragraph: ev.paragraph } : {}),
    });
  };

  if (isChangeRequestPrompt(q)) {
    return {
      answer:
        "I am read-only and cannot modify the project directly. Submit this change as a client reply or proposal so you can review the evidence and approve it safely.",
      details: "No requirements, budgets, deadlines, or brief sections were changed.",
      references: [],
      suggested_prompts,
      proposal_hint: {
        label: "Open Client clarification",
        suggested_text: q,
        target_tab: "clarify",
      },
    };
  }

  const a = p.analysis || { requirements: [], relationships: [] };
  if (!p.analysis) {
    const activeMsgs = (p.sources || []).filter((s) => !s.removed && (s.text || "").trim());
    const hintText = (p.hints || []).map((x) => `• ${x.text}`).join("\n");
    return {
      answer: activeMsgs.length
        ? `This project has ${activeMsgs.length} source note(s) and has not been analysed yet. Run Analyse Project to extract requirements, gaps, and conflicts.`
        : "No project messages have been added yet. Add the client request first so I can answer using real project facts.",
      details: hintText || "Insufficient evidence to report budgets, deadlines, or confirmed scope.",
      references: activeMsgs.slice(0, 4).map((s, i) => ({
        kind: "evidence",
        label: s.original_name || s.filename || `Source ${i + 1}`,
        source: s.id,
        quote: (s.text || "").slice(0, 120),
      })),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  const reqs = a.requirements || [];
  const confirmed = reqs.filter((r) => r.status === "confirmed");
  const excluded = reqs.filter((r) => r.status === "excluded");
  const missing = reqs.filter((r) => r.status === "missing");
  const unclear = reqs.filter((r) => r.status === "unclear");
  const inferred = reqs.filter((r) => r.status === "inferred");
  const conflicts = reqs.filter((r) => r.status === "conflicting");
  const openQs = (p.questions || []).filter((x) => x.status === "open");
  const recentHistory = (p.history || []).slice(0, 6);

  const clientFacts = confirmed.filter((r) => !r.manual_confirmed && (r.evidence || []).length);
  const userDecisions = reqs.filter((r) => r.manual_confirmed || r.approved || r.resolved_conflict);

  // Conflict intent
  if (/conflict|contradict|disagree/.test(ql)) {
    conflicts.slice(0, 8).forEach(pushReqRef);
    return {
      answer: conflicts.length
        ? `${conflicts.length} active conflict(s) need resolution: ${conflicts.map((c) => c.title).join("; ")}.`
        : "There are no active conflicts in this project.",
      details: conflicts.length
        ? conflicts.map((c) => `• ${c.title} (${c.conflict_kind === "possible_dependency" ? "possible dependency" : "verified contradiction"}): ${c.incompatibility || c.description}`).join("\n")
        : "All checked claims are currently compatible or scoped separately.",
      references: references.slice(0, 8),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Recent approved changes / history intent
  if (/recent|changed|history|approved|undo|update/.test(ql)) {
    const interesting = recentHistory.filter((h) => h.decision_status !== "updated" || h.changed_fields?.length);
    for (const h of interesting.slice(0, 6)) {
      detailsLines.push(`• ${h.type} (${h.decision_status || "recorded"}) — ${h.requirement_title || h.requirement}: ${h.reason}`);
      references.push({ kind: "requirement", label: h.requirement_title || h.requirement, req_id: h.requirement });
    }
    return {
      answer: interesting.length
        ? `Recent project changes (${interesting.length}): ${interesting.slice(0, 3).map((h) => `${h.requirement_title || h.requirement} [${h.decision_status || h.type}]`).join(", ")}.`
        : "No manual edits, approvals, or conflict resolutions have been recorded yet.",
      details: detailsLines.join("\n"),
      references: references.slice(0, 6),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Dependencies / impacts intent
  if (/depend|impact|deadline|deliver|link|graph|relationship/.test(ql)) {
    const names = {};
    for (const x of [...reqs, ...(p.deliverables || [])]) names[x.id] = x.title;
    const rels = a.relationships || [];
    for (const e of rels.slice(0, 10)) {
      detailsLines.push(`• ${names[e.source] || e.source} → ${names[e.target] || e.target} (${e.type}, ${e.status}): ${e.reason}`);
      if (reqs.some((r) => r.id === e.source)) pushReqRef(reqs.find((r) => r.id === e.source));
    }
    return {
      answer: rels.length
        ? `Found ${rels.length} tracked connection(s) across requirements and deliverables.`
        : "No dependencies have been identified yet. Check scope and delivery dates with the client.",
      details: detailsLines.join("\n"),
      references: references.slice(0, 6),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Confirmed scope with proof
  if (/confirm|proof|evidence|fact|agreed|scope/.test(ql) && !/missing|gap|question|handover|summar/.test(ql)) {
    for (const r of confirmed.slice(0, 10)) {
      const tag = r.manual_confirmed ? "User decision (manual confirmation)" : "Client fact";
      const quote = r.evidence?.[0]?.quote ? ` — “${r.evidence[0].quote}”` : "";
      detailsLines.push(`• [${tag}] ${r.title}${quote}`);
      pushReqRef(r);
    }
    for (const r of excluded.slice(0, 5)) {
      detailsLines.push(`• [Exclusion] ${r.title}: ${r.description}`);
      pushReqRef(r);
    }
    return {
      answer: confirmed.length
        ? `${clientFacts.length} client-evidenced fact(s), ${confirmed.length - clientFacts.length} manual confirmation(s), and ${excluded.length} exclusion(s).`
        : "Insufficient evidence: no confirmed requirements are recorded yet.",
      details: detailsLines.join("\n"),
      references: references.slice(0, 8),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Client questions intent
  if (/question|ask client|clarif/.test(ql)) {
    for (const x of openQs.slice(0, 10)) {
      detailsLines.push(`• [${x.priority}] ${x.text}`);
      references.push({ kind: "question", label: x.text.slice(0, 70), q_id: x.id });
    }
    return {
      answer: openQs.length
        ? `${openQs.length} open clarification question(s) are ready for the client.`
        : "No open client questions remain.",
      details: detailsLines.join("\n"),
      references: references.slice(0, 6),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Developer handover summary
  if (/handover|developer|build|dev summary|technical/.test(ql)) {
    const instr = (p.brief || []).find((s) => s.id === "instruction")?.text || "";
    const delivs = (p.deliverables || []).filter((d) => d.status !== "rejected");
    detailsLines.push(instr ? `Instruction: ${instr}` : "Instruction: Not generated yet.");
    detailsLines.push(`Confirmed items: ${confirmed.map((r) => r.title).join(", ") || "None"}`);
    detailsLines.push(`Exclusions: ${excluded.map((r) => r.title).join(", ") || "None"}`);
    detailsLines.push(`Deliverables (${delivs.length}): ${delivs.map((d) => `${d.done ? "[x]" : "[ ]"} ${d.title}`).join(", ") || "None"}`);
    detailsLines.push(`Open risks/conflicts: ${conflicts.length} conflict(s), ${missing.length} missing, ${unclear.length} unclear, ${inferred.length} AI assumption(s).`);
    confirmed.slice(0, 4).forEach(pushReqRef);
    return {
      answer: `Developer handover for “${p.title}”: ${confirmed.length} confirmed item(s), ${excluded.length} exclusion(s), ${delivs.length} deliverable(s), and ${conflicts.length} active conflict(s).`,
      details: detailsLines.join("\n"),
      references: references.slice(0, 6),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Missing / unclear / assumptions intent
  if (/missing|gap|unclear|unknown|assum|open/.test(ql)) {
    const open = [...conflicts, ...missing, ...unclear, ...inferred];
    for (const r of open.slice(0, 12)) {
      const label = r.status === "inferred" ? "AI inference" : r.status === "conflicting" ? "Conflict" : r.status === "missing" ? "Unknown / missing" : "Unclear";
      detailsLines.push(`• [${label}] ${r.title}: ${r.question || r.reason || r.description}`);
      pushReqRef(r);
    }
    return {
      answer: open.length
        ? `${missing.length} missing, ${unclear.length} unclear, ${inferred.length} assumption(s), and ${conflicts.length} active conflict(s).`
        : "No missing details or open assumptions are currently flagged.",
      details: detailsLines.join("\n"),
      references: references.slice(0, 8),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Direct budget / timeline / audience factual queries
  if (/\b(?:budget|cost|price|amount|rupee|deadline|timeline|launch|when|audience|who is this for)\b/.test(ql) && !/conflict|change|histor|handover|depend/.test(ql)) {
    const budgetReqs = confirmed.filter((r) => r.area === "budget");
    const timelineReqs = confirmed.filter((r) => r.area === "timeline");
    const audienceReqs = confirmed.filter((r) => r.area === "audience");
    if (/\b(?:budget|cost|price|amount|rupee)\b/.test(ql)) {
      budgetReqs.forEach(pushReqRef);
      return {
        answer: budgetReqs.length
          ? `Confirmed budget: ${budgetReqs.map((r) => r.normalized || r.description).join(" · ")}.`
          : "No budget is confirmed in the current source evidence.",
        details: budgetReqs.map((r) => `• ${r.title}: ${r.description}${r.evidence?.[0]?.quote ? ` — “${r.evidence[0].quote}”` : ""}`).join("\n"),
        references: references.slice(0, 6),
        suggested_prompts,
        proposal_hint: null,
      };
    }
    if (/\b(?:deadline|timeline|launch|when)\b/.test(ql)) {
      timelineReqs.forEach(pushReqRef);
      return {
        answer: timelineReqs.length
          ? `Confirmed timeline: ${timelineReqs.map((r) => r.description).join(" · ")}.`
          : "No launch date or timeline is confirmed in the current source evidence.",
        details: timelineReqs.map((r) => `• ${r.title}: ${r.description}${r.evidence?.[0]?.quote ? ` — “${r.evidence[0].quote}”` : ""}`).join("\n"),
        references: references.slice(0, 6),
        suggested_prompts,
        proposal_hint: null,
      };
    }
    audienceReqs.forEach(pushReqRef);
    return {
      answer: audienceReqs.length
        ? `Confirmed audience: ${audienceReqs.map((r) => r.description).join(" · ")}.`
        : "Target audience is not confirmed yet.",
      details: audienceReqs.map((r) => `• ${r.title}: ${r.description}`).join("\n"),
      references: references.slice(0, 6),
      suggested_prompts,
      proposal_hint: null,
    };
  }

  // Default: concise project summary clearly separating fact types
  const budget = confirmed.find((r) => r.area === "budget");
  const timeline = confirmed.find((r) => r.area === "timeline");
  detailsLines.push(`Client facts (evidenced): ${clientFacts.length} requirement(s)`);
  detailsLines.push(`User decisions (manual/approved): ${userDecisions.length} item(s)`);
  detailsLines.push(`AI inferences / assumptions: ${inferred.length} item(s)`);
  detailsLines.push(`Unknown / missing details: ${missing.length} item(s) · Unclear: ${unclear.length} · Conflicts: ${conflicts.length}`);
  detailsLines.push(`Budget: ${budget ? budget.normalized || budget.description : "Not confirmed in source evidence"}`);
  detailsLines.push(`Timeline: ${timeline ? timeline.description : "Not confirmed in source evidence"}`);
  [...confirmed.slice(0, 3), ...conflicts.slice(0, 2)].forEach(pushReqRef);
  const blockTag = conflicts.length
    ? " (blocked by conflict)"
    : a.readiness?.blocked
      ? " (pending review)"
      : "";
  return {
    answer: `“${p.title}” readiness is ${a.score ?? 0}%${blockTag}. Confirmed: ${confirmed.length}, Exclusions: ${excluded.length}, Missing/Unclear: ${missing.length + unclear.length}, Assumptions: ${inferred.length}, Conflicts: ${conflicts.length}.`,
    details: detailsLines.join("\n"),
    references: references.slice(0, 6),
    suggested_prompts,
    proposal_hint: null,
  };
}

export function helper(p, text) {
  return helperDetailed(p, text).answer;
}

export function getImpactPreview(p, reqId) {
  const a = p.analysis || { requirements: [], relationships: [] };
  const reqs = a.requirements || [];
  const deliverables = p.deliverables || [];
  const target = reqs.find((r) => r.id === reqId) || deliverables.find((d) => d.id === reqId);
  if (!target) {
    throw new Problem("Item not found.", "NOT_FOUND", 404);
  }
  const rels = (a.relationships || []).filter((e) => e.source === reqId || e.target === reqId);
  const nameOf = (id) =>
    reqs.find((r) => r.id === id) || deliverables.find((d) => d.id === id);

  const prerequisites = rels
    .filter((e) => e.target === reqId)
    .map((e) => {
      const other = nameOf(e.source);
      return {
        id: e.source,
        title: other?.title || e.source,
        status: other?.status || "",
        type: e.type,
        edge_status: e.status,
        reason: e.reason,
        conflict_id: e.conflict_id || null,
      };
    });
  const downstream = rels
    .filter((e) => e.source === reqId)
    .map((e) => {
      const other = nameOf(e.target);
      return {
        id: e.target,
        title: other?.title || e.target,
        status: other?.status || "",
        type: e.type,
        edge_status: e.status,
        reason: e.reason,
        conflict_id: e.conflict_id || null,
      };
    });

  const connectedIds = new Set(rels.flatMap((e) => [e.source, e.target]).filter((id) => id !== reqId));
  const affected_requirements = reqs
    .filter((r) => connectedIds.has(r.id) && r.status !== "rejected")
    .map((r) => ({ id: r.id, title: r.title, area: r.area, status: r.status }));

  const affected_deliverables = deliverables
    .filter((d) => d.id !== reqId && (d.related === reqId || connectedIds.has(d.id)))
    .map((d) => ({ id: d.id, title: d.title, status: d.status, done: !!d.done }));

  const qScope = new Set([reqId, ...connectedIds]);
  const affected_questions = (p.questions || [])
    .filter((q) => q.status !== "removed" && qScope.has(q.related))
    .map((q) => ({ id: q.id, text: q.text, status: q.status, priority: q.priority, related: q.related }));

  const summary =
    affected_requirements.length || affected_deliverables.length || affected_questions.length
      ? `${affected_requirements.length} requirement(s), ${affected_deliverables.length} deliverable(s), and ${affected_questions.length} question(s) are linked to “${target.title}”.`
      : `No other items are directly linked to “${target.title}”.`;

  return {
    requirement: { id: target.id, title: target.title, area: target.area || "deliverables", status: target.status },
    prerequisites,
    downstream,
    affected_requirements,
    affected_deliverables,
    affected_questions,
    relationships: rels,
    summary,
  };
}

export function resolveConflict(p, conflictReq, payload = {}) {
  if (!conflictReq || conflictReq.status !== "conflicting") {
    throw new Problem("This item is not an active conflict.", "BAD_REQUEST", 400);
  }
  const action = String(payload.action || "").trim();
  const validActions = new Set(["keep_a", "keep_b", "split_context", "custom", "ask_client"]);
  if (!validActions.has(action)) {
    throw new Problem("Choose a valid conflict resolution option.", "BAD_REQUEST", 400);
  }
  const reqs = p.analysis?.requirements || [];
  const sideA = conflictReq.sides?.a?.id ? reqs.find((r) => r.id === conflictReq.sides.a.id) || null : null;
  const sideB = conflictReq.sides?.b?.id ? reqs.find((r) => r.id === conflictReq.sides.b.id) || null : null;
  const oldConflict = structuredClone(conflictReq);
  const oldA = sideA ? structuredClone(sideA) : null;
  const oldB = sideB ? structuredClone(sideB) : null;

  const isConflictEdge = (e) => {
    if (e.conflict_id && e.conflict_id === conflictReq.id) return true;
    if (e.source === conflictReq.id || e.target === conflictReq.id) return true;
    if (
      e.type === "conflict" &&
      sideA &&
      sideB &&
      ((e.source === sideA.id && e.target === sideB.id) || (e.source === sideB.id && e.target === sideA.id))
    ) {
      return true;
    }
    return false;
  };
  const conflictEdges = (p.analysis.relationships || []).filter(isConflictEdge).map((e) => structuredClone(e));
  const reason = payload.reason ? validateString(payload.reason, 500) : "";

  let label = "";
  let createdId = null;

  if (action === "ask_client") {
    const qText = validateString(
      payload.question || conflictReq.question || `Could you clarify how to resolve: ${conflictReq.title}?`,
      1000,
    );
    const existingQ = (p.questions || []).find(
      (q) => q.related === conflictReq.id && q.status !== "removed",
    );
    if (existingQ) {
      existingQ.text = qText;
      existingQ.status = "open";
      existingQ.resolved = false;
      existingQ.priority = "high";
    } else {
      p.questions.unshift({
        id: uid(),
        related: conflictReq.id,
        text: qText,
        original: qText,
        reason: conflictReq.incompatibility || conflictReq.reason || conflictReq.description,
        priority: "high",
        status: "open",
        resolved: false,
      });
    }
    conflictReq.question = qText;
    conflictReq.asked_client = true;
    conflictReq.rev = (oldConflict.rev || 1) + 1;
    const resolution = {
      action,
      label: "Ask client",
      reason: reason || "Created clarification question; conflict remains open.",
      question: qText,
      at: now(),
      resolved_by: "editor",
    };
    conflictReq.last_action = resolution;
    addHistory(p, oldConflict, conflictReq, resolution.reason, "conflict_resolution", {
      decision_status: "asked_client",
      resolution,
      affected: computeAffectedIds(p, conflictReq.id),
    });
    recompute(p);
    return { action, kept_open: true, question: qText };
  }

  if (action === "keep_a" || action === "keep_b") {
    const winner = action === "keep_a" ? sideA : sideB;
    const loser = action === "keep_a" ? sideB : sideA;
    label = action === "keep_a" ? `Keep A (${winner?.title || "Option A"})` : `Keep B (${winner?.title || "Option B"})`;
    if (winner) {
      winner.approved = true;
      winner.manual = true;
      if (!(winner.evidence || []).length) {
        winner.manual_confirmed = true;
        winner.verification_status = "manual_confirmed";
      }
      winner.rev = (winner.rev || 1) + 1;
      delete winner.rejected_reason;
    }
    if (loser) {
      loser.status = "excluded";
      loser.approved = true;
      loser.manual = true;
      loser.rejected_reason =
        reason || `Superseded in conflict resolution: kept “${winner?.title || (action === "keep_a" ? "A" : "B")}”.`;
      loser.rev = (loser.rev || 1) + 1;
    }
  } else if (action === "split_context") {
    const phaseA = String(payload.phase_a || "").trim().slice(0, 80);
    const roleA = String(payload.role_a || "").trim().slice(0, 80);
    const phaseB = String(payload.phase_b || "").trim().slice(0, 80);
    const roleB = String(payload.role_b || "").trim().slice(0, 80);
    const hasA = Boolean(phaseA || roleA);
    const hasB = Boolean(phaseB || roleB);
    if (!hasA || !hasB) {
      throw new Problem(
        "Specify a phase or user role for both statements before applying.",
        "UNPROCESSABLE",
        422,
      );
    }
    const samePhase = phaseA && phaseB && phaseA.toLowerCase() === phaseB.toLowerCase();
    const sameRole = roleA && roleB && roleA.toLowerCase() === roleB.toLowerCase();
    if ((!phaseA || !phaseB || samePhase) && (!roleA || !roleB || sameRole)) {
      throw new Problem(
        "Statements must have different phases or different user roles.",
        "UNPROCESSABLE",
        422,
      );
    }
    label = "Apply to different phases or roles";
    if (sideA) {
      if (phaseA) sideA.phase = phaseA;
      if (roleA) sideA.role = roleA;
      const parts = [phaseA ? `Phase: ${phaseA}` : "", roleA ? `Role: ${roleA}` : ""].filter(Boolean);
      sideA.conditions = parts.join(" · ");
      sideA.approved = true;
      sideA.manual = true;
      sideA.rev = (sideA.rev || 1) + 1;
    }
    if (sideB) {
      if (phaseB) sideB.phase = phaseB;
      if (roleB) sideB.role = roleB;
      const parts = [phaseB ? `Phase: ${phaseB}` : "", roleB ? `Role: ${roleB}` : ""].filter(Boolean);
      sideB.conditions = parts.join(" · ");
      if (sideB.status === "excluded") sideB.status = "confirmed";
      sideB.approved = true;
      sideB.manual = true;
      sideB.rev = (sideB.rev || 1) + 1;
    }
    if (sideA && sideB) {
      p.analysis.relationships.push({
        source: sideA.id,
        target: sideB.id,
        type: "shared",
        status: "inferred",
        evidence: [],
        reason: `Scoped separately (${[phaseA, roleA].filter(Boolean).join("/")} vs ${[phaseB, roleB].filter(Boolean).join("/")}).`,
      });
    }
  } else if (action === "custom") {
    const text = validateString(payload.resolution_text || "", 2000);
    label = "Custom resolution";
    const note = addMessage(p, text, "editor decision");
    const verifiedNote = verify({ source: note.id, quote: text }, [note]);
    createdId = "r" + uid();
    reqs.push({
      id: createdId,
      title: `${conflictReq.title} (resolved)`.slice(0, 170),
      area: conflictReq.area || "scope",
      status: "confirmed",
      description: text,
      evidence: verifiedNote ? [verifiedNote] : [],
      original_wording: text,
      reason: reason || `Custom decision resolving “${conflictReq.title}”.`,
      impact: conflictReq.impact || "",
      priority: "high",
      category: conflictReq.category || conflictReq.area || "scope",
      origin: "conflict_resolution",
      manual: true,
      approved: true,
      manual_confirmed: true,
      verification_status: "manual_confirmed",
      rev: 1,
    });
    for (const side of [sideA, sideB]) {
      if (!side) continue;
      side.status = "rejected";
      side.approved = true;
      side.manual = true;
      side.rejected_reason = `Superseded by custom resolution: ${text.slice(0, 180)}`;
      side.rev = (side.rev || 1) + 1;
    }
  }

  const resolvedReason = reason || `Conflict resolved via: ${label}`;
  const resolution = {
    action,
    label,
    reason: resolvedReason,
    ...(action === "custom" ? { resolution_text: validateString(payload.resolution_text || "", 2000) } : {}),
    ...(action === "split_context"
      ? {
          phase_a: String(payload.phase_a || "").trim(),
          role_a: String(payload.role_a || "").trim(),
          phase_b: String(payload.phase_b || "").trim(),
          role_b: String(payload.role_b || "").trim(),
        }
      : {}),
    at: now(),
    resolved_by: "editor",
  };
  conflictReq.status = "rejected";
  conflictReq.resolved_conflict = true;
  conflictReq.rejected_reason = `Resolved: ${label}${reason ? " — " + reason : ""}`;
  conflictReq.resolution = resolution;
  conflictReq.rev = (oldConflict.rev || 1) + 1;

  p.analysis.relationships = (p.analysis.relationships || []).filter((e) => !isConflictEdge(e));

  const affected = [
    ...new Set([
      conflictReq.id,
      ...(sideA ? [sideA.id] : []),
      ...(sideB ? [sideB.id] : []),
      ...(createdId ? [createdId] : []),
    ]),
  ];
  addHistory(p, oldConflict, conflictReq, resolvedReason, "conflict_resolution", {
    decision_status: "resolved",
    resolution,
    affected,
    side_snapshots: {
      a: oldA,
      b: oldB,
      conflict_edges: conflictEdges,
      created_id: createdId,
    },
  });
  recompute(p);
  return { action, kept_open: false, resolution };
}

export async function helperHybrid(p, text, tab) {
  const local = helperDetailed(p, text, tab);
  if (isChangeRequestPrompt(text)) {
    return local;
  }
  if (canTryGemini(p)) {
    const aiResult = await assistantWithGemini(p, text, tab);
    if (aiResult.ok) {
      return {
        ...local,
        answer: aiResult.text,
      };
    }
  }
  return local;
}

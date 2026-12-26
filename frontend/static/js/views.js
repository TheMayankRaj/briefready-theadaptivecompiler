const steps = ["request", "review", "relationships", "clarify", "brief"];
const labels = {
  confirmed: "Confirmed",
  unclear: "Unclear",
  missing: "Missing",
  inferred: "Assumptions",
  excluded: "Exclusions",
  conflicting: "Conflicts",
  rejected: "Rejected",
};
const symbols = {
  confirmed: "circle-check",
  unclear: "circle-help",
  missing: "circle-alert",
  inferred: "lightbulb",
  excluded: "circle-minus",
  conflicting: "triangle-alert",
  rejected: "ban",
};
const when = (t) =>
  new Date(t).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const button = (
  act,
  label,
  ico = "",
  id = "",
  cl = "action tiny",
  title = "",
) =>
  `<button type="button" class="${cl}" data-act="${act}" data-id="${esc(id)}" ${title ? 'title="' + esc(title) + '" aria-label="' + esc(title) + '"' : ""}>${ico ? icon(ico) : ""}${esc(label)}</button>`;
const tool = (act, ico, title, id = "") =>
  button(act, "", ico, id, "tool", title);
const badge = (status, text) =>
  `<span class="badge-label ${status}">${icon(symbols[status] || "circle")}${esc(text || labels[status] || status)}</span>`;
const heading = (title, desc, actions = "") =>
  `<div class="viewhead"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div><div class="actions">${actions}</div></div>`;
const item = (list, id) => list.find((v) => v.id === id);
const sourceName = (s) =>
  s.original_name || s.filename || s.kind + " " + (p.sources.indexOf(s) + 1);
const verifLabels = {
  exact: "Exact quote",
  contextual: "Contextual match",
  partial: "Partial / ambiguous",
  insufficient: "Insufficient evidence",
  manual_confirmed: "Manual confirmation",
};
const sourceButtons = (refs, reqId = "") =>
  (refs || [])
    .map((e) => {
      if (!e) return "";
      const s = item(p.sources, e.source);
      if (!s) return "";
      const index = allEvidence.push({ ...e, _reqId: reqId }) - 1;
      const loc = [
        e.page ? "Page " + e.page : "",
        e.paragraph ? "Para " + e.paragraph : "",
        e.line ? "Line " + e.line : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const vTag = e.ambiguous
        ? " · Ambiguous match"
        : e.verification && e.verification !== "exact"
          ? " · " + (verifLabels[e.verification] || e.verification)
          : "";
      const candCount = e.ambiguous && e.candidates?.length ? ` · ${e.candidates.length} matches` : "";
      return `<button class="proof" data-act="source" data-id="${index}"><span>${icon("quote")} ${esc(sourceName(s))}${loc ? " · " + loc : ""}${esc(vTag)}${esc(candCount)}${s.removed ? " · Archived" : ""} ${icon("arrow-up-right")}</span>${e.visual ? "Visual interpretation" : esc(e.quote)}</button>`;
    })
    .join("");
const nodes = () => [
  ...p.analysis.requirements.filter((r) => r.status !== "rejected"),
  ...p.deliverables,
];
function renderInsights() {
  let a = p.analysis;
  const rd = a?.readiness;
  const score = rd ? rd.score : a?.score ?? 0;
  const deductionsHtml = rd?.deductions?.length
    ? `<div class="mb-2">${rd.deductions
        .map(
          (d) =>
            `<div class="bar area">${button(
              d.action_filter ? "review-filter" : "go",
              d.label,
              d.action_tab === "clarify" ? "messages-square" : "arrow-right",
              d.action_filter || d.action_tab,
              "linkish",
              d.reason,
            )} <span class="${d.action_filter === "conflicting" ? "conflicting" : d.action_filter || "unclear"}">${d.points} pts</span></div>`,
        )
        .join("")}</div>`
    : "";
  let readiness = a
    ? `<section class="panel"><div class="bar"><h3>Brief readiness</h3><strong class="percent">${score}%</strong></div>
 <progress max="100" value="${score}"></progress>
 <p>${esc(rd?.summary || `${Object.values(a.areas).filter((v) => v === "defined").length} of ${Object.keys(a.areas).length} areas defined. Each counts equally.`)}</p>
 ${rd?.blocked ? `<p><small class="conflicting"><b>Blocked by active conflict</b> — resolve conflicts before finalizing.</small></p>` : ""}
 <details${rd?.blocked ? " open" : ""}><summary>See breakdown</summary>${deductionsHtml}${Object.entries(a.areas)
   .map(
     ([k, v]) =>
       `<div class="bar area">${esc(k)} <span class="${v === "defined" ? "confirmed" : v}">${v}</span></div>`,
   )
   .join(
     "",
   )}<p>Clarify open areas to improve completeness. This score doesn’t predict project success.</p>${button("go", "See questions", "messages-square", "clarify")}</details></section>`
    : "";
  let memory = `<details class="panel" open><summary>What you have told us</summary>${
    Object.entries(p.memory || {})
      .map(
        ([key, group]) =>
          `<div class="memory"><b>${esc(key)}</b>${(group || []).map((v) => (v.evidence ? button("source", v.text, "link-2", allEvidence.push(v.evidence) - 1, "memory-link") : `<span>${esc(v.text)}</span>`)).join("")}</div>`,
      )
      .join("") ||
    "<p>Your notes and their sources will appear here as you add details.</p>"
  }</details>`;
  let roles = a
    ? `<section class="panel"><h3>Perspectives</h3>${(a.perspectives || []).map((x) => `<details class="role"><summary>${esc(x.name)}</summary><p>${esc(x.why)}</p>${esc(x.finding)}${(x.related || []).map((id) => button("node", item(a.requirements || [], id)?.title || id, "link", id, "memory-link")).join("")}</details>`).join("")}</section>`
    : "";
  let privacy = `<div class="info">${icon("shield-check")}<span>Guest projects belong to this browser session. Export a copy before clearing your cookies.</span></div>`;
  $("#insights").innerHTML =
    readiness + (tab === "request" ? memory + roles : roles + memory) + privacy;
}
function attachments(reply) {
  return p.sources
    .filter(
      (s) => s.filename && !s.removed && !!s.reply === reply && !s.submitted,
    )
    .map(
      (s) =>
        `<div class="attach">${button("file", s.original_name || s.filename, s.kind === "image" ? "image" : "paperclip", s.id, "filebtn")}<small>${s.kind === "image" ? (s.text ? "OCR · unverified" : "Vision pending") : s.kind === "transcript" ? "Transcribed" : "Text extracted"}</small>${tool("remove", "x", "Remove attachment", s.id)}</div>`,
    )
    .join("");
}
function composer(reply = false) {
  const field = reply ? "reply" : "message";
  return `<div class="composer">
 <textarea id="${field}" aria-label="${reply ? "Client reply" : "Project request"}" rows="${reply ? 4 : 5}" maxlength="20000" placeholder="${reply ? "Paste a reply from your client…" : "Describe your project, paste a conversation, or add a follow-up…"}">${esc(drafts[field])}</textarea>
 ${attachments(reply)}
 <div class="bar"><div class="actions">${button("upload", "Attach", "paperclip", field, "minor")}${statusInfo.speech && !p.demo ? tool("record", recorder ? "square" : "mic", "Record or stop voice note", field) : ""}</div>
 ${reply ? button("submit-reply", "Review reply", "arrow-right", "", "action tiny blue") : button("send", "Add message", "arrow-up", "", "action tiny")}</div>
 </div><div class="formats">TXT · ${statusInfo.max_mb} MB per file (paste PDF or DOCX text directly)${statusInfo.speech && !p.demo ? " · Audio is sent for transcription on upload." : ""}</div>`;
}
function requestView() {
  let conversation = p.sources.filter(
    (s) => !s.filename && !s.reply && !s.removed,
  );
  return (
    heading(
      "Project request",
      "Add the original request and any details you already have.",
    ) +
    (conversation.length
      ? `<section class="thread">${conversation.map((s) => `<article class="message"><div class="bar"><b>${esc(s.kind === "message" ? "You" : s.kind === "suggestion" ? "Assistant question" : s.kind)}${s.hint ? " · " + esc(s.hint) : ""}</b><small>${when(s.at)}</small></div><div class="preserve">${esc(s.text)}</div></article>`).join("")}</section>`
      : `<div class="intro"><div class="spark">${icon("sparkles")}</div><h2>What are you building?</h2><p>Start with a rough idea. You can fill in the gaps later.</p></div>`) +
    composer() +
    `<div class="analyse-row"><p>${live() ? "Analysis may share this request and its files with Gemini while live mode is active." : ""}</p>${button("analyse", "Analyse Project", "sparkles", "", "action blue")}</div>` +
    '<div id="live-hint" aria-live="polite"></div>' +
    (p.hints?.length
      ? `<section class="panel suggestions"><h3>Details worth adding</h3>${p.hints.map((h) => `<div class="bar"><span>${esc(h.text)}</span>${button("answer", "Answer", "", h.id, "linkish")}${tool("add-hint", "plus", "Add question to conversation", h.id)}${tool("dismiss", "x", "Dismiss suggestion", h.id)}</div>`).join("")}</section>`
      : "") +
    (!p.analysis && !p.demo
      ? button(
          "demo",
          "Explore an example project",
          "play",
          "",
          "minor demo-link",
        )
      : "")
  );
}
function conflictKindLabel(r) {
  if (r.conflict_kind === "possible_dependency") return "Possible dependency problem";
  return "Verified contradiction";
}
function findConflictForEdge(edge) {
  if (edge.conflict_id) {
    const direct = item(p.analysis?.requirements || [], edge.conflict_id);
    if (direct && direct.status === "conflicting") return direct;
  }
  return (p.analysis?.requirements || []).find(
    (r) =>
      r.status === "conflicting" &&
      (r.id === edge.source ||
        r.id === edge.target ||
        (r.sides?.a?.id && [edge.source, edge.target].includes(r.sides.a.id) &&
          r.sides?.b?.id && [edge.source, edge.target].includes(r.sides.b.id))),
  );
}
function requirement(r, actions = true) {
  const vLabel =
    r.manual_confirmed
      ? "Manual confirmation"
      : r.status === "missing"
        ? ""
        : verifLabels[r.verification_status] || "";
  const tags = [
    r.area,
    r.status === "conflicting" ? conflictKindLabel(r) : "",
    r.polarity === "optional" ? "Optional" : "",
    r.kept ? "Kept as possibility" : "",
    r.phase ? "Phase: " + r.phase : "",
    r.role ? "Role: " + r.role : "",
    vLabel,
  ]
    .filter(Boolean)
    .join(" · ");
  const editSupportNote =
    r.edit_support && r.edit_support.status
      ? `<p><small><b>Edited check (${esc(r.edit_support.status)})</b> · ${esc(r.edit_support.reason)}</small></p>`
      : "";
  const origDiffers =
    r.manual && r.original_wording && r.original_wording !== r.description
      ? `<p><small><b>Original wording</b> · “${esc(r.original_wording)}”</small></p>`
      : "";
  let conflictSidesHtml = "";
  if (r.status === "conflicting" && (r.sides?.a || r.sides?.b)) {
    const affectedNames = [
      ...new Set([
        ...(r.affected_ids || []),
        ...(p.analysis?.relationships || [])
          .filter((e) => [r.id, r.sides?.a?.id, r.sides?.b?.id].includes(e.source) || [r.id, r.sides?.a?.id, r.sides?.b?.id].includes(e.target))
          .flatMap((e) => [e.source, e.target]),
      ]),
    ]
      .filter((id) => id && id !== r.id)
      .map((id) => item(nodes(), id)?.title || item(p.analysis?.requirements || [], id)?.title)
      .filter(Boolean);
    const sideBlock = (lbl, side) =>
      side
        ? `<div class="panel mb-2"><small><b>${lbl}</b> · ${esc(side.title)} (${esc(side.status)})${side.phase ? " · Phase: " + esc(side.phase) : ""}${side.role ? " · Role: " + esc(side.role) : ""}</small><p class="preserve mb-1">${esc(side.description)}</p>${sourceButtons(side.evidence || [], side.id || r.id)}</div>`
        : "";
    conflictSidesHtml = `<div class="mt-2">${sideBlock("Statement A", r.sides.a)}${sideBlock("Statement B", r.sides.b)}${r.incompatibility ? `<p><small><b>Incompatibility</b> · ${esc(r.incompatibility)}</small></p>` : ""}${affectedNames.length ? `<p><small><b>Affected items</b> · ${esc(affectedNames.join(", "))}</small></p>` : ""}</div>`;
  }
  const resolvedNote =
    r.resolved_conflict && r.resolution
      ? `<p><small><b>Resolution</b> · ${esc(r.resolution.label)} — ${esc(r.resolution.reason)}</small></p>`
      : "";
  const headerTools = actions
    ? `<div class="actions">${tool("impact", "git-fork", "View impact", r.id)}${tool("edit-req", "pencil", "Edit requirement", r.id)}</div>`
    : "";
  return `<article class="panel req"><div class="bar"><div>${badge(r.status, r.status === "conflicting" ? conflictKindLabel(r) : "")} <small>${esc(tags)}</small></div>${headerTools}</div>
 <h3>${esc(r.title)}</h3><p class="preserve">${esc(r.description)}</p>
 ${conflictSidesHtml}
 ${resolvedNote}
 ${r.vague_phrase ? "<p><small><b>Vague phrase</b> · “" + esc(r.vague_phrase) + "”</small></p>" : ""}
 ${r.normalized ? "<p><small><b>Meaning</b> · " + esc(r.normalized) + "</small></p>" : ""}
 ${r.conditions ? "<p><small><b>Condition</b> · " + esc(r.conditions) + "</small></p>" : ""}
 ${origDiffers}
 ${editSupportNote}
 ${r.rejected_reason && !r.resolved_conflict ? "<p><small><b>Rejection reason</b> · " + esc(r.rejected_reason) + "</small></p>" : ""}
 ${r.reason && r.reason !== r.description && r.reason !== r.incompatibility ? "<p>" + esc(r.reason) + "</p>" : ""}
 ${r.impact && r.impact !== r.reason ? "<p><b>Potential impact</b> · " + esc(r.impact) + "</p>" : ""}
 ${r.question && ["missing", "inferred", "unclear", "conflicting"].includes(r.status) ? "<b>" + esc(r.question) + "</b>" : ""}
 ${r.manual_confirmed && !(r.evidence || []).length ? "<p><small>Manually confirmed by editor — no client quote attached.</small></p>" : ""}
 ${!conflictSidesHtml ? sourceButtons(r.evidence || [], r.id) : ""}
 ${r.status === "conflicting" && actions ? '<div class="actions mt-3">' + button("resolve-conflict", "Resolve conflict", "git-branch", r.id, "action tiny blue") + button("focus-node", "View in graph", "workflow", r.id) + "</div>" : ""}
 ${r.status === "inferred" && actions ? '<div class="actions mt-3">' + button("confirm", "Confirm", "check", r.id) + button("keep", "Keep as possibility", "lightbulb", r.id) + button("reject-req", "Reject", "x", r.id) + "</div>" : ""}</article>`;
}
function reviewView() {
  const a = p.analysis;
  return (
    heading(
      "Requirement review",
      a.domain,
      button("go", "View brief", "file-text", "brief"),
    ) +
    `<div class="filters">${Object.keys(labels)
      .filter(
        (key) =>
          key !== "rejected" || a.requirements.some((v) => v.status === key),
      )
      .map((k) =>
        button(
          "filter",
          labels[k] + " " + a.requirements.filter((r) => r.status === k).length,
          symbols[k],
          k,
          "chip " + (filter === k ? "selected " + k : ""),
        ),
      )
      .join("")}</div>` +
    (a.requirements
      .filter((r) => r.status === filter)
      .map((r) => requirement(r))
      .join("") ||
      `<div class="panel empty">No ${labels[filter].toLowerCase()} items in this project.</div>`)
  );
}
function graphView() {
  const focused = focusedNodeId ? item(nodes(), focusedNodeId) : null;
  const focusBar = focused
    ? `<div class="bar mb-2"><small><b>Focused on:</b> ${esc(focused.title)} and direct connections</small>${button("focus-clear", "Show full overview", "maximize-2", "", "action tiny blue")}</div>`
    : "";
  return (
    heading(
      "Relationships",
      "Select a requirement or connection to explore prerequisites, impacts, and conflicts.",
      (focused ? button("focus-clear", "Full overview", "maximize-2") : "") +
        button(
          "toggle-list",
          listMode ? "Graph" : "List",
          listMode ? "workflow" : "list",
        ),
    ) +
    `<div class="panel graph-panel">${focusBar}<div class="actions"><input id="find-node" type="search" aria-label="Search nodes" placeholder="Search nodes"><select id="edge-filter" aria-label="Relationship type">${["all", "impact", "dependency", "shared", "conflict", "delivery"].map((k) => '<option value="' + k + '">' + (k === "all" ? "All relationships" : k) + "</option>").join("")}</select>
 ${listMode ? "" : tool("zoom-in", "plus", "Zoom in") + tool("zoom-out", "minus", "Zoom out") + tool("fit", "maximize", "Fit graph")}</div>
 <div id="map"></div><div id="map-detail"></div></div>`
  );
}
function openEdgeModal(edge) {
  const srcName = item(nodes(), edge.source)?.title || edge.source;
  const tgtName = item(nodes(), edge.target)?.title || edge.target;
  const conflictReq = edge.type === "conflict" ? findConflictForEdge(edge) : null;
  const verifLabel = edge.status === "confirmed" ? "Verified relationship" : "Inferred relationship";
  modal(
    `${srcName} → ${tgtName}`,
    `<p><small><b>Direction</b> · ${esc(srcName)} (prerequisite / source) → ${esc(tgtName)} (downstream / target)</small></p>
 <p>${badge(edge.type === "conflict" ? "conflicting" : edge.status === "confirmed" ? "confirmed" : "inferred", verifLabel)} <small>${esc(edge.type)}${edge.conflict_kind ? " · " + esc(edge.conflict_kind === "possible_dependency" ? "Possible dependency problem" : "Verified contradiction") : ""}</small></p>
 <p>${esc(edge.reason)}</p>
 ${sourceButtons(edge.evidence || [])}
 <div class="actions mt-3">${conflictReq ? button("resolve-conflict", "Resolve conflict", "git-branch", conflictReq.id, "action tiny blue") : ""}${button("focus-node", "Focus source", "focus", edge.source)}${button("focus-node", "Focus target", "focus", edge.target)}</div>`,
  );
}
function graph() {
  if (cy) cy.destroy();
  cy = null;
  const kind = $("#edge-filter").value;
  const q = $("#find-node").value.trim().toLowerCase();
  const allNodes = nodes();
  const allEdges = p.analysis.relationships || [];
  let matching = allNodes.filter((n) => n.title.toLowerCase().includes(q));
  if (focusedNodeId && !allNodes.some((n) => n.id === focusedNodeId)) {
    focusedNodeId = "";
  }
  const edges = allEdges.filter((e) => {
    if (kind !== "all" && e.type !== kind) return false;
    if (focusedNodeId) {
      if (e.source !== focusedNodeId && e.target !== focusedNodeId) return false;
    }
    return matching.some((n) => e.source === n.id || e.target === n.id);
  });
  const ids = new Set(edges.flatMap((e) => [e.source, e.target]));
  if (focusedNodeId) ids.add(focusedNodeId);
  const visible = allNodes.filter((n) => {
    if (focusedNodeId) return ids.has(n.id) && (!q || matching.includes(n) || n.id === focusedNodeId);
    return (
      ids.has(n.id) ||
      ((q || !edges.length || listMode) && kind === "all" && matching.includes(n))
    );
  });
  const host = $("#map");
  host.innerHTML = "";
  $("#map-detail").textContent = "";
  host.className = listMode ? "map-list" : "";
  const edgeTitle = (e) =>
    (item(allNodes, e.source)?.title || e.source) +
    " → " +
    (item(allNodes, e.target)?.title || e.target);
  if (!visible.length) {
    host.textContent = allNodes.length
      ? "No matching relationships. Try another search or filter."
      : "No requirements or deliverables to display yet.";
    return;
  }
  if (listMode) {
    const nodesHtml = visible
      .map((n) => {
        const conflictBtn =
          n.status === "conflicting"
            ? button("resolve-conflict", "Resolve conflict", "git-branch", n.id, "action tiny blue")
            : "";
        return `<article class="panel req"><div class="bar"><div><b>${esc(n.title)}</b><br><small>${esc(n.status)}${n.area ? " · " + esc(n.area) : ""}</small></div><div class="actions">${button("node", "Inspect", "eye", n.id)}${button("focus-node", "Focus", "focus", n.id)}${button("impact", "Impact", "git-fork", n.id)}${conflictBtn}</div></div></article>`;
      })
      .join("");
    const edgesHtml = edges
      .map((e) => {
        const conflictReq = e.type === "conflict" ? findConflictForEdge(e) : null;
        return `<article class="req panel"><h3>${esc(edgeTitle(e))}</h3><small>${esc(e.type)} · ${e.status === "confirmed" ? "verified" : "inferred"} · source → downstream</small><p>${esc(e.reason)}</p>${sourceButtons(e.evidence || [])}${conflictReq ? `<div class="actions mt-2">${button("resolve-conflict", "Resolve conflict", "git-branch", conflictReq.id, "action tiny blue")}</div>` : ""}</article>`;
      })
      .join("");
    host.innerHTML = nodesHtml + (edgesHtml ? `<h3 class="mt-3">Connections</h3>${edgesHtml}` : "");
    icons();
    return;
  }
  const colors = {
    confirmed: "#22a479",
    unclear: "#e7a024",
    missing: "#eb6268",
    inferred: "#9264e9",
    excluded: "#98a2b6",
    conflicting: "#ed7826",
  };
  const edgeColors = {
    conflict: "#ed7826",
    delivery: "#22a479",
    dependency: "#4e72f1",
    impact: "#64748b",
    shared: "#8b5cf6",
  };
  const layoutConfig =
    visible.length <= 1 || edges.length === 0
      ? { name: "grid", padding: 36, avoidOverlap: true }
      : visible.length > 18
        ? {
            name: "cose",
            animate: false,
            padding: 40,
            nodeRepulsion: 18000,
            idealEdgeLength: 160,
            avoidOverlap: true,
          }
        : {
            name: "breadthfirst",
            directed: true,
            spacingFactor: 1.45,
            padding: 36,
            avoidOverlap: true,
          };
  cy = cytoscape({
    container: host,
    minZoom: 0.16,
    maxZoom: 2.7,
    layout: layoutConfig,
    elements: [
      ...visible.map((n) => ({
        data: {
          id: n.id,
          label: n.title.slice(0, 40) + "\n" + n.status,
          color: colors[n.status] || "#4e72f1",
        },
      })),
      ...edges.map((e, i) => ({
        data: {
          ...e,
          id: "edge-" + i,
          label: e.type,
          lineColor: edgeColors[e.type] || "#97abcc",
        },
      })),
    ],
    style: [
      {
        selector: "node",
        style: {
          label: "data(label)",
          "font-size": 11,
          "text-wrap": "wrap",
          "text-max-width": 132,
          "font-family": "Inter",
          "text-valign": "center",
          "background-color": "#fff",
          "border-color": "data(color)",
          "border-width": 2.2,
          color: "#142449",
          shape: "roundrectangle",
          width: 154,
          height: 76,
        },
      },
      {
        selector: "edge",
        style: {
          label: "data(label)",
          "font-size": 10,
          "text-rotation": "autorotate",
          "text-background-opacity": 1,
          "text-background-color": "white",
          "text-background-padding": 2,
          color: "#546685",
          "line-color": "data(lineColor)",
          width: 1.8,
          "target-arrow-shape": "triangle",
          "target-arrow-color": "data(lineColor)",
          "curve-style": "bezier",
        },
      },
      {
        selector: 'edge[type="conflict"]',
        style: { width: 2.6 },
      },
      {
        selector: 'edge[status="inferred"]',
        style: { "line-style": "dashed" },
      },
      {
        selector: ":selected",
        style: { "border-width": 4, "line-color": "#2257fa" },
      },
    ],
  });
  cy.on("tap", "node", (evt) => nodeInfo(evt.target.id()));
  cy.on("tap", "edge", (evt) => openEdgeModal(evt.target.data()));
  if (q) {
    const matchedEls = cy.nodes().filter((ele) => matching.some((m) => m.id === ele.id()));
    if (matchedEls.length) {
      matchedEls.select();
      cy.fit(matchedEls, 72);
    }
  }
  const detailParts = [];
  if (focusedNodeId) {
    detailParts.push("Showing focused neighborhood. Click Full overview to see all nodes.");
  }
  detailParts.push(
    edges.length
      ? "Solid lines are verified; dashed lines are inferred. Orange lines mark conflicts."
      : "No dependencies identified. These items are independent in the current analysis.",
  );
  $("#map-detail").textContent = detailParts.join(" ");
}
function nodeInfo(id) {
  const n = item(nodes(), id) || item(p.analysis.requirements, id);
  if (!n) return;
  const allRels = p.analysis.relationships || [];
  const prerequisites = allRels.filter((e) => e.target === id);
  const downstream = allRels.filter((e) => e.source === id);
  const edgeItem = (e, otherId) => {
    const conflictReq = e.type === "conflict" ? findConflictForEdge(e) : null;
    const otherTitle = item(nodes(), otherId)?.title || otherId;
    return `<p><b>${esc(otherTitle)}</b> · <small>${esc(e.type)} · ${e.status === "confirmed" ? "verified" : "inferred"}</small><br>${esc(e.reason)}${conflictReq ? `<br>${button("resolve-conflict", "Resolve conflict", "git-branch", conflictReq.id, "linkish")}` : ""}</p>`;
  };
  const actionsHtml = `<div class="actions mb-3">${button("focus-node", "Focus connections", "focus", id, "action tiny")}${button("impact", "View impact", "git-fork", id, "action tiny")}${n.status === "conflicting" ? button("resolve-conflict", "Resolve conflict", "git-branch", id, "action tiny blue") : ""}</div>`;
  modal(
    n.title,
    actionsHtml +
      requirement(n, false) +
      "<h3>Prerequisites (incoming)</h3>" +
      (prerequisites.map((e) => edgeItem(e, e.source)).join("") || "<p>No prerequisites linked.</p>") +
      "<h3>Possible downstream impacts (outgoing)</h3>" +
      (downstream.map((e) => edgeItem(e, e.target)).join("") || "<p>No downstream impacts linked.</p>"),
  );
}
function clarifyView() {
  let changes = p.changes.slice().reverse();
  let questions = p.questions.filter((q) => q.status !== "removed");
  return (
    heading(
      "Client clarification",
      "Review the client’s reply before applying any changes.",
      button("copy-questions", "Copy all", "copy"),
    ) +
    `<h3>Client reply</h3>${composer(true)}
 <div id="proposals">${changes
   .map(
     (
       c,
     ) => `<article class="panel req"><small>${esc(c.decision)} · ${esc(c.area)}</small><h3>${esc(c.title)}</h3><p><b>Previous</b> · ${esc(c.before?.description || "Not specified")}</p><p><b>Proposed</b> · ${esc(c.description)} (${c.status})</p><p>${esc(c.reason)}</p><p><b>Potential impact</b> · ${esc(c.impact)}</p><p><b>Affected</b> · ${esc([c.before?.title || c.title, ...p.analysis.relationships.filter((e) => [e.source, e.target].includes(c.related)).map((e) => item(nodes(), e.source === c.related ? e.target : e.source)?.title)].filter(Boolean).join(", "))}</p>${sourceButtons(c.evidence ? [c.evidence] : [])}
 ${c.decision === "pending" ? '<div class="actions mt-3">' + button("accept", "Accept", "check", c.id, "action tiny blue") + button("edit-change", "Edit and accept", "pencil", c.id) + button("reject", "Reject", "x", c.id) + "</div>" : ""}</article>`,
   )
   .join("")}</div>
 <details class="mb-4"><summary>Original replies</summary>${
   p.sources
     .filter((s) => s.reply && s.submitted)
     .map((s) =>
       button("file", s.filename || s.text, "quote", s.id, "memory-link"),
     )
     .join("") || "No replies yet."
 }</details>
 <h2>Questions</h2>${
   questions
     .map(
       (
         q,
       ) => `<article class="panel req"><small>${esc(q.priority)} priority · ${esc(q.status)} · ${esc(item(p.analysis.requirements, q.related)?.title || "")}</small><h3>${esc(q.text)}</h3><p>${esc(q.reason)}</p><div class="actions">
 ${button("answered", q.status === "open" ? "Mark answered" : "Reopen", "check", q.id)}${tool("edit-q", "pencil", "Edit question", q.id)}${tool("copy-q", "copy", "Copy question", q.id)}${button("simplify", "Simplify", "", q.id, "minor")}${tool("regenerate", "refresh-cw", "Regenerate question", q.id)}${tool("remove-q", "trash-2", "Remove question", q.id)}</div></article>`,
     )
     .join("") || "<p>No questions to resolve.</p>"
 }`
  );
}
function checklist(preview = false) {
  const rowsAll = p.deliverables || [];
  if (preview) {
    if (!rowsAll.length) return "";
    return `<section class="checklist mt-4"><h2>Deliverables checklist</h2><div class="table-responsive"><table class="table table-sm"><thead><tr><th>Done</th><th>Deliverable</th><th>Status</th><th>Description</th></tr></thead><tbody>${rowsAll.map((d) => `<tr><td>${d.done ? "Yes" : "No"}</td><td><b>${esc(d.title)}</b></td><td>${esc(d.status)}</td><td>${esc(d.description || "")}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  return `<section class="checklist"><div class="bar"><h2>Deliverables checklist</h2>${tool("copy-check", "copy", "Copy checklist") + button("new-output", "Add", "plus")}</div>
 ${
   ["confirmed", "proposed", "pending"]
     .map((st) => {
       let rows = rowsAll.filter((d) => d.status === st);
       return rows.length
         ? `<h3>${st}</h3>${rows.map((d) => `<div class="output"><input type="checkbox" aria-label="Complete ${esc(d.title)}" data-done="${d.id}" ${d.done ? "checked" : ""}><div><b>${esc(d.title)}</b><p>${esc(d.description)}</p><small>${esc(item(p.analysis?.requirements || [], d.related)?.title || "No linked requirement")}${d.manual ? " · Manual item" : ""}</small></div>${tool("edit-output", "pencil", "Edit deliverable", d.id) + tool("remove-output", "trash-2", "Remove deliverable", d.id)}</div>`).join("")}`
         : "";
     })
     .join("") || "<p>No deliverables yet.</p>"
 }</section>`;
}
function sectionTools(s) {
  if (s.id === "instruction") {
    return (
      tool("copy-section", "copy", "Copy project instruction", s.id) +
      tool(
        "regen-section",
        "refresh-cw",
        "Compare with latest generated details",
        s.id,
      ) +
      (live() ? tool("rewrite", "sparkles", "Rewrite with AI", s.id) : "") +
      tool(
        "copy-document",
        "files",
        "Copy the full proposal with all sections",
        s.id,
      )
    );
  }
  return (
    tool("copy-section", "copy", "Copy section", s.id) +
    tool("regen-section", "refresh-cw", "Review generated section", s.id) +
    (live() && !["request", "references"].includes(s.id)
      ? tool("rewrite", "sparkles", "Rewrite with AI", s.id)
      : "")
  );
}
function briefView(preview = false) {
  const view = preview ? "proposal" : briefPane;
  const staleSections = (p.brief || []).filter((s) => s.changed);
  const hasDraftIssues =
    staleSections.length > 0 ||
    (p.analysis?.requirements || []).some((r) => ["conflicting", "missing", "unclear"].includes(r.status)) ||
    (p.changes || []).some((c) => c.decision === "pending");
  const toolbar = preview
    ? ""
    : heading(
        "Final brief",
        "Edit any section directly. Your changes save automatically.",
      ) +
      '<div class="brief-switch" role="group" aria-label="Final brief views">' +
      [
        ["proposal", "Proposal", "file-text"],
        ["notes", "Notes & sources", "notebook-text"],
        ["checklist", "Checklist", "list-checks"],
      ]
        .map(
          ([key, name, ico]) =>
            `<button data-act="brief-pane" data-id="${key}" aria-pressed="${view === key}">${icon(ico)}${name}</button>`,
        )
        .join("") +
      "</div>";
  if (view === "checklist")
    return toolbar + '<div class="paper">' + checklist() + "</div>";
  const notes = view === "notes";
  const controls = preview
    ? ""
    : '<div class="actions toolbar">' +
      (notes
        ? button("check-brief", "Check brief", "shield-alert") +
          button("copy-notes", "Copy notes", "copy") +
          button("pdf", "PDF with notes", "download") +
          button("docx", "DOCX with notes", "download")
        : button("check-brief", "Check brief", "shield-alert") +
          button("preview", "Preview", "eye") +
          button(
            "copy-brief",
            "Copy brief",
            "copy",
            "",
            "action tiny",
            "Copy brief as a single project instruction",
          ) +
          button("pdf", "PDF", "download") +
          button("docx", "DOCX", "download")) +
      "</div>";
  const draftBanner =
    staleSections.length && !preview
      ? `<div class="banner warn">${staleSections.length} manually edited section(s) differ from the latest project details. Review before copying or exporting.</div>`
      : hasDraftIssues && !preview
        ? `<div class="banner">Draft status — pending details or conflicts remain. You can still export this as a marked Draft. ${button("check-brief", "Check brief", "", "", "linkish")}</div>`
        : "";
  const sections = p.brief.filter((s) => !!s.supporting === notes);
  const sectionsHTML = sections
    .map(
      (
        s,
      ) => `<section class="section" data-brief-section="${esc(s.id)}"><div class="bar"><h3>${esc(s.title)}</h3>${preview ? "" : sectionTools(s)}</div>
 ${s.previous && !preview && !s.changed ? button("previous-instruction", "Compare previous draft", "git-compare", s.id, "linkish") : ""}
 ${s.changed && !preview ? button("regen-section", "Project updated · Compare (Keep mine / Use updated / Merge)", "git-compare", s.id, "linkish") : ""}
 ${preview ? '<div class="preserve text-break">' + esc(s.text) + "</div>" : `<textarea rows="1" data-section="${s.id}" aria-label="${esc(s.title)}">${esc(edits[s.id] ?? s.text)}</textarea>`}</section>`,
    )
    .join("");
  const previewExtra = preview ? checklist(true) : "";
  return (
    toolbar +
    draftBanner +
    controls +
    `<div class="paper ${notes ? "notes-pane" : ""}"><div class="paperhead"><img width="22" src="${assetsHref}images/mark.svg" alt="">BriefReady <small>${notes ? "Project notes" : hasDraftIssues ? "Draft project brief" : "Project brief"}</small></div>${sectionsHTML || "<p>There are no supporting notes yet.</p>"}${previewExtra}</div>`
  );
}

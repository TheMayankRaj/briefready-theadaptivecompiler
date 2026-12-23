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
const sourceButtons = (refs) =>
  (refs || [])
    .map((e) => {
      if (!e) return "";
      const s = item(p.sources, e.source);
      if (!s) return "";
      const index = allEvidence.push(e) - 1;
      return `<button class="proof" data-act="source" data-id="${index}"><span>${icon("quote")} ${esc(sourceName(s))} ${e.page ? " · Page " + e.page : ""} ${s.removed ? " · Archived" : ""} ${icon("arrow-up-right")}</span>${e.visual ? "Visual interpretation" : esc(e.quote)}</button>`;
    })
    .join("");
const nodes = () => [
  ...p.analysis.requirements.filter((r) => r.status !== "rejected"),
  ...p.deliverables,
];
function renderInsights() {
  let a = p.analysis;
  let readiness = a
    ? `<section class="panel"><div class="bar"><h3>Brief readiness</h3><strong class="percent">${a.score}%</strong></div>
 <progress max="100" value="${a.score}"></progress>
 <p>${Object.values(a.areas).filter((v) => v === "defined").length} of ${Object.keys(a.areas).length} areas defined. Each counts equally.</p>
 <details><summary>See breakdown</summary>${Object.entries(a.areas)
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
      ? `<section class="thread">${conversation.map((s) => `<article class="message"><div class="bar"><b>${esc(s.kind === "message" ? "You" : s.kind)}${s.hint ? " · " + esc(s.hint) : ""}</b><small>${when(s.at)}</small></div><div class="preserve">${esc(s.text)}</div></article>`).join("")}</section>`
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
function requirement(r, actions = true) {
  return `<article class="panel req"><div class="bar"><div>${badge(r.status)} <small>${esc(r.area)} ${r.kept ? " · Kept as possibility" : ""}</small></div>${actions ? tool("edit-req", "pencil", "Edit requirement", r.id) : ""}</div>
 <h3>${esc(r.title)}</h3><p class="preserve">${esc(r.description)}</p>
 ${r.reason && r.reason !== r.description ? "<p>" + esc(r.reason) + "</p>" : ""}
 ${r.impact && r.impact !== r.reason ? "<p><b>Potential impact</b> · " + esc(r.impact) + "</p>" : ""}
 ${r.question && ["missing", "inferred", "unclear", "conflicting"].includes(r.status) ? "<b>" + esc(r.question) + "</b>" : ""}
 ${sourceButtons(r.evidence || [])}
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
  return (
    heading(
      "Relationships",
      "Select a requirement or connection to explore its impact.",
      button(
        "toggle-list",
        listMode ? "Graph" : "List",
        listMode ? "workflow" : "list",
      ),
    ) +
    `<div class="panel graph-panel"><div class="actions"><input id="find-node" type="search" aria-label="Search nodes" placeholder="Search nodes"><select id="edge-filter" aria-label="Relationship type">${["all", "impact", "dependency", "shared", "conflict", "delivery"].map((k) => '<option value="' + k + '">' + (k === "all" ? "All relationships" : k) + "</option>").join("")}</select>
 ${listMode ? "" : tool("zoom-in", "plus", "Zoom in") + tool("zoom-out", "minus", "Zoom out") + tool("fit", "maximize", "Fit graph")}</div>
 <div id="map"></div><div id="map-detail"></div></div>`
  );
}
function graph() {
  if (cy) cy.destroy();
  cy = null;
  const kind = $("#edge-filter").value;
  const q = $("#find-node").value.toLowerCase();
  const matching = nodes().filter((n) => n.title.toLowerCase().includes(q));
  const edges = p.analysis.relationships.filter(
    (e) =>
      (kind === "all" || e.type === kind) &&
      matching.some((n) => [e.source, e.target].includes(n.id)),
  );
  const ids = new Set(edges.flatMap((e) => [e.source, e.target]));
  const visible = nodes().filter(
    (n) =>
      ids.has(n.id) ||
      ((q || !edges.length || listMode) &&
        kind === "all" &&
        matching.includes(n)),
  );
  const host = $("#map");
  host.innerHTML = "";
  $("#map-detail").textContent = "";
  host.className = listMode ? "map-list" : "";
  const edgeTitle = (e) =>
    (item(nodes(), e.source)?.title || e.source) +
    " → " +
    (item(nodes(), e.target)?.title || e.target);
  if (!visible.length) {
    host.textContent = "No matching relationships. Try another filter.";
    return;
  }
  if (listMode) {
    host.innerHTML =
      visible
        .map((n) =>
          button(
            "node",
            n.title + " · " + n.status,
            "box",
            n.id,
            "memory-link",
          ),
        )
        .join("") +
      edges
        .map(
          (e) =>
            `<article class="req"><h3>${esc(edgeTitle(e))}</h3><small>${esc(e.type)} · ${e.status}</small><p>${esc(e.reason)}</p></article>`,
        )
        .join("");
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
  cy = cytoscape({
    container: host,
    minZoom: 0.16,
    maxZoom: 2.7,
    layout: {
      name: "breadthfirst",
      directed: true,
      spacingFactor: 1.1,
      padding: 18,
      avoidOverlap: true,
    },
    elements: [
      ...visible.map((n) => ({
        data: {
          id: n.id,
          label: n.title.slice(0, 42) + "\n" + n.status,
          color: colors[n.status] || "#4e72f1",
        },
      })),
      ...edges.map((e, i) => ({
        data: { ...e, id: "edge-" + i, label: e.type },
      })),
    ],
    style: [
      {
        selector: "node",
        style: {
          label: "data(label)",
          "font-size": 12,
          "text-wrap": "wrap",
          "text-max-width": 126,
          "font-family": "Inter",
          "text-valign": "center",
          "background-color": "#fff",
          "border-color": "data(color)",
          "border-width": 2,
          color: "#142449",
          shape: "roundrectangle",
          width: 146,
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
          color: "#546685",
          "line-color": "#97abcc",
          width: 1.6,
          "target-arrow-shape": "triangle",
          "target-arrow-color": "#97abcc",
          "curve-style": "bezier",
        },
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
  cy.on("tap", "edge", (evt) => {
    let edge = evt.target.data();
    modal(
      edgeTitle(edge),
      `<p>${edge.status} · ${edge.type}</p><p>${esc(edge.reason)}</p>${sourceButtons(edge.evidence || [])}`,
    );
  });
  $("#map-detail").textContent = edges.length
    ? "Dashed lines are inferred. Select a connection or open List for all items."
    : "No dependencies identified. These items are independent in the current analysis.";
}
function nodeInfo(id) {
  const n = item(nodes(), id) || item(p.analysis.requirements, id);
  if (!n) return;
  const related = p.analysis.relationships.filter((e) =>
    [e.source, e.target].includes(id),
  );
  modal(
    n.title,
    requirement(n, false) +
      "<h3>Potential impacts</h3>" +
      (related
        .map(
          (e) =>
            `<p><b>${esc(item(nodes(), e.source)?.title || e.source)} → ${esc(item(nodes(), e.target)?.title || e.target)}</b><br>${e.type} · ${e.status}<br>${esc(e.reason)}</p>`,
        )
        .join("") || "No linked items."),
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
  return `<section class="checklist"><div class="bar"><h2>Deliverables checklist</h2>${preview ? "" : tool("copy-check", "copy", "Copy checklist") + button("new-output", "Add", "plus")}</div>
 ${
   ["confirmed", "proposed", "pending"]
     .map((st) => {
       let rows = (p.deliverables || []).filter((d) => d.status === st);
       return rows.length
         ? `<h3>${st}</h3>${rows.map((d) => `<div class="output"><input type="checkbox" aria-label="Complete ${esc(d.title)}" data-done="${d.id}" ${d.done ? "checked" : ""} ${preview ? "disabled" : ""}><div><b>${esc(d.title)}</b><p>${esc(d.description)}</p><small>${esc(item(p.analysis?.requirements || [], d.related)?.title || "No linked requirement")}</small></div>${preview ? "" : tool("edit-output", "pencil", "Edit deliverable", d.id) + tool("remove-output", "trash-2", "Remove deliverable", d.id)}</div>`).join("")}`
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
        "Regenerate from the latest project details",
        s.id,
      ) +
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
        ? button("copy-notes", "Copy notes", "copy") +
          button("pdf", "PDF with notes", "download") +
          button("docx", "DOCX with notes", "download")
        : button("preview", "Preview", "eye") +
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
  const sections = p.brief.filter((s) => !!s.supporting === notes);
  const sectionsHTML = sections
    .map(
      (
        s,
      ) => `<section class="section"><div class="bar"><h3>${esc(s.title)}</h3>${preview ? "" : sectionTools(s)}</div>
 ${s.previous && !preview ? button("previous-instruction", "Compare previous draft", "git-compare", s.id, "linkish") : ""}
 ${s.changed && !preview ? button("regen-section", "Project updated · Compare changes", "git-compare", s.id, "linkish") : ""}
 ${preview ? '<div class="preserve">' + esc(s.text) + "</div>" : `<textarea rows="1" data-section="${s.id}" aria-label="${esc(s.title)}">${esc(edits[s.id] ?? s.text)}</textarea>`}</section>`,
    )
    .join("");
  return (
    toolbar +
    controls +
    `<div class="paper ${notes ? "notes-pane" : ""}"><div class="paperhead"><img width="22" src="${assetsHref}images/mark.svg" alt="">BriefReady <small>${notes ? "Project notes" : "Project brief"}</small></div>${sectionsHTML || "<p>There are no supporting notes yet.</p>"}</div>`
  );
}

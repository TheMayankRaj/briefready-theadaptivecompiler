const draftStore = new Map();
let hintTimer;
let p,
  tab = "request",
  briefPane = "proposal",
  statusInfo,
  projects = [],
  filter = "confirmed",
  allEvidence = [],
  drafts = {},
  edits = {},
  saveTimer,
  saving,
  cy,
  listMode = false,
  focusedNodeId = "",
  recorder,
  busy = false,
  modalSubmit;
const dialog = $("#dialog"),
  content = $("#content"),
  live = () => statusInfo.configured.length && statusInfo.mode === "gemini" && !p.demo;
const projectPath = () => "projects/" + p.id;
let lastFocusedEl = null;
function modal(title, html, submit, wide = false) {
  if (!dialog.open && document.activeElement instanceof HTMLElement) {
    lastFocusedEl = document.activeElement;
  }
  $("#modal-title").textContent = title;
  $("#modal").innerHTML = html;
  modalSubmit = submit;
  dialog.classList.toggle("wide", wide);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  icons();
  dialog.querySelector("textarea,input:not([type=hidden])")?.focus();
}
dialog.addEventListener("close", () => {
  if (lastFocusedEl && lastFocusedEl.isConnected) {
    lastFocusedEl.focus();
  }
  lastFocusedEl = null;
});
function form(title, fields, save, label = "Save changes") {
  modal(
    title,
    `<form id="edit-form">${fields}<div class="actions justify-content-end mt-3">${button("close", "Cancel")}<button class="action tiny blue">${label}</button></div></form>`,
    save,
  );
}
const field = (
  key,
  label,
  value = "",
  multi = false,
  limit = 4000,
  optional = false,
) =>
  `<label class="field">${label}${multi ? `<textarea name="${key}" rows="4" maxlength="${limit}" ${optional ? "" : "required"}>${esc(value)}</textarea>` : `<input name="${key}" maxlength="${limit}" value="${esc(value)}" ${optional ? "" : "required"}>`}</label>`;
const select = (key, label, choices, current) =>
  `<label class="field">${label}<select name="${key}">${choices.map(([k, t]) => `<option value="${esc(k)}" ${k === current ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
function activity(text) {
  $("#saved").hidden = !!text;
  $("#progress").hidden = !text;
  $("#task").textContent = text || "";
  $("#workhead").classList.toggle("working", !!text);
}
function showError(e) {
  if (dialog.open) {
    let n = $(".issue", dialog);
    if (!n) {
      n = document.createElement("div");
      n.className = "issue";
      n.role = "alert";
      $("#modal").prepend(n);
    }
    n.textContent = e.message;
    dialog.scrollTop = 0;
  } else notify(e.message, true);
}
async function perform(fn, el) {
  if (busy) return;
  busy = true;
  if (el) el.disabled = true;
  try {
    await fn();
  } catch (e) {
    showError(e);
  } finally {
    busy = false;
    activity();
    if (el) el.disabled = false;
  }
}
function sidebar() {
  $("#shell").classList.toggle(
    matchMedia("(max-width:900px)").matches ? "drawer" : "collapsed",
  );
}
function recent() {
  const q = $("#search").value.toLowerCase();
  $("#recents").innerHTML =
    projects
      .filter((x) => x.title.toLowerCase().includes(q))
      .map((x) =>
        button(
          "open",
          x.title,
          "file",
          x.id,
          "recent" + (x.id === p.id ? " active" : ""),
          x.title,
        ),
      )
      .join("") || "<small>No matching projects</small>";
  icons();
}
function saved(text = "Saved") {
  $("#saved").innerHTML =
    icon(text === "Saved" ? "circle-check" : "cloud") + " " + esc(text);
  icons();
}
function mode() {
  const statusLabel =
    statusInfo.configured.length && statusInfo.mode === "gemini"
      ? `${esc(statusInfo.provider)} · Live`
      : "Local mode";
  $("#provider").innerHTML = icon("radio") + " " + statusLabel;
  $("#mode").innerHTML =
    (p.demo
      ? '<div class="banner">Demo Mode — Example data. Live AI analysis is not connected.</div>'
      : "") +
    (p.dirty && p.analysis && tab !== "request"
      ? '<div class="banner warn">Request changed since analysis. ' +
        button("go", "Review request", "", "request", "linkish") +
        "</div>"
      : "");
}
function render() {
  if (cy) {
    cy.destroy();
    cy = null;
  }
  allEvidence = [];
  $("#name").textContent = p.title;
  mode();
  for (const b of $$("#steps button"))
    b.setAttribute("aria-current", b.dataset.id === tab ? "page" : "false");
  content.innerHTML =
    tab !== "request" && !p.analysis
      ? `<div class="panel empty"><h2>Start with the request</h2><p>Analyse your notes to unlock this step. You can generate a brief with open questions.</p>${button("go", "Go to request", "arrow-left", "request", "action blue")}</div>`
      : {
          request: requestView,
          review: reviewView,
          relationships: graphView,
          clarify: clarifyView,
          brief: briefView,
        }[tab]();
  renderInsights();
  if (tab === "relationships" && p.analysis) {
    graph();
    $("#edge-filter").onchange = graph;
    $("#find-node").oninput = graph;
  }
  if (tab === "brief") $$("textarea[data-section]").forEach(resize);
  const thread = $(".thread");
  if (thread) thread.scrollTop = thread.scrollHeight;
  const index = projects.findIndex((x) => x.id === p.id);
  if (index !== -1) projects[index].title = p.title;
  recent();
  saved(Object.keys(edits).length ? "Saving…" : "Saved");
}
function workspacePath() {
  const suffix = p.id + "/" + tab;
  return window.briefReadyCloud ? workspaceHref + "#" + suffix : workspaceHref + "/" + suffix;
}
function workspaceLocation() {
  return window.briefReadyCloud
    ? location.hash.slice(1).split("/")
    : location.pathname.split("/").slice(2);
}
function navigate(next, push = true) {
  if (recorder) throw Error("Stop recording before changing tabs.");
  if (tab !== next) briefPane = "proposal";
  tab = next;
  $("#shell").classList.remove("drawer");
  if (push) history.pushState({}, "", workspacePath());
  render();
  window.scrollTo(0, 0);
}
async function openProject(id, options = {}, step = "request", push = true) {
  if (recorder) throw Error("Stop recording first.");
  let next;
  let targetStep = steps.includes(step) ? step : "request";
  let shouldPush = push;
  if (id) {
    try {
      next = await api("projects/" + id);
    } catch (err) {
      if (err?.status !== 404) throw err;
      const existing = (await api("projects")).projects[0]?.id;
      next = existing
        ? await api("projects/" + existing)
        : await api("projects", "POST", options);
      targetStep = next.analysis ? targetStep : "request";
      shouldPush = false;
    }
  } else {
    next = await api("projects", "POST", options);
  }
  projects = (await api("projects")).projects;
  p = next;
  briefPane = "proposal";
  if (!draftStore.has(p.id)) draftStore.set(p.id, {});
  drafts = draftStore.get(p.id);
  edits = {};
  filter = "confirmed";
  listMode = false;
  focusedNodeId = "";
  $("#search").value = "";
  navigate(targetStep, shouldPush);
  if (!shouldPush) history.replaceState({}, "", workspacePath());
}
async function boot() {
  statusInfo = await api("settings/models");
  const qs = new URLSearchParams(location.search),
    [id, part] = workspaceLocation();
  let choose = id || undefined;
  const demo = qs.has("demo") || (!id && !qs.has("new") && statusInfo.demo);
  if (!choose && !demo && !qs.has("new"))
    choose = (await api("projects")).projects[0]?.id;
  const opts = { demo };
  if (qs.get("category")) opts.title = qs.get("category");
  await openProject(choose, opts, part || (demo ? "review" : "request"), false);
}
function resize(el) {
  el.style.height = "auto";
  el.style.height = el.scrollHeight + 3 + "px";
}
async function flush() {
  clearTimeout(saveTimer);
  if (saving) await saving;
  if (!Object.keys(edits).length) return;
  let changes = { ...edits };
  saving = api(projectPath() + "/brief", "PATCH", { sections: changes }, p.rev)
    .then((project) => {
      p = project;
      for (let [k, v] of Object.entries(changes))
        if (edits[k] === v) delete edits[k];
      saved(Object.keys(edits).length ? "Saving…" : "Saved");
    })
    .catch((e) => {
      saved("Retry save");
      throw e;
    })
    .finally(() => (saving = null));
  await saving;
  if (Object.keys(edits).length) await flush();
}
async function mutate(path, body = {}, method = "POST", redraw = true) {
  let result;
  try {
    result = await api(projectPath() + path, method, body, p.rev);
  } catch (err) {
    if (err?.status === 404 && (path === "" || path === "/messages" || path === "/analyse" || path === "/assistant")) {
      const savedDraft = drafts.message || "";
      const savedAssistant = drafts.assistant || "";
      await openProject(null, {}, "request", false);
      if (savedDraft) drafts.message = savedDraft;
      if (savedAssistant) drafts.assistant = savedAssistant;
      render();
      notify("Previous session reset — opened a fresh project.");
      return null;
    }
    throw err;
  }
  p = result;
  if (redraw) render();
  return result;
}
async function send() {
  let text = drafts.message;
  if (!text?.trim()) throw Error("Write a message first.");
  const res = await mutate("/messages", { text }, "POST", false);
  if (res && text === drafts.message) drafts.message = "";
  render();
}
function openSource(s, e = {}, candidateIdx = null) {
  let text = e.page && s.pages?.[e.page - 1] ? s.pages[e.page - 1] : s.text;
  const activeCand =
    candidateIdx !== null && e.candidates?.[candidateIdx] ? e.candidates[candidateIdx] : null;
  const startOff = activeCand ? activeCand.start : e.start;
  const endOff = activeCand ? activeCand.end : e.end;
  const chars = Array.from(text || "");
  let passage =
    startOff != null && endOff != null
      ? esc(chars.slice(0, startOff).join("")) +
        "<mark>" +
        esc(chars.slice(startOff, endOff).join("")) +
        "</mark>" +
        esc(chars.slice(endOff).join(""))
      : esc(text);
  const loc = [
    e.page ? "Page " + e.page : "",
    (activeCand?.paragraph ?? e.paragraph) ? "Para " + (activeCand?.paragraph ?? e.paragraph) : "",
    (activeCand?.line ?? e.line) ? "Line " + (activeCand?.line ?? e.line) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const linkedReq = e._reqId ? item(p.analysis?.requirements || [], e._reqId) : null;
  const verifText = e.ambiguous
    ? "Ambiguous — multiple occurrences"
    : e.verification || "";
  const candButtons =
    e.ambiguous && e.candidates?.length
      ? `<div class="panel mb-3"><b>Select matching occurrence</b><p><small>This quote appears ${e.candidates.length} times. Choose the right passage:</small></p><div class="actions">${e.candidates
          .map(
            (c, i) =>
              `<button type="button" class="chip${(candidateIdx ?? 0) === i ? " selected" : ""}" data-cand-src="${esc(allEvidence.indexOf(e))}" data-cand-idx="${i}">Line ${c.line} · Para ${c.paragraph}</button>`,
          )
          .join("")}</div></div>`
      : "";
  const reqSummary = linkedReq
    ? `<div class="panel mb-3"><small><b>Requirement</b> · ${esc(linkedReq.title)} (${esc(linkedReq.status)})</small>${linkedReq.reason ? `<p><small>${esc(linkedReq.reason)}</small></p>` : ""}</div>`
    : "";
  modal(
    sourceName(s) + (loc ? " · " + loc : ""),
    `<p>${when(s.at)}${s.rev ? " · v" + s.rev : ""}${verifText ? " · " + esc(verifText) : ""}${e.index_unit ? " · " + esc(e.index_unit) : ""}${s.removed ? " · Archived source" : ""}</p>
 ${reqSummary}
 ${candButtons}
 ${s.kind === "image" ? `<img class="source-img" ${window.briefReadyCloud ? "" : 'src="/api/' + projectPath() + '/attachments/' + s.id + '"'} alt="Uploaded visual source"><p>Image interpretation · OCR may contain errors</p>` : ""}
 ${s.filename ? `<a class="action tiny mb-3" ${window.briefReadyCloud ? "" : 'href="/api/' + projectPath() + '/attachments/' + s.id + '"'} download>Download original</a>` : ""}
 <div class="preserve">${passage}</div>`,
  );
  for (const btn of $$("[data-cand-idx]", dialog)) {
    btn.onclick = () => openSource(s, e, Number(btn.dataset.candIdx));
  }
  if (window.briefReadyCloud && s.filename) {
    const download = $("a[download]", dialog);
    const image = $(".source-img", dialog);
    download.textContent = "Loading attachment…";
    requestApi(projectPath() + "/attachments/" + s.id).then(async (response) => {
      if (!response.ok) throw Error("Could not load this attachment.");
      const blob = await response.blob();
      if (!dialog.open || !download.isConnected) return;
      const url = URL.createObjectURL(blob);
      if (image) image.src = url;
      download.href = url;
      download.download = s.filename;
      download.textContent = "Download original";
      dialog.addEventListener("close", () => URL.revokeObjectURL(url), {once:true});
    }).catch(showError);
  }
  $("mark", dialog)?.scrollIntoView({ block: "center" });
}
async function copyText(value) {
  if (!value) throw Error("There is nothing to copy yet.");
  try {
    await navigator.clipboard.writeText(value);
    notify("Copied to clipboard");
  } catch {
    modal(
      "Copy text",
      '<textarea rows="10" class="w-100">' + esc(value) + "</textarea>",
    );
    $("textarea", dialog).select();
  }
}
const checklistText = () =>
  (p.deliverables || [])
    .map(
      (d) =>
        (d.done ? "[x] " : "[ ] ") +
        d.title +
        " (" +
        d.status +
        ") — " +
        d.description,
    )
    .join("\n");
function settings() {
  const s = statusInfo;
  const stateMsg =
    s.configured.length && s.mode === "gemini"
      ? "Live Gemini AI is active. If tokens or quota run out, BriefReady continues directly in Local rules mode."
      : "Running in Local rules mode. BriefReady checks Gemini again automatically later or when you click Test connection.";
  modal(
    "Connection settings",
    `<p>${esc(stateMsg)}</p>
 ${
   s.configured.length
     ? select(
         "provider",
         "Provider",
         s.configured.map((v) => [v, v]),
         s.provider,
       ) + button("test", "Test connection", "radio", "", "action blue tiny")
     : ""
 }
 ${
   s.models?.length
     ? select(
         "model",
         "Active model",
         s.models.map((v) => [v, v]),
         s.selected,
       ) + button("model", "Use model", "check")
     : ""
 }
 <hr><p>${s.speech ? "Audio transcription configured." : "Speech transcription is not configured."}</p>
 <p>Live analysis, question editing, rewrites and assistant requests use Gemini when available and fall back to Local rules automatically on quota or service errors.</p>
 ${button("demo", "Open a separate demo", "play")}`,
  );
}
async function assistant() {
  let suggestions = [];
  try {
    suggestions = (await api(projectPath() + "/assistant/suggestions")).prompts || [];
  } catch {
    suggestions = ["Summarize this project", "What information is missing?"];
  }
  const historyHtml = (p.assistant || [])
    .map((row) => {
      const refsHtml = (row.references || [])
        .map((ref) => {
          if (ref.kind === "evidence" && ref.source) {
            const idx = allEvidence.push({ source: ref.source, quote: ref.quote || "", line: ref.line, paragraph: ref.paragraph, _reqId: ref.req_id || "" }) - 1;
            return button("source", ref.label || "Evidence", "quote", String(idx), "chip");
          }
          if (ref.kind === "requirement" && ref.req_id) {
            return button("node", ref.label || "Requirement", "link", ref.req_id, "chip");
          }
          if (ref.kind === "question") {
            return button("go", ref.label || "Question", "messages-square", "clarify", "chip");
          }
          return "";
        })
        .filter(Boolean)
        .join("");
      const hintBtn = row.proposal_hint
        ? `<div class="actions mt-2">${button("propose-from-assistant", row.proposal_hint.label || "Open Client clarification", "arrow-right", row.proposal_hint.suggested_text || "", "action tiny blue")}</div>`
        : "";
      return `<article class="panel mb-2"><b>${esc(row.text)}</b><p class="preserve mb-1">${esc(row.answer)}</p>${row.details ? `<details class="mb-1"><summary><small>Show details</small></summary><p class="preserve"><small>${esc(row.details)}</small></p></details>` : ""}${refsHtml ? `<div class="actions mt-1">${refsHtml}</div>` : ""}${hintBtn}</article>`;
    })
    .join("");
  const suggHtml = suggestions.length
    ? `<div class="actions mb-2">${suggestions.map((s) => button("assistant-suggest", s, "sparkles", s, "chip")).join("")}</div>`
    : "";
  modal(
    "Project Assistant (Read-only)",
    `<p><small>${live() ? "Gemini may receive active project context while live mode is active." : "Local guidance grounded strictly in this project."} This assistant is read-only and never modifies approved project state.</small></p>
 ${suggHtml}
 <section class="chat">${historyHtml || "<p><small>Ask about summaries, confirmed scope with proof, conflicts, dependencies, recent changes, or developer handover.</small></p>"}</section>
 <form id="edit-form">${field("text", "Ask about this project", drafts.assistant || "", true, 2000)}<button class="action blue tiny">Ask assistant</button></form>`,
    async (values) => {
      activity("Working…");
      const wasLive = live();
      await mutate("/assistant", { text: values.text, tab }, "POST", false);
      if (wasLive) {
        statusInfo = await api("settings/models");
        mode();
      }
      drafts.assistant = "";
      await assistant();
      return true;
    },
    true,
  );
  const chat = $(".chat", dialog);
  if (chat) chat.scrollTop = chat.scrollHeight;
  const ta = $("textarea", dialog);
  if (ta) ta.oninput = (e) => (drafts.assistant = e.target.value);
}
async function upload(files, reply) {
  for (const file of files) {
    const body = new FormData();
    body.append("file", file);
    body.append("reply", String(reply));
    activity("Uploading…");
    await mutate("/attachments", body);
  }
}
async function record(id) {
  if (recorder) {
    recorder.stop();
    return;
  }
  if (!navigator.mediaDevices || !window.MediaRecorder)
    throw Error(
      "Recording requires HTTPS or a local browser with microphone support.",
    );
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let chunks = [];
  recorder = new MediaRecorder(stream);
  const recording = recorder;
  recording.ondataavailable = (e) => chunks.push(e.data);
  const timer = setTimeout(() => {
    if (recording.state === "recording") recording.stop();
  }, 180000);
  recording.onstop = async () => {
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    render();
    const ctx = new AudioContext({ sampleRate: 16000 });
    try {
      const data = await ctx.decodeAudioData(
        await new Blob(chunks).arrayBuffer(),
      );
      const pcm = data.getChannelData(0),
        buf = new ArrayBuffer(44 + pcm.length * 2),
        v = new DataView(buf);
      const str = (o, s) =>
        [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      const u = (o, x) => v.setUint32(o, x, true);
      str(0, "RIFF");
      u(4, buf.byteLength - 8);
      str(8, "WAVEfmt ");
      u(16, 16);
      u(20, 65537);
      u(24, data.sampleRate);
      u(28, data.sampleRate * 2);
      u(32, 1048578);
      str(36, "data");
      u(40, pcm.length * 2);
      pcm.forEach((n, i) =>
        v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, n)) * 32767, true),
      );
      await perform(() =>
        upload(
          [new File([buf], "voice.wav", { type: "audio/wav" })],
          id === "reply",
        ),
      );
    } catch {
      notify("Unable to process recording. Try uploading an audio file.", true);
    } finally {
      ctx.close();
    }
  };
  recording.start();
  render();
  notify("Recording · Press stop to transcribe");
}
async function action(act, id) {
  if (act === "close") {
    dialog.close();
    return;
  }
  if (act === "sidebar") {
    sidebar();
    return;
  }
  if (act === "retry") {
    await boot();
    return;
  }
  if (!p) return;
  // Write on the click itself so browsers retain clipboard permission during an autosave.
  if (act === "copy-brief" || act === "copy-section") {
    const key = act === "copy-brief" ? "instruction" : id;
    const sec = item(p.brief || [], key);
    if (act === "copy-brief" && sec?.changed) {
      await flush();
      modal(
        "Unresolved discrepancy in Final Project Instruction",
        `<p>Your manual edit differs from the latest generated instruction. Choose which draft to copy:</p>
         <div class="panel mb-2"><small><b>Your current edit</b></small><p class="preserve">${esc(edits[key] ?? sec.text)}</p></div>
         <div class="panel mb-3"><small><b>Updated generated version</b></small><p class="preserve">${esc(sec.generated)}</p></div>
         <div class="actions">${button("copy-choice-mine", "Keep mine & copy", "copy", key, "action tiny")}${button("copy-choice-updated", "Use updated & copy", "check", key, "action tiny blue")}${button("regen-section", "Merge first", "git-compare", key, "action tiny")}${button("close", "Cancel")}</div>`,
      );
      return;
    }
    await copyText(edits[key] ?? sec?.text ?? "");
    await flush();
    return;
  }
  await flush();
  const req = p.analysis?.requirements || [],
    q = item(p.questions, id);
  const change = (path, data) => mutate(path, data, "PATCH");
  switch (act) {
    case "go":
      navigate(id);
      break;
    case "open":
      await openProject(id);
      break;
    case "new":
    case "demo":
      dialog.close();
      await openProject(
        null,
        { demo: act === "demo" },
        act === "demo" ? "review" : "request",
      );
      break;
    case "rename":
      form(
        "Rename project",
        field("title", "Project name", p.title, false, 100),
        (v) => change("", v),
      );
      break;
    case "delete":
      form(
        "Delete project?",
        `<p>This permanently deletes “${esc(p.title)}”, its history and all its attachments.</p>`,
        async () => {
          await api(projectPath(), "DELETE", {}, p.rev);
          draftStore.delete(p.id);
          await openProject(projects.find((v) => v.id !== p.id)?.id);
        },
        "Delete project",
      );
      break;
    case "history": {
      const nameOf = (rid) =>
        item(p.analysis?.requirements || [], rid)?.title ||
        item(p.deliverables || [], rid)?.title ||
        rid;
      modal(
        "Requirement history",
        p.history
          .map((h) => {
            const affectedNames = (h.affected || []).map(nameOf).filter(Boolean).join(", ");
            const statusLabel = h.decision_status ? ` · ${h.decision_status}` : "";
            const restoreLabel =
              h.type === "conflict_resolution" && h.decision_status === "resolved"
                ? "Undo & reopen conflict"
                : "Restore previous version";
            return `<article class="req panel"><small>${when(h.at)} · ${esc(h.type)}${esc(statusLabel)}</small><h3>${esc(h.requirement_title || h.after?.title || h.requirement)}</h3><p>${esc(h.reason)}</p>${affectedNames ? `<p><small><b>Affected</b> · ${esc(affectedNames)}</small></p>` : ""}<p><b>Before</b> · ${esc(h.before?.description || "Not specified")}${h.before?.status ? " (" + esc(h.before.status) + ")" : ""}</p><p><b>After</b> · ${esc(h.after?.description || "")}${h.after?.status ? " (" + esc(h.after.status) + ")" : ""}</p>${sourceButtons(h.source)}${h.before && item(req, h.requirement) ? button("restore", restoreLabel, "history", h.id) : ""}</article>`;
          })
          .join("") || "<p>Edits and approved replies will appear here.</p>",
      );
      break;
    }
    case "restore": {
      const h = item(p.history || [], id);
      if (!h) break;
      try {
        await change("/requirements/" + h.requirement, {
          restore: id,
          reason: "Restored previous version",
        });
        dialog.close();
        notify("Version restored");
      } catch (err) {
        if (err?.code === "DEPENDENTS_CONFLICT" && err?.details?.dependents?.length) {
          const itemsHtml = err.details.dependents
            .map(
              (d) =>
                `<li><b>${esc(d.title)}</b> · ${esc(d.type)} (${when(d.at)}) — ${esc(d.reason)}</li>`,
            )
            .join("");
          form(
            "Dependent changes found",
            `<p>Restoring this earlier version may overwrite or affect later changes:</p><ul>${itemsHtml}</ul><p>A new restore event will be added to history without deleting earlier entries.</p>`,
            async () => {
              await change("/requirements/" + h.requirement, {
                restore: id,
                reason: "Restored previous version after reviewing dependent changes",
                confirm_overwrite: true,
              });
              notify("Version restored");
            },
            "Confirm restore",
          );
          break;
        }
        throw err;
      }
      break;
    }
    case "settings":
      statusInfo = await api("settings/models");
      settings();
      break;
    case "test":
    case "model":
      activity("Verifying connection…");
      statusInfo = await api(
        "settings/" + (act === "test" ? "test-connection" : "models"),
        "POST",
        {
          provider:
            act === "test"
              ? $("select[name=provider]")?.value || statusInfo.provider
              : statusInfo.provider,
          model: act === "model" ? $("select[name=model]")?.value || "" : "",
        },
      );
      render();
      settings();
      $("#modal").insertAdjacentHTML(
        "afterbegin",
        statusInfo.mode !== "gemini"
          ? "<b>Local rules mode active.</b>"
          : '<b class="confirmed">Connection verified</b>',
      );
      break;
    case "assistant":
      await assistant();
      break;
    case "assistant-suggest":
      drafts.assistant = id;
      if ($("textarea[name=text]", dialog)) {
        $("textarea[name=text]", dialog).value = id;
        $("textarea[name=text]", dialog).focus();
      }
      break;
    case "propose-from-assistant":
      drafts.reply = id;
      dialog.close();
      navigate("clarify");
      notify("Drafted in Client clarification — review before submitting.");
      break;
    case "copy-choice-mine": {
      const sec = item(p.brief || [], id);
      if (sec) await copyText(edits[id] ?? sec.text);
      dialog.close();
      break;
    }
    case "copy-choice-updated": {
      const sec = item(p.brief || [], id);
      if (sec) {
        await copyText(sec.generated);
        await change("/brief", { sections: { [id]: null } });
      }
      dialog.close();
      break;
    }
    case "check-brief": {
      const report = await api(projectPath() + "/brief/check");
      const itemsHtml = report.issues.length
        ? report.issues
            .map((iss) => {
              const targetBtn = iss.target_section
                ? button("regen-section", "Compare section", "git-compare", iss.target_section, "linkish")
                : iss.target_pane === "checklist"
                  ? button("brief-pane-close", "Open checklist", "list-checks", "checklist", "linkish")
                  : iss.target_filter
                    ? button("review-filter-close", "Review", "arrow-right", iss.target_filter, "linkish")
                    : iss.target_tab === "clarify"
                      ? button("go-close", "Open clarification", "messages-square", "clarify", "linkish")
                      : "";
              return `<article class="panel req mb-2"><div class="bar"><div>${badge(iss.severity === "high" ? "conflicting" : iss.severity === "medium" ? "unclear" : "inferred", iss.severity)} <small>${esc(iss.kind.replace(/_/g, " "))}</small></div>${targetBtn}</div><h4>${esc(iss.title)}</h4><p>${esc(iss.detail)}</p></article>`;
            })
            .join("")
        : `<p><b>Ready to export.</b> No discrepancies, conflicts, or missing critical details were found.</p>`;
      modal(
        report.draft ? "Check brief · Draft issues found" : "Check brief · Ready",
        `<p>${esc(report.summary)}</p>${itemsHtml}<div class="actions mt-3">${button("close", "Close")}</div>`,
        null,
        true,
      );
      break;
    }
    case "brief-pane-close":
      dialog.close();
      briefPane = id;
      render();
      break;
    case "review-filter-close":
      dialog.close();
      if (id && labels[id]) filter = id;
      navigate("review");
      break;
    case "go-close":
      dialog.close();
      navigate(id);
      break;
    case "send":
      await send();
      break;
    case "upload":
      $("#files").accept =
        ".txt" + (statusInfo.speech && !p.demo ? ",.wav,.mp3,.m4a" : "");
      $("#files").dataset.target = id;
      $("#files").click();
      break;
    case "remove":
      await mutate("/attachments/" + id, {}, "DELETE");
      break;
    case "record":
      await record(id);
      break;
    case "file": {
      const s = item(p.sources || [], id);
      if (s) openSource(s);
      break;
    }
    case "source": {
      const e = allEvidence[id];
      const s = e ? item(p.sources || [], e.source) : null;
      if (s) openSource(s, e);
      break;
    }
    case "draft-answer":
      $("#message").focus();
      $("#message").setRangeText(
        "\n" + id + " · ",
        $("#message").value.length,
        $("#message").value.length,
        "end",
      );
      $("#message").dispatchEvent(new Event("input", { bubbles: true }));
      break;
    case "draft-dismiss":
      drafts.hidden = [...(drafts.hidden || []), id];
      showHint();
      break;
    case "add-hint": {
      const h = item(p.hints || [], id);
      if (!h) break;
      await mutate("/messages", {
        text: h.text,
        suggestion: true,
      });
      break;
    }
    case "dismiss":
      await change("", { dismiss: id });
      break;
    case "answer": {
      const h = item(p.hints || [], id);
      if (!h) break;
      form(
        "Answer a suggestion",
        field("text", esc(h.text), "", true),
        async (v) => {
          await mutate("/messages", { text: v.text, hint: id });
        },
        "Add answer",
      );
      break;
    }
    case "analyse": {
      const draftMsg = drafts.message || "";
      if (draftMsg.trim()) {
        await send();
      }
      activity("Analysing…");
      const wasLive = live();
      const res = await mutate("/analyse", {}, "POST", false);
      if (!res) break;
      if (wasLive) statusInfo = await api("settings/models");
      filter = p.analysis?.requirements?.some((r) => r.status === "confirmed")
        ? "confirmed"
        : p.analysis?.requirements?.[0]?.status || "confirmed";
      navigate("review");
      break;
    }
    case "filter":
      filter = id;
      render();
      break;
    case "review-filter":
      if (id && labels[id]) filter = id;
      navigate("review");
      break;
    case "edit-req": {
      const r = item(req, id);
      if (!r) break;
      const rels = (p.analysis?.relationships || []).filter((e) => e.source === id || e.target === id);
      const linkedReqs = [
        ...new Set(rels.flatMap((e) => [e.source, e.target]).filter((x) => x !== id)),
      ]
        .map((x) => item(nodes(), x)?.title)
        .filter(Boolean);
      const linkedDelivs = (p.deliverables || []).filter((d) => d.related === id).map((d) => d.title);
      const linkedQs = (p.questions || []).filter((q) => q.status === "open" && q.related === id).length;
      const impactSummary =
        linkedReqs.length || linkedDelivs.length || linkedQs
          ? `<div class="panel mb-3"><small><b>Impact preview</b> · Changes may affect ${linkedReqs.length ? esc(linkedReqs.join(", ")) : "no other requirements"}${linkedDelivs.length ? ` · Deliverables: ${esc(linkedDelivs.join(", "))}` : ""}${linkedQs ? ` · ${linkedQs} open question(s)` : ""}</small></div>`
          : "";
      form(
        "Edit requirement",
        impactSummary +
          field("title", "Title", r.title, false, 180) +
          field("description", "Description", r.description, true) +
          field("reason", "Change reason", "Edited during review", false, 500),
        (v) => change("/requirements/" + id, v),
      );
      break;
    }
    case "focus-node":
      focusedNodeId = id;
      if (dialog.open) dialog.close();
      navigate("relationships");
      break;
    case "focus-clear":
      focusedNodeId = "";
      render();
      break;
    case "impact": {
      const info = await api(projectPath() + "/requirements/" + id + "/impact");
      const reqList = info.affected_requirements
        .map((x) => `<li><b>${esc(x.title)}</b> (${esc(x.status)} · ${esc(x.area)})</li>`)
        .join("");
      const delivList = info.affected_deliverables
        .map((d) => `<li><b>${esc(d.title)}</b> (${esc(d.status)}${d.done ? " · done" : ""})</li>`)
        .join("");
      const qList = info.affected_questions
        .map((q) => `<li>${esc(q.text)} <small>(${esc(q.status)} · ${esc(q.priority)})</small></li>`)
        .join("");
      modal(
        "Impact · " + info.requirement.title,
        `<p>${esc(info.summary)}</p>
 ${info.prerequisites.length ? `<h4>Prerequisites (incoming)</h4><ul>${info.prerequisites.map((e) => `<li><b>${esc(e.title)}</b> · ${esc(e.type)} (${e.edge_status === "confirmed" ? "verified" : "inferred"}) — ${esc(e.reason)}</li>`).join("")}</ul>` : ""}
 ${info.downstream.length ? `<h4>Downstream impacts (outgoing)</h4><ul>${info.downstream.map((e) => `<li><b>${esc(e.title)}</b> · ${esc(e.type)} (${e.edge_status === "confirmed" ? "verified" : "inferred"}) — ${esc(e.reason)}</li>`).join("")}</ul>` : ""}
 ${reqList ? `<h4>Affected requirements</h4><ul>${reqList}</ul>` : ""}
 ${delivList ? `<h4>Affected deliverables</h4><ul>${delivList}</ul>` : ""}
 ${qList ? `<h4>Linked questions</h4><ul>${qList}</ul>` : ""}
 <div class="actions mt-3">${button("focus-node", "Focus in graph", "focus", id, "action tiny blue")}${button("close", "Close")}</div>`,
      );
      break;
    }
    case "resolve-conflict": {
      const c = item(req, id);
      if (!c || c.status !== "conflicting") break;
      const sideA = c.sides?.a;
      const sideB = c.sides?.b;
      const kindLabel = conflictKindLabel(c);
      const sidesHtml = `<div class="panel mb-3"><small><b>${esc(kindLabel)}</b></small>${c.incompatibility ? `<p><small>${esc(c.incompatibility)}</small></p>` : ""}${sideA ? `<p class="mb-1"><b>Statement A:</b> ${esc(sideA.title)} — ${esc(sideA.description)}</p>${sourceButtons(sideA.evidence || [], sideA.id || c.id)}` : ""}${sideB ? `<p class="mb-1 mt-2"><b>Statement B:</b> ${esc(sideB.title)} — ${esc(sideB.description)}</p>${sourceButtons(sideB.evidence || [], sideB.id || c.id)}` : ""}</div>`;
      const choicesHtml = `<fieldset class="mb-3"><legend>Choose how to resolve</legend>
 ${sideA ? `<label class="d-block mb-1"><input type="radio" name="action" value="keep_a" checked> Keep A — ${esc(sideA.title)}</label>` : ""}
 ${sideB ? `<label class="d-block mb-1"><input type="radio" name="action" value="keep_b"${!sideA ? " checked" : ""}> Keep B — ${esc(sideB.title)}</label>` : ""}
 ${sideA && sideB ? `<label class="d-block mb-1"><input type="radio" name="action" value="split_context"> Apply to different phases or roles</label>` : ""}
 <label class="d-block mb-1"><input type="radio" name="action" value="custom"${!sideA && !sideB ? " checked" : ""}> Enter custom resolution</label>
 <label class="d-block mb-1"><input type="radio" name="action" value="ask_client"> Ask client (keep conflict open)</label>
 </fieldset>
 <div id="res-split" hidden>
   <div class="bar"><small><b>Statement A scope</b></small></div>
   ${field("phase_a", "Phase for A (optional)", "", false, 80, true)}
   ${field("role_a", "User role for A (optional)", "", false, 80, true)}
   <div class="bar"><small><b>Statement B scope</b></small></div>
   ${field("phase_b", "Phase for B (optional)", "", false, 80, true)}
   ${field("role_b", "User role for B (optional)", "", false, 80, true)}
 </div>
 <div id="res-custom" hidden>
   ${field("resolution_text", "Agreed resolution", "", true, 2000, true)}
 </div>
 <div id="res-ask" hidden>
   ${field("question", "Question for the client", c.question || `How should we resolve: ${c.title}?`, true, 1000, true)}
 </div>
 ${field("reason", "Decision reason (optional)", "", false, 500, true)}
 <div id="res-preview" class="panel mb-3"></div>`;
      form(
        "Resolve conflict · " + c.title,
        sidesHtml + choicesHtml,
        async (v) => {
          const res = await mutate("/conflicts/" + id + "/resolve", v, "POST");
          if (res) {
            notify(v.action === "ask_client" ? "Question saved; conflict stays open" : "Conflict resolved");
          }
        },
        "Apply decision",
      );
      const updatePreview = () => {
        const chosen = $('input[name="action"]:checked', dialog)?.value || "keep_a";
        $("#res-split", dialog).hidden = chosen !== "split_context";
        $("#res-custom", dialog).hidden = chosen !== "custom";
        $("#res-ask", dialog).hidden = chosen !== "ask_client";
        const previewMap = {
          keep_a: `Keeps “${sideA?.title || "A"}” active (${sideA?.status || "confirmed"}), marks “${sideB?.title || "B"}” as excluded, removes this conflict from active counts and graph conflict links, and recomputes readiness and the brief.`,
          keep_b: `Keeps “${sideB?.title || "B"}” active (${sideB?.status || "confirmed"}), marks “${sideA?.title || "A"}” as excluded, removes this conflict from active counts and graph conflict links, and recomputes readiness and the brief.`,
          split_context: `Assigns the phases/roles you enter to Statement A and Statement B, replaces the conflict link with a scoped informational link, and recomputes readiness and the brief. Neither statement gets an invented phase or role.`,
          custom: `Creates one confirmed manual decision with your exact wording, archives Statement A and B as superseded in Rejected, removes this conflict from active counts, and recomputes readiness and the brief.`,
          ask_client: `Adds or updates a high-priority open question linked to this conflict. The conflict remains OPEN and active readiness stays capped until resolved.`,
        };
        $("#res-preview", dialog).innerHTML = `<small><b>Preview of consequences</b> · ${esc(previewMap[chosen] || "")}</small>`;
      };
      for (const radio of $$('input[name="action"]', dialog)) {
        radio.onchange = updatePreview;
      }
      updatePreview();
      break;
    }
    case "confirm":
    case "keep":
      await change("/requirements/" + id, {
        status: {
          confirm: "confirmed",
          keep: "inferred",
        }[act],
        reason: act === "confirm" ? "Manually confirmed during review" : "Kept as possibility",
      });
      notify("Review saved");
      break;
    case "reject-req": {
      const r = item(req, id);
      if (!r) break;
      form(
        "Reject assumption",
        `<p>Record why “${esc(r.title)}” is being rejected so the reason stays traceable.</p>` +
          field("reason", "Reason for rejecting", "Not needed for this project", false, 500),
        (v) => change("/requirements/" + id, { status: "rejected", reason: v.reason }),
        "Reject item",
      );
      break;
    }
    case "toggle-list":
      listMode = !listMode;
      render();
      break;
    case "node":
      nodeInfo(id);
      break;
    case "fit":
      if (cy) cy.fit(undefined, 18);
      break;
    case "zoom-in":
    case "zoom-out":
      if (!cy) break;
      cy.zoom({
        level: cy.zoom() * (act === "zoom-in" ? 1.25 : 0.8),
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      });
      break;
    case "submit-reply": {
      const text = drafts.reply || "";
      activity("Reviewing reply…");
      const wasLive = live();
      await mutate("/clarifications", { text }, "POST", false);
      if (wasLive) statusInfo = await api("settings/models");
      if (drafts.reply === text) drafts.reply = "";
      render();
      $("#proposals")?.scrollIntoView({ block: "start" });
      break;
    }
    case "accept":
    case "reject":
      await mutate(
        "/changes/" + id + "/" + (act === "accept" ? "approve" : "reject"),
      );
      notify(act === "accept" ? "Project updated" : "Change rejected");
      break;
    case "edit-change": {
      const c = item(p.changes || [], id);
      if (!c) break;
      form(
        "Edit proposal",
        field("description", "Proposed information", c.description, true),
        (v) => mutate("/changes/" + id + "/approve", v),
        "Edit and accept",
      );
      break;
    }
    case "copy-questions":
      await copyText(
        p.questions
          .filter((q) => q.status !== "removed")
          .map((q) => q.text)
          .join("\n"),
      );
      break;
    case "copy-q":
      if (q) await copyText(q.text);
      break;
    case "edit-q":
      if (!q) break;
      form(
        "Edit question",
        field("text", "Question", q.text, true, 2000),
        (v) => change("/questions/" + id, v),
      );
      break;
    case "remove-q":
    case "answered":
      if (!q) break;
      await change("/questions/" + id, {
        status:
          act === "remove-q"
            ? "removed"
            : q.status === "answered"
              ? "open"
              : "answered",
      });
      break;
    case "simplify":
    case "regenerate": {
      if (!q) break;
      activity("Updating question…");
      const wasLive = live();
      await change("/questions/" + id, { action: act });
      if (wasLive) {
        statusInfo = await api("settings/models");
        mode();
      }
      break;
    }
    case "brief-pane":
      briefPane = id;
      render();
      break;
    case "preview":
      modal("Document preview", briefView(true), null, true);
      break;
    case "copy-document": {
      const stale = (p.brief || []).filter((s) => s.changed && !s.supporting);
      if (stale.length && id !== "force") {
        modal(
          "Out-of-sync sections before copying",
          `<p>The following manual edit(s) differ from the latest generated details:</p><ul>${stale.map((s) => `<li><b>${esc(s.title)}</b></li>`).join("")}</ul><div class="actions">${button("copy-document", "Copy current anyway", "copy", "force", "action tiny blue")}${button("regen-section", "Compare " + stale[0].title, "git-compare", stale[0].id, "action tiny")}${button("close", "Cancel")}</div>`,
        );
        break;
      }
      if (dialog.open && id === "force") dialog.close();
      await copyText(
        p.brief
          .filter((s) => !s.supporting)
          .map((s) => (s.id === "title" ? s.text : s.title + "\n" + s.text))
          .join("\n\n"),
      );
      break;
    }
    case "copy-notes":
      await copyText(
        p.brief
          .filter((s) => s.supporting)
          .map((s) => s.title + "\n" + s.text)
          .join("\n\n"),
      );
      break;
    case "previous-instruction":
    case "regen-section":
    case "rewrite": {
      const s = item(p.brief || [], id);
      if (!s) break;
      const previous = act === "previous-instruction";
      if (act === "rewrite") activity("Rewriting…");
      let value;
      if (act === "rewrite") {
        const res = await api(projectPath() + "/brief/rewrite", "POST", { id });
        if (res.switchedToLocal) {
          statusInfo = await api("settings/models");
          render();
          notify("Original text kept; automatic rewrite is unavailable right now.");
          break;
        }
        if (res.keptOriginal) {
          notify(res.reason || "Original text kept to preserve project details.");
          break;
        }
        value = res.text;
      } else {
        value = previous ? s.previous : s.generated;
      }
      const currentVal = edits[id] ?? s.text;
      modal(
        "Compare · " + s.title,
        `<div class="panel mb-2"><small><b>Keep mine (current)</b></small><p class="preserve">${esc(currentVal)}</p></div>
         <div class="panel mb-3"><small><b>${previous ? "Previous draft" : act === "rewrite" ? "AI rewrite" : "Updated generated version"}</b></small><p class="preserve">${esc(value)}</p></div>
         <form id="edit-form">
           ${field("merged", "Merge (optional — edit freely before applying)", currentVal, true, 40000, true)}
           <div class="actions justify-content-end mt-2">
             ${button("keep-mine-section", "Keep mine", "check", id, "action tiny")}
             ${button("use-updated-section", previous ? "Restore previous" : "Use updated version", "refresh-cw", id, "action tiny blue")}
             <button class="action tiny">Apply merged text</button>
           </div>
         </form>`,
        async (v) => {
          const mergedText = String(v.merged || "").trim();
          if (!mergedText) throw Error("Merged text cannot be empty.");
          delete edits[id];
          await change("/brief", { sections: { [id]: mergedText } });
          notify("Merged text saved");
        },
        true,
      );
      $("#modal [data-act=use-updated-section]")?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        perform(async () => {
          delete edits[id];
          await change("/brief", {
            sections: { [id]: act === "regen-section" ? null : value },
          });
          dialog.close();
          notify("Section updated");
        });
      });
      break;
    }
    case "keep-mine-section": {
      const s = item(p.brief || [], id);
      if (s) {
        await change("/brief", { sections: { [id]: edits[id] ?? s.text } });
        notify("Kept your edit");
      }
      dialog.close();
      break;
    }
    case "copy-check":
      await copyText(checklistText());
      break;
    case "edit-output":
    case "new-output": {
      const d = item(p.deliverables || [], id) || {
        title: "",
        description: "",
        related: "",
        status: "proposed",
      };
      form(
        id ? "Edit deliverable" : "Add deliverable",
        field("title", "Deliverable", d.title, false, 180) +
          field("description", "Description", d.description, true, 4000, true) +
          select(
            "related",
            "Related requirement",
            [["", "None"], ...req.map((r) => [r.id, r.title])],
            d.related,
          ) +
          select(
            "status",
            "Status",
            ["proposed", "pending", "confirmed"].map((k) => [k, k]),
            d.status,
          ),
        (v) =>
          mutate(
            "/deliverables" + (id ? "/" + id : ""),
            v,
            id ? "PATCH" : "POST",
          ),
      );
      break;
    }
    case "remove-output":
      await mutate("/deliverables/" + id, {}, "DELETE");
      break;
    case "pdf":
    case "docx": {
      const stale = (p.brief || []).filter((s) => s.changed && (briefPane === "notes" || !s.supporting));
      if (stale.length && id !== "force") {
        modal(
          "Out-of-sync sections before export",
          `<p>The following manual edit(s) differ from the latest generated details:</p><ul>${stale.map((s) => `<li><b>${esc(s.title)}</b></li>`).join("")}</ul><p>Export your current text as a draft, or compare sections first.</p><div class="actions">${button(act, "Export anyway", "download", "force", "action tiny blue")}${button("regen-section", "Compare " + stale[0].title, "git-compare", stale[0].id, "action tiny")}${button("close", "Cancel")}</div>`,
        );
        break;
      }
      if (dialog.open && id === "force") dialog.close();
      activity("Preparing download…");
      const result = await requestApi(
        projectPath() +
          "/export/" +
          act +
          (briefPane === "notes" ? "?include_notes=1" : ""),
      );
      if (!result.ok)
        throw Error("Could not export the document. Please retry.");
      const href = URL.createObjectURL(await result.blob()),
        link = document.createElement("a");
      link.href = href;
      link.download =
        (p.title.replace(/[^\p{L}\p{N} -]/gu, "").trim() || "BriefReady") +
        "." +
        act;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
      break;
    }
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  e.preventDefault();
  if (b.dataset.act === "sidebar" || b.dataset.act === "close") {
    action(b.dataset.act, b.dataset.id);
    return;
  }
  perform(() => action(b.dataset.act, b.dataset.id), b);
});
dialog.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  perform(async () => {
    if (!(await modalSubmit(v))) dialog.close();
  }, e.submitter);
});
$("#files").onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  perform(() => upload(files, e.target.dataset.target === "reply"));
};
$("#search").oninput = recent;
content.addEventListener("input", (e) => {
  const t = e.target;
  if (["message", "reply"].includes(t.id)) drafts[t.id] = t.value;
  if (t.id === "message") {
    clearTimeout(hintTimer);
    hintTimer = setTimeout(showHint, 360);
  }
  if (t.dataset.section) {
    edits[t.dataset.section] = t.value;
    resize(t);
    saved("Saving…");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => flush().catch(showError), 550);
  }
});
content.addEventListener("change", (e) => {
  const id = e.target.dataset.done;
  if (id) {
    const el = e.target;
    if (busy) {
      el.checked = !el.checked;
      return;
    }
    perform(async () => {
      try {
        await flush();
        await mutate("/deliverables/" + id, { done: el.checked }, "PATCH");
      } catch (err) {
        el.checked = !el.checked;
        throw err;
      }
    }, el);
  }
});
content.addEventListener("keydown", (e) => {
  if (
    e.key === "Enter" &&
    (e.ctrlKey || e.metaKey) &&
    e.target.id === "message"
  )
    perform(send);
});
window.addEventListener("beforeunload", (e) => {
  if (Object.keys(edits).length) {
    e.preventDefault();
    e.returnValue = true;
  }
});
$("#saved").style.cursor = "pointer";
$("#saved").addEventListener("click", () => {
  if (Object.keys(edits).length) {
    perform(() => flush().then(() => notify("Changes saved")));
  }
});
window.onpopstate = () => {
  const [id, part] = workspaceLocation();
  perform(async () => {
    await flush();
    await openProject(id, {}, part || "request", false);
  });
};
boot().catch((e) => {
  content.innerHTML =
    "<p>" + esc(e.message) + "</p>" + button("retry", "Retry", "refresh-cw");
  icons();
});
let priorWidth = 0;
let resizeRaf = 0;
new ResizeObserver(([entry]) => {
  const width = Math.round(entry.contentRect.width);
  if (width === priorWidth) return;
  priorWidth = width;
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    if (tab === "brief") $$("textarea[data-section]").forEach(resize);
    if (tab === "relationships" && cy) {
      cy.resize();
      cy.fit(undefined, 18);
    }
  });
}).observe(content);
document.fonts.ready.then(() => $$("textarea[data-section]").forEach(resize));

function showHint() {
  const host = $("#live-hint");
  if (!host) return;
  const draft = drafts.message || "";
  host.innerHTML = "";
  if (draft.trim().length < 10 || p.hints?.length) return;
  const options = [
    [
      "Target audience",
      /audience|target|customer|users|के लिए|ke liye/i,
      "Who is this for?",
    ],
    [
      "Timeline",
      /days|week|month|timeline|by |deadline|दिन|महीने/i,
      "Is there a target date?",
    ],
    ["Budget", /budget|[$₹]|बजट/i, "Is there a budget range?"],
    [
      "Success criteria",
      /success|measur|target|kpi/i,
      "How will the client judge success?",
    ],
  ];
  const hint = options.find(
    ([key, re]) =>
      !drafts.hidden?.includes(key) && !p.memory[key] && !re.test(draft),
  );
  if (hint) {
    const [key, , question] = hint;
    host.innerHTML =
      '<div class="bar panel"><span>' +
      esc(question) +
      "</span>" +
      button("draft-answer", "Add detail", "plus", key, "linkish") +
      tool("draft-dismiss", "x", "Dismiss hint", key) +
      "</div>";
    icons();
  }
}

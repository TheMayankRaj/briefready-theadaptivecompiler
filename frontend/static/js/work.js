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
  recorder,
  busy = false,
  modalSubmit;
const dialog = $("#dialog"),
  content = $("#content"),
  live = () => statusInfo.configured.length && statusInfo.mode === "gemini" && !p.demo;
const projectPath = () => "projects/" + p.id;
function modal(title, html, submit, wide = false) {
  $("#modal-title").textContent = title;
  $("#modal").innerHTML = html;
  modalSubmit = submit;
  dialog.classList.toggle("wide", wide);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  icons();
  dialog.querySelector("textarea,input:not([type=hidden])")?.focus();
}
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
function openSource(s, e = {}) {
  let text = e.page && s.pages?.[e.page - 1] ? s.pages[e.page - 1] : s.text;
  const chars = Array.from(text || "");
  let passage =
    e.start != null
      ? esc(chars.slice(0, e.start).join("")) +
        "<mark>" +
        esc(chars.slice(e.start, e.end).join("")) +
        "</mark>" +
        esc(chars.slice(e.end).join(""))
      : esc(text);
  modal(
    sourceName(s) + (e.page ? " · Page " + e.page : ""),
    `<p>${when(s.at)} ${s.removed ? " · Archived source" : ""}</p>
 ${s.kind === "image" ? `<img class="source-img" ${window.briefReadyCloud ? "" : 'src="/api/' + projectPath() + '/attachments/' + s.id + '"'} alt="Uploaded visual source"><p>Image interpretation · OCR may contain errors</p>` : ""}
 ${s.filename ? `<a class="action tiny mb-3" ${window.briefReadyCloud ? "" : 'href="/api/' + projectPath() + '/attachments/' + s.id + '"'} download>Download original</a>` : ""}
 <div class="preserve">${passage}</div>`,
  );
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
function assistant() {
  modal(
    "Project Assistant",
    `<p>${live() ? "Gemini may receive project context while live mode is active." : "Local guidance based on your review."} This assistant can’t change the project.</p>
 <section class="chat">${p.assistant.map((row) => `<b>${esc(row.text)}</b><p class="preserve">${esc(row.answer)}</p>`).join("")}</section>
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
      assistant();
      return true;
    },
  );
  const chat = $(".chat");
  chat.scrollTop = chat.scrollHeight;
  $("textarea", dialog).oninput = (e) => (drafts.assistant = e.target.value);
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
    await copyText(edits[key] ?? item(p.brief || [], key)?.text ?? "");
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
    case "history":
      modal(
        "Requirement history",
        p.history
          .map(
            (h) =>
              `<article class="req panel"><small>${when(h.at)} · ${esc(h.type)} · ${esc(h.requirement)}</small><h3>${esc(h.after.title)}</h3><p>${esc(h.reason)}</p><p>Before · ${esc(h.before?.description || "Not specified")} ${esc(h.before?.status)}</p><p>After · ${esc(h.after.description)} · ${esc(h.after.status)}</p>${sourceButtons(h.source)}${h.before && item(req, h.requirement) ? button("restore", "Restore previous version", "history", h.id) : ""}</article>`,
          )
          .join("") || "<p>Edits and approved replies will appear here.</p>",
      );
      break;
    case "restore": {
      const h = item(p.history || [], id);
      if (!h) break;
      await change("/requirements/" + h.requirement, {
        restore: id,
        reason: "Restored previous version",
      });
      dialog.close();
      notify("Version restored");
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
      assistant();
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
      if (drafts.message?.trim()) await send();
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
    case "edit-req": {
      const r = item(req, id);
      if (!r) break;
      form(
        "Edit requirement",
        field("title", "Title", r.title, false, 180) +
          field("description", "Description", r.description, true) +
          field("reason", "Change reason", "Edited during review", false, 500),
        (v) => change("/requirements/" + id, v),
      );
      break;
    }
    case "confirm":
    case "keep":
    case "reject-req":
      await change("/requirements/" + id, {
        status: {
          confirm: "confirmed",
          keep: "inferred",
          "reject-req": "rejected",
        }[act],
      });
      notify("Review saved");
      break;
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
    case "copy-document":
      await copyText(
        p.brief
          .filter((s) => !s.supporting)
          .map((s) => (s.id === "title" ? s.text : s.title + "\n" + s.text))
          .join("\n\n"),
      );
      break;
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
          break;
        }
        if (res.keptOriginal) {
          notify("Original text kept to preserve project details.");
          break;
        }
        value = res.text;
      } else {
        value = previous ? s.previous : s.generated;
      }
      form(
        "Review " + s.title,
        `<h4>Current text</h4><p class="preserve">${esc(s.text)}</p><h4>${previous ? "Previous draft" : "Suggested text"}</h4><p class="preserve">${esc(value)}</p>`,
        () =>
          change("/brief", {
            sections: { [id]: act === "regen-section" ? null : value },
          }),
        previous ? "Restore previous draft" : "Use suggested text",
      );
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
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width;
  if (width === priorWidth) return;
  priorWidth = width;
  if (tab === "brief") $$("textarea[data-section]").forEach(resize);
  if (tab === "relationships" && cy) {
    cy.resize();
    cy.fit(undefined, 18);
  }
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

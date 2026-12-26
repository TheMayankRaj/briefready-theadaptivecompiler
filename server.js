import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import multer from "multer";
import { GAPS } from "./lib/analysis.js";
import { exportDocx, exportPdf } from "./lib/export.js";
import {
  canTryGemini,
  getFallbackStatus,
  getModel,
  rewriteQuestionWithGemini,
  rewriteSectionWithGemini,
  testConnection,
} from "./lib/gemini.js";
import { BRIEF_VERSION, buildBrief, checkBrief, checkRewriteSafety, preservesTerms, supported } from "./lib/proposal.js";
import {
  Problem,
  createProject,
  deleteFile,
  findById,
  getFile,
  getOrCreateSession,
  getProject,
  listRecentProjects,
  now,
  saveProject,
  storeFile,
  uid,
  validateString,
} from "./lib/store.js";
import {
  addMessage,
  decide,
  editRequirement,
  getAssistantSuggestions,
  getImpactPreview,
  helperHybrid,
  projectAnalysis,
  projectAnalysisHybrid,
  proposalsHybrid,
  recompute,
  refresh,
  resolveConflict,
} from "./lib/workflow.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_MB = Math.min(25, Math.max(1, Number(process.env.MAX_UPLOAD_MB || 15)));
const DEMO_MODE = process.env.DEMO_MODE === "true";
const COOKIE_NAME = "briefready_sid";

const app = express();
app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Serve existing vendored static assets at both /assets and /static.
const staticDir = path.join(__dirname, "frontend", "static");
app.use("/assets", express.static(staticDir, { maxAge: "1h" }));
app.use("/static", express.static(staticDir, { maxAge: "1h" }));

app.use(cookieParser());
app.use(express.json({ limit: "600kb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

// Basic security headers — keep iframe embedding allowed for AI Studio preview.
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Session & CSRF middleware
app.use((req, res, next) => {
  const { id, session, isNew } = getOrCreateSession(req.cookies[COOKIE_NAME]);
  req.briefSession = session;
  res.locals.csrf = session.csrf;
  if (isNew) {
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie(COOKIE_NAME, id, {
      httpOnly: true,
      sameSite: isHttps ? "none" : "lax",
      secure: isHttps,
      path: "/",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
  res.setHeader("X-CSRF-Token", session.csrf);
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const provided = Buffer.from(String(req.get("X-CSRF-Token") || ""));
    const expected = Buffer.from(session.csrf);
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      return next(new Problem("Session expired. Refresh the page.", "FORBIDDEN", 403));
    }
  }
  next();
});

function loadProject(req, analysed = false) {
  const p = getProject(req.briefSession.guest, req.params.pid);
  const ifMatch = req.get("If-Match");
  if (req.method !== "GET" && ifMatch !== undefined && ifMatch !== String(p.rev)) {
    throw new Problem("Newer version saved. Refresh before editing.", "CONFLICT", 409);
  }
  if (p.analysis && p.brief_version !== BRIEF_VERSION) {
    buildBrief(p);
  }
  if (analysed && !p.analysis) {
    throw new Problem("Analyse your project first.");
  }
  return p;
}

function statusPayload() {
  const fb = getFallbackStatus();
  return {
    provider: "gemini",
    configured: fb.configured ? ["gemini"] : [],
    selected: fb.configured ? getModel() : "",
    mode: fb.mode,
    fallbackReason: fb.fallbackReason,
    retryAt: fb.retryAt,
    speech: false,
    max_mb: MAX_UPLOAD_MB,
    demo: DEMO_MODE,
  };
}

function requireObjectBody(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
  }
  return req.body;
}

function createDemoProject(owner) {
  const p = createProject(owner, true);
  p.title = "Luna Studio website";
  addMessage(
    p,
    "We need a modern website for our design studio with a product catalogue, online ordering and online payments. Launch ASAP.",
  );
  addMessage(
    p,
    "Our audience is local shoppers. No user login. Our budget is ₹90,000.",
  );
  projectAnalysis(p);
  return saveProject(owner, p);
}

// --- API Routes ---
const api = express.Router();

api.get("/settings/status", (_req, res) => {
  res.json(statusPayload());
});

api.get("/settings/models", (_req, res) => {
  const status = statusPayload();
  res.json({ ...status, models: status.configured.length ? [getModel()] : [] });
});

api.post("/settings/models", (req, res) => {
  const status = statusPayload();
  res.json({ ...status, models: status.configured.length ? [getModel()] : [] });
});

api.post("/settings/test-connection", async (_req, res, next) => {
  try {
    const result = await testConnection();
    const status = statusPayload();
    res.json({ ...status, models: result.models || [] });
  } catch (err) {
    next(err);
  }
});

api.get("/projects", (req, res) => {
  res.json({ projects: listRecentProjects(req.briefSession.guest) });
});

api.post("/projects", (req, res) => {
  const inp = requireObjectBody(req);
  const demo = inp.demo === true;
  if (demo) {
    return res.status(201).json(createDemoProject(req.briefSession.guest));
  }
  const title = validateString(inp.title !== undefined ? inp.title : "Untitled project", 100);
  const p = createProject(req.briefSession.guest, false);
  p.title = title;
  p.user_titled = inp.title !== undefined && title.trim() !== "Untitled project";
  res.status(201).json(saveProject(req.briefSession.guest, p));
});

api.get("/projects/:pid", (req, res) => {
  res.json(loadProject(req));
});

api.patch("/projects/:pid", (req, res) => {
  const p = loadProject(req);
  const inp = requireObjectBody(req);
  if ("title" in inp) {
    p.title = validateString(inp.title, 100);
    p.user_titled = true;
    if (p.analysis) buildBrief(p);
  }
  if ("dismiss" in inp) {
    const dismissId = validateString(inp.dismiss, 64);
    if (!p.dismissed.includes(dismissId)) p.dismissed.push(dismissId);
  }
  refresh(p);
  res.json(saveProject(req.briefSession.guest, p));
});

api.delete("/projects/:pid", (req, res) => {
  const p = loadProject(req);
  saveProject(req.briefSession.guest, p, true);
  res.json({ success: true });
});

api.post("/projects/:pid/messages", (req, res) => {
  const p = loadProject(req);
  const inp = requireObjectBody(req);
  let key = null;
  if (inp.hint) {
    findById(p.hints || [], inp.hint);
    const candidate = String(inp.hint).replace(/^gap_/, "");
    key = candidate in GAPS ? candidate : null;
  }
  const isSuggestion = inp.suggestion === true;
  if (isSuggestion) {
    const cleanText = validateString(inp.text, 20000).trim();
    const exists = (p.sources || []).some(
      (s) => !s.removed && s.kind === "suggestion" && (s.text || "").trim() === cleanText,
    );
    if (exists) {
      return res.status(200).json(p);
    }
  }
  addMessage(p, inp.text, isSuggestion ? "suggestion" : "message", key ? { hint: key } : {});
  res.status(201).json(saveProject(req.briefSession.guest, p));
});

api.post("/projects/:pid/attachments", upload.single("file"), (req, res) => {
  const p = loadProject(req);
  const existingFiles = (p.sources || []).filter((s) => s.filename);
  if (existingFiles.length >= 16) {
    throw new Problem("Up to 16 attachments per project, including archived sources.");
  }
  const f = req.file;
  if (!f || !f.originalname) {
    throw new Problem("Choose a file.");
  }
  if (!f.buffer || f.buffer.length === 0 || f.buffer.length > MAX_UPLOAD_MB * 1024 * 1024) {
    throw new Problem("Empty file or upload exceeds the file size limit.");
  }
  const reply = req.body?.reply === "true";
  const rawName = f.originalname.replace(/\\/g, "/").split("/").pop() || "source";
  const ext = path.extname(rawName).toLowerCase().replace(/^\./, "");
  const safeBase = path.basename(rawName, path.extname(rawName)).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 105) || "source";
  const filename = ext ? `${safeBase}.${ext}` : safeBase;

  if (["mp3", "m4a", "wav"].includes(ext)) {
    throw new Problem("Speech transcription is not configured.");
  }
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
    throw new Problem(
      "No readable text detected. Configure a vision model to analyse sketches or screenshots.",
    );
  }
  if (ext !== "txt") {
    throw new Problem(
      "This runtime currently supports plain text (.txt) uploads. Paste PDF or DOCX text directly into the request box.",
    );
  }

  if (f.buffer.includes(0)) {
    throw new Problem("This file appears to be binary or unreadable. Upload a plain UTF-8 .txt file.");
  }
  let text = f.buffer.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text.trim()) {
    throw new Problem("This file is empty or contains no readable text.");
  }
  if (text.length > 50000) {
    throw new Problem(
      "This text file exceeds the 50,000-character extraction limit. Split it into smaller files so nothing is truncated.",
    );
  }
  const replacementCount = (text.match(/\uFFFD/g) || []).length;
  if (replacementCount > 5 && replacementCount / text.length > 0.02) {
    throw new Problem("This file could not be read as UTF-8 text. Save it as UTF-8 .txt and try again.");
  }
  validateString(text, 50000);

  const id = uid();
  const s = {
    id,
    filename,
    original_name: validateString(rawName, 255),
    reply,
    kind: "document",
    mime: "text/plain; charset=utf-8",
    size: f.buffer.length,
    lines: text.split(/\r?\n/).length,
    paragraphs: text.split(/\r?\n[ \t]*\r?\n/).filter((x) => x.trim()).length || 1,
    rev: 1,
    versions: [],
    text,
    at: now(),
  };
  storeFile(id, f.buffer, s.mime, filename);
  try {
    p.sources.push(s);
    if (!reply) {
      p.dirty = true;
      refresh(p);
    }
    res.status(201).json(saveProject(req.briefSession.guest, p));
  } catch (err) {
    deleteFile(id);
    throw err;
  }
});

api.get("/projects/:pid/attachments/:aid", (req, res) => {
  const p = loadProject(req);
  const s = findById(p.sources, req.params.aid);
  if (!s.filename) throw new Problem("Item not found.", "NOT_FOUND", 404);
  const entry = getFile(s.id);
  if (!entry) throw new Problem("Item not found.", "NOT_FOUND", 404);
  res.setHeader("Content-Type", s.mime || "application/octet-stream");
  if (s.kind !== "image") {
    res.setHeader("Content-Disposition", `attachment; filename="${s.filename.replace(/"/g, "")}"`);
  }
  res.send(entry.buffer);
});

api.delete("/projects/:pid/attachments/:aid", (req, res) => {
  const p = loadProject(req);
  const s = findById(p.sources, req.params.aid);
  if (!s.filename) throw new Problem("Item not found.", "NOT_FOUND", 404);
  if (s.submitted) {
    throw new Problem("Submitted replies are preserved in history.");
  }
  s.removed = true;
  if (!s.reply) {
    p.dirty = true;
    refresh(p);
  }
  if (!p.analysis || s.reply) {
    p.sources = p.sources.filter((item) => item.id !== s.id);
    const saved = saveProject(req.briefSession.guest, p);
    deleteFile(s.id);
    return res.json(saved);
  }
  res.json(saveProject(req.briefSession.guest, p));
});

api.post("/projects/:pid/analyse", async (req, res, next) => {
  try {
    const p = loadProject(req);
    await projectAnalysisHybrid(p);
    res.json(saveProject(req.briefSession.guest, p));
  } catch (err) {
    next(err);
  }
});

api.patch("/projects/:pid/requirements/:rid", (req, res) => {
  const p = loadProject(req, true);
  editRequirement(p, findById(p.analysis.requirements, req.params.rid), requireObjectBody(req));
  res.json(saveProject(req.briefSession.guest, p));
});

api.get("/projects/:pid/requirements/:rid/impact", (req, res) => {
  const p = loadProject(req, true);
  res.json(getImpactPreview(p, req.params.rid));
});

api.post("/projects/:pid/conflicts/:rid/resolve", (req, res) => {
  const p = loadProject(req, true);
  resolveConflict(p, findById(p.analysis.requirements, req.params.rid), requireObjectBody(req));
  res.json(saveProject(req.briefSession.guest, p));
});

const handleQuestion = async (req, res, next) => {
  try {
    const p = loadProject(req, true);
    const inp = requireObjectBody(req);
    const q = findById(p.questions, req.params.qid);
    const op = inp.action;
    if (op === "simplify" || op === "regenerate") {
      const r = (p.analysis.requirements || []).find((item) => item.id === q.related) || {
        title: "this requirement",
        area: "scope",
        description: q.reason || q.text,
      };
      let updatedText = "";
      if (canTryGemini(p)) {
        const aiResult = await rewriteQuestionWithGemini(q.text, r, op);
        if (aiResult.ok) updatedText = aiResult.text;
      }
      if (!updatedText) {
        updatedText =
          op === "simplify"
            ? `Can you clarify ${r.title.toLowerCase()}?`
            : q.text !== q.original
              ? q.original
              : `What should we agree on for ${r.title.toLowerCase()}?`;
      }
      q.text = updatedText;
    }
    if ("text" in inp) q.text = validateString(inp.text, 2000);
    if ("status" in inp) {
      if (!["open", "answered", "removed"].includes(inp.status)) {
        throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
      }
      q.status = inp.status;
    }
    buildBrief(p);
    res.json(saveProject(req.briefSession.guest, p));
  } catch (err) {
    next(err);
  }
};
api.patch("/projects/:pid/questions/:qid", handleQuestion);
api.post("/projects/:pid/questions/:qid", handleQuestion);

api.post("/projects/:pid/clarifications", async (req, res, next) => {
  try {
    const p = loadProject(req, true);
    const inp = requireObjectBody(req);
    const sources = (p.sources || []).filter((s) => s.reply && !s.submitted && !s.removed);
    if (inp.text) {
      sources.push(addMessage(p, inp.text, "client reply", { reply: true }));
    }
    await proposalsHybrid(p, sources);
    res.json(saveProject(req.briefSession.guest, p));
  } catch (err) {
    next(err);
  }
});

api.post("/projects/:pid/changes/:cid/:action", (req, res) => {
  const { action } = req.params;
  if (action !== "approve" && action !== "reject") {
    throw new Problem("We couldn’t find that page or project.", "NOT_FOUND", 404);
  }
  const p = loadProject(req, true);
  decide(p, findById(p.changes, req.params.cid), action === "approve", requireObjectBody(req));
  res.json(saveProject(req.briefSession.guest, p));
});

api.patch("/projects/:pid/brief", (req, res) => {
  const p = loadProject(req, true);
  const sections = requireObjectBody(req).sections || {};
  if (!sections || typeof sections !== "object" || Array.isArray(sections)) {
    throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
  }
  if ("instruction" in sections && sections.instruction === null) {
    buildBrief(p);
  }
  for (const [key, value] of Object.entries(sections)) {
    const section = findById(p.brief, key);
    if (key === "instruction") delete section.previous;
    if (value === null) {
      section.text = section.generated;
      section.manual = false;
      section.changed = false;
    } else {
      section.text = validateString(value, Math.max(40000, section.generated.length + 5000), true);
      section.manual = true;
      section.changed = false;
    }
  }
  res.json(saveProject(req.briefSession.guest, p));
});

api.get("/projects/:pid/brief/check", (req, res) => {
  const p = loadProject(req, true);
  res.json(checkBrief(p));
});

api.post("/projects/:pid/brief/rewrite", async (req, res, next) => {
  try {
    const p = loadProject(req, true);
    const section = findById(p.brief, requireObjectBody(req).id);
    if (!canTryGemini(p)) {
      return res.json({ text: section.text, switchedToLocal: true });
    }
    if (section.id === "request" || section.id === "references") {
      return res.json({ text: section.text, keptOriginal: true, reason: "Original evidence cannot be rewritten." });
    }
    const approved = (p.analysis.requirements || []).filter((r) =>
      r.status === "confirmed" || r.status === "excluded",
    );
    const aiResult = await rewriteSectionWithGemini(section, approved);
    if (!aiResult.ok) {
      return res.json({ text: section.text, switchedToLocal: true });
    }
    const safety = checkRewriteSafety(section.text, aiResult.text, section.id);
    if (!safety.ok) {
      return res.json({ text: section.text, keptOriginal: true, reason: safety.reason });
    }
    res.json({ text: aiResult.text });
  } catch (err) {
    next(err);
  }
});

api.post("/projects/:pid/deliverables", (req, res) => {
  const p = loadProject(req, true);
  if ((p.deliverables || []).length >= 100) {
    throw new Problem("Checklist is full.");
  }
  const inp = requireObjectBody(req);
  const d = {
    id: "d" + uid(),
    status: "proposed",
    description: "",
    related: "",
    done: false,
    title: validateString(inp.title, 180),
  };
  if ("description" in inp) d.description = validateString(inp.description, 4000, true);
  if ("related" in inp) {
    if (inp.related) findById(p.analysis.requirements, inp.related);
    d.related = inp.related;
  }
  if ("status" in inp) {
    if (!["confirmed", "proposed", "pending"].includes(inp.status)) {
      throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
    }
    d.status = inp.status;
  }
  if ("done" in inp) {
    if (typeof inp.done !== "boolean") {
      throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
    }
    d.done = inp.done;
  }
  d.manual = true;
  p.deliverables.push(d);
  recompute(p);
  res.json(saveProject(req.briefSession.guest, p));
});

api.patch("/projects/:pid/deliverables/:did", (req, res) => {
  const p = loadProject(req, true);
  const d = findById(p.deliverables, req.params.did);
  const inp = requireObjectBody(req);
  if ("title" in inp) d.title = validateString(inp.title, 180);
  if ("description" in inp) d.description = validateString(inp.description, 4000, true);
  if ("related" in inp) {
    if (inp.related) findById(p.analysis.requirements, inp.related);
    if (inp.related !== d.related) {
      p.analysis.relationships = (p.analysis.relationships || []).filter(
        (e) => !(e.target === d.id && e.type === "delivery"),
      );
    }
    d.related = inp.related;
  }
  if ("status" in inp) {
    if (!["confirmed", "proposed", "pending"].includes(inp.status)) {
      throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
    }
    d.status = inp.status;
  }
  if ("done" in inp) {
    if (typeof inp.done !== "boolean") {
      throw new Problem("Invalid request. Check your input.", "BAD_REQUEST", 400);
    }
    d.done = inp.done;
  }
  if (Object.keys(inp).some((k) => k !== "done")) d.manual = true;
  recompute(p);
  res.json(saveProject(req.briefSession.guest, p));
});

api.delete("/projects/:pid/deliverables/:did", (req, res) => {
  const p = loadProject(req, true);
  const d = findById(p.deliverables, req.params.did);
  p.deliverables = p.deliverables.filter((x) => x.id !== d.id);
  if (!p.hidden_outputs) p.hidden_outputs = [];
  p.hidden_outputs.push(d.id);
  recompute(p);
  res.json(saveProject(req.briefSession.guest, p));
});

api.get("/projects/:pid/assistant/suggestions", (req, res) => {
  const p = loadProject(req);
  res.json({ prompts: getAssistantSuggestions(p) });
});

api.post("/projects/:pid/assistant", async (req, res, next) => {
  try {
    const p = loadProject(req);
    const inp = requireObjectBody(req);
    const text = validateString(inp.text, 2000);
    const tab = validateString(inp.tab || "request", 30);
    const result = await helperHybrid(p, text, tab);
    p.assistant.push({
      text,
      answer: result.answer,
      details: result.details || "",
      references: result.references || [],
      proposal_hint: result.proposal_hint || null,
      at: now(),
    });
    res.json(saveProject(req.briefSession.guest, p));
  } catch (err) {
    next(err);
  }
});

api.get("/projects/:pid/export/:fmt", async (req, res, next) => {
  try {
    const p = loadProject(req, true);
    const { fmt } = req.params;
    if (fmt !== "pdf" && fmt !== "docx") {
      throw new Problem("We couldn’t find that page or project.", "NOT_FOUND", 404);
    }
    const notes = req.query.include_notes === "1";
    const buffer = fmt === "pdf" ? await exportPdf(p, notes) : await exportDocx(p, notes);
    const mime =
      fmt === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `attachment; filename="BriefReady-${p.id.slice(0, 6)}.${fmt}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

api.get("/projects/:pid/:part", (req, res) => {
  const p = loadProject(req, true);
  const { part } = req.params;
  if (part === "requirements" || part === "relationships") {
    return res.json({ [part]: p.analysis[part] });
  }
  if (["questions", "history", "deliverables", "brief"].includes(part)) {
    return res.json({ [part]: p[part] });
  }
  throw new Problem("We couldn’t find that page or project.", "NOT_FOUND", 404);
});

app.use("/api", api);

// --- Page Routes ---
const VALID_TABS = new Set(["request", "review", "relationships", "clarify", "brief"]);

app.get("/", (_req, res) => {
  res.render("landing");
});

app.get("/workspace", (_req, res) => {
  res.render("workspace");
});

app.get("/favicon.ico", (_req, res) => {
  res.redirect(302, "/assets/images/mark.svg");
});

app.get("/workspace/:pid", (req, res) => {
  try {
    getProject(req.briefSession.guest, req.params.pid);
    res.render("workspace");
  } catch {
    res.redirect(302, "/workspace");
  }
});

app.get("/workspace/:pid/:tab", (req, res) => {
  try {
    getProject(req.briefSession.guest, req.params.pid);
    if (!VALID_TABS.has(req.params.tab)) {
      return res.redirect(302, `/workspace/${encodeURIComponent(req.params.pid)}/request`);
    }
    res.render("workspace");
  } catch {
    res.redirect(302, "/workspace");
  }
});

// 404 handler — keep JSON 404 for API/assets, redirect unknown page visits gracefully home
app.use((req, res, next) => {
  if (
    req.method === "GET" &&
    !req.path.startsWith("/api/") &&
    !req.path.startsWith("/assets/") &&
    !req.path.startsWith("/static/") &&
    req.accepts("html")
  ) {
    return res.redirect(302, req.path.startsWith("/workspace") ? "/workspace" : "/");
  }
  next(new Problem("We couldn’t find that page or project.", "NOT_FOUND", 404));
});

// Error handler
app.use((err, req, res, _next) => {
  let status = 500;
  let code = "SERVER_ERROR";
  let message = "Something went wrong. Retry in a moment.";
  if (err instanceof Problem) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if (err?.code === "LIMIT_FILE_SIZE" || err?.type === "entity.too.large") {
    status = 413;
    code = "PAYLOAD_TOO_LARGE";
    message = "Request too large. Use a smaller file or shorter message.";
  } else if (err?.type === "entity.parse.failed") {
    status = 400;
    code = "BAD_REQUEST";
    message = "Invalid request. Check your input.";
  } else {
    console.error("[BriefReady]", err?.message || err);
  }
  if (req.path.startsWith("/api/")) {
    const error = { code, message };
    if (err instanceof Problem && err.details) error.details = err.details;
    return res.status(status).json({ success: false, error });
  }
  res.status(status).render("error", { status, message });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`BriefReady running on http://0.0.0.0:${PORT}`);
});

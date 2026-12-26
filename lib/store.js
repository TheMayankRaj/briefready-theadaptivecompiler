import crypto from "node:crypto";

export class Problem extends Error {
  constructor(message, code = "INVALID_INPUT", status = 422, details = null) {
    super(message);
    this.message = message;
    this.code = code;
    this.status = status;
    if (details) this.details = details;
  }
}

export function uid() {
  return crypto.randomUUID().replace(/-/g, "");
}

export function now() {
  return new Date().toISOString();
}

export function validateString(v, maxlen = 4000, optional = false) {
  if (typeof v !== "string") {
    throw new Problem(`Enter valid text up to ${maxlen.toLocaleString("en-US")} characters.`, "BAD_REQUEST", 400);
  }
  if (!optional && !v.trim()) {
    throw new Problem(`Enter valid text up to ${maxlen.toLocaleString("en-US")} characters.`, "BAD_REQUEST", 400);
  }
  if (v.length > maxlen) {
    throw new Problem(`Enter valid text up to ${maxlen.toLocaleString("en-US")} characters.`, "BAD_REQUEST", 400);
  }
  for (let i = 0; i < v.length; i++) {
    const code = v.charCodeAt(i);
    if (code < 32 && code !== 10 && code !== 9 && code !== 13) {
      throw new Problem(`Enter valid text up to ${maxlen.toLocaleString("en-US")} characters.`, "BAD_REQUEST", 400);
    }
  }
  return v;
}

export function findById(items, key) {
  const found = (items || []).find((item) => item.id === key);
  if (!found) {
    throw new Problem("Item not found.", "NOT_FOUND", 404);
  }
  return found;
}

// In-memory store (replaces SQLite for the AI Studio Node.js runtime).
const sessions = new Map();
const projects = new Map(); // id -> { owner, title, updated, rev, data }
const files = new Map(); // attachmentId -> { buffer, mime, filename }

export function getOrCreateSession(sessionId) {
  if (sessionId && sessions.has(sessionId)) {
    return { id: sessionId, session: sessions.get(sessionId), isNew: false };
  }
  const id = uid();
  const session = {
    guest: uid(),
    csrf: crypto.randomBytes(32).toString("hex"),
    provider: "",
    model: "",
    usable: [],
    createdAt: Date.now(),
  };
  sessions.set(id, session);
  return { id, session, isNew: true };
}

export function listRecentProjects(owner) {
  const out = [];
  for (const row of projects.values()) {
    if (row.owner === owner) {
      out.push({ id: row.data.id, title: row.title, updated: row.updated });
    }
  }
  out.sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0));
  return out;
}

export function normalizeLegacyProject(raw) {
  const p = structuredClone(raw);
  if (typeof p.title !== "string" || !p.title.trim()) p.title = "Untitled project";
  if (typeof p.rev !== "number" || !Number.isFinite(p.rev)) p.rev = 0;
  p.demo = Boolean(p.demo);
  if (typeof p.user_titled !== "boolean") p.user_titled = false;
  p.sources = Array.isArray(p.sources)
    ? p.sources.map((s) => ({
        ...s,
        id: s.id || uid(),
        kind: s.kind || "message",
        text: typeof s.text === "string" ? s.text : "",
        at: s.at || now(),
        rev: typeof s.rev === "number" ? s.rev : 1,
        versions: Array.isArray(s.versions) ? s.versions : [],
      }))
    : [];
  p.history = Array.isArray(p.history) ? p.history : [];
  p.questions = Array.isArray(p.questions) ? p.questions : [];
  p.changes = Array.isArray(p.changes) ? p.changes : [];
  p.brief = Array.isArray(p.brief) ? p.brief : [];
  p.deliverables = Array.isArray(p.deliverables) ? p.deliverables : [];
  p.assistant = Array.isArray(p.assistant) ? p.assistant : [];
  p.dismissed = Array.isArray(p.dismissed) ? p.dismissed : [];
  p.hidden_outputs = Array.isArray(p.hidden_outputs) ? p.hidden_outputs : [];
  p.memory = p.memory && typeof p.memory === "object" ? p.memory : {};
  p.hints = Array.isArray(p.hints) ? p.hints : [];
  p.dirty = Boolean(p.dirty);
  if (p.analysis && typeof p.analysis === "object") {
    p.analysis.requirements = Array.isArray(p.analysis.requirements)
      ? p.analysis.requirements.map((r) => ({
          ...r,
          evidence: Array.isArray(r.evidence) ? r.evidence : [],
          rev: typeof r.rev === "number" ? r.rev : 1,
        }))
      : [];
    p.analysis.relationships = Array.isArray(p.analysis.relationships) ? p.analysis.relationships : [];
    p.analysis.perspectives = Array.isArray(p.analysis.perspectives) ? p.analysis.perspectives : [];
    p.analysis.paragraphs = Array.isArray(p.analysis.paragraphs) ? p.analysis.paragraphs : [];
    p.analysis.areas = p.analysis.areas && typeof p.analysis.areas === "object" ? p.analysis.areas : {};
  } else {
    p.analysis = null;
  }
  return p;
}

export function createProject(owner, demo = false) {
  if (listRecentProjects(owner).length >= 60) {
    throw new Problem("Project limit reached. Delete a project to continue.", "UNPROCESSABLE_ENTITY", 422);
  }
  const id = uid();
  const p = {
    id,
    title: "Untitled project",
    user_titled: false,
    rev: 0,
    demo: Boolean(demo),
    sources: [],
    analysis: null,
    history: [],
    questions: [],
    changes: [],
    brief: [],
    deliverables: [],
    assistant: [],
    dismissed: [],
    hidden_outputs: [],
    memory: {},
    hints: [],
    dirty: false,
  };
  projects.set(id, {
    owner,
    title: p.title,
    updated: now(),
    rev: 0,
    data: structuredClone(p),
  });
  return p;
}

export function getProject(owner, pid) {
  const row = projects.get(pid);
  if (!row || row.owner !== owner) {
    throw new Problem("We couldn’t find that page or project.", "NOT_FOUND", 404);
  }
  return normalizeLegacyProject(row.data);
}

export function saveProject(owner, p, remove = false) {
  const row = projects.get(p.id);
  const expectedRev = p.rev;
  if (!row || row.owner !== owner || row.rev !== expectedRev) {
    throw new Problem("Project changed in another window. Reload before saving again.", "CONFLICT", 409);
  }
  if (remove) {
    projects.delete(p.id);
    for (const s of p.sources || []) {
      if (s.filename) files.delete(s.id);
    }
    return p;
  }
  const next = structuredClone(p);
  next.rev = expectedRev + 1;
  const serialized = JSON.stringify(next);
  if (Buffer.byteLength(serialized, "utf8") > 6_000_000) {
    throw new Problem(
      "Project storage limit reached. Shorten the request or start another project.",
      "UNPROCESSABLE_ENTITY",
      422,
    );
  }
  projects.set(p.id, {
    owner,
    title: next.title,
    updated: now(),
    rev: next.rev,
    data: next,
  });
  return structuredClone(next);
}

export function storeFile(id, buffer, mime, filename) {
  files.set(id, { buffer, mime, filename });
}

export function getFile(id) {
  return files.get(id) || null;
}

export function deleteFile(id) {
  files.delete(id);
}

import crypto from "node:crypto";

export class Problem extends Error {
  constructor(message, code = "INVALID_INPUT", status = 422) {
    super(message);
    this.message = message;
    this.code = code;
    this.status = status;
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

export function createProject(owner, demo = false) {
  if (listRecentProjects(owner).length >= 60) {
    throw new Problem("Project limit reached. Delete a project to continue.", "UNPROCESSABLE_ENTITY", 422);
  }
  const id = uid();
  const p = {
    id,
    title: "Untitled project",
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
  return structuredClone(row.data);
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

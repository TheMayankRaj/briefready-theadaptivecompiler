# BriefReady

**Crazy about clarity.** BriefReady turns scattered client requests, conversations, and plain-text notes into structured, editable project briefs with every requirement linked back to its exact source evidence.

## Running locally

Requires Node.js 20+.

```bash
npm install
cp .env.example .env
npm start
```

Open `http://127.0.0.1:3000/`.

## Environment variables

- `GEMINI_API_KEY` (optional) — Server-side Gemini API key (also falls back to `PRIMARY_API_KEY`). If unset or when quota/limits are reached, BriefReady automatically switches to built-in **Local rules** mode without interrupting the workflow.
- `GEMINI_MODEL` (optional) — Overrides the default model (`gemini-helium`).
- `PORT` (optional) — Server port (defaults to `3000`).
- `MAX_UPLOAD_MB` (optional) — Maximum `.txt` upload size in MB (defaults to `15`).
- `DEMO_MODE` (optional) — Set to `true` to open new sessions directly on the *Luna Studio website* demo project.

## Workspace workflow

1. **Request** — Collect client messages (English, Hindi, or Hinglish) and `.txt` attachments, answer missing-detail hints, and run **Analyse Project**.
2. **Review** — Inspect requirements categorized as Confirmed, Unclear, Missing, Assumptions, Exclusions, Conflicts, and Rejected. Click any quote to highlight its exact source passage.
3. **Relationships** — Explore dependencies, impacts, shared items, conflicts, and deliverables in an interactive Cytoscape.js graph or searchable list.
4. **Clarify** — Copy, edit, simplify, or regenerate prioritized client questions, then paste client replies to approve or reject proposed updates.
5. **Final Brief** — Edit auto-saved brief sections, review notes & sources, manage the deliverables checklist, and export as PDF or DOCX (including Devanagari font support).

## Architecture

- `server.js` — Express 5 server, session/CSRF handling, static assets, EJS pages, and `/api/*` endpoints.
- `lib/` — Store, evidence verification, rule-based and hybrid Gemini analysis, proposal compilation, workflow actions, and PDF/DOCX export.
- `views/` — EJS templates for the landing page, workspace shell, and error view.
- `frontend/static/` — Stylesheets, vendored libraries (Bootstrap, Cytoscape.js, Lucide), and client-side workspace scripts.

Projects are stored in server memory per guest session cookie. Export your PDF or DOCX brief before restarting the server or clearing browser cookies.

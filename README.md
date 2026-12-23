# BriefReady

**Crazy about clarity.**  
Turn vague client requests, scattered chats, and notes into structured, editable project briefs—with every requirement linked back to its exact source evidence.

**Live Website:** [https://briefready-theadaptivecompiler.ai.studio/](https://briefready-theadaptivecompiler.ai.studio/)

---

## Why BriefReady

Poorly specified client requests (*"Build a modern website quickly"*) lead to assumed scope, missed deadlines, and avoidable rework. BriefReady sits **before estimation, contracts, and development**, separating what is clearly stated from what still needs confirmation:

- **Confirmed** — Explicitly stated in the request with verified quote evidence.
- **Unclear** — Mentioned vaguely (e.g., *"modern"*, *"ASAP"*) and needs definition.
- **Missing** — Important project decisions not supplied yet (e.g., budget, audience, timeline, acceptance criteria).
- Plus **Assumptions**, **Exclusions**, **Conflicts**, and **Rejected** items so uncertainty stays visible.

---

## Workspace Workflow (5 Tabs)

1. **Request**
   - Add client messages in **English, Hindi, or Hinglish** (up to 20,000 characters per message; `Ctrl/Cmd + Enter` to send).
   - Attach plain-text (`.txt`) files (up to 15 MB per file, 16 per project). Inspect or remove attachments before analysis.
   - Live typing hints and **Details worth adding** prompts highlight missing core details.
   - Original wording is preserved untouched.

2. **Review**
   - Filter items by status with live counts (**Confirmed**, **Unclear**, **Missing**, **Assumptions**, **Exclusions**, **Conflicts**, **Rejected**).
   - **Click-to-highlight source tracing:** click any quote to open the original message or file with the exact passage highlighted using Unicode character offsets.
   - Edit requirements with change reasons, or confirm / keep / reject assumptions. Every edit is logged in **Requirement History** with restore support.

3. **Relationships**
   - Interactive **Cytoscape.js** graph (plus searchable **List** view) connecting requirements and deliverables.
   - Color-coded by status with typed links (`impact`, `dependency`, `shared`, `conflict`, `delivery`); dashed lines indicate inferred links.
   - Includes node search, link-type filters, zoom/fit controls, and click-to-inspect details.

4. **Clarify**
   - Prioritized client questions (`high`, `medium`, `low`) linked to the exact requirement each resolves.
   - **Copy all**, mark answered/reopen, edit, copy, simplify, regenerate, or remove questions.
   - **Reply-based updates:** paste a client reply (or attach a `.txt` reply) to review **Before / After** proposed changes with reasoning, impact, and quotes. Nothing changes your brief until you click **Accept**, **Edit and accept**, or **Reject**.

5. **Final Brief**
   - **Proposal view:** Auto-saving editable brief sections, compiled **Final Project Instruction**, preview modal, draft comparison, and optional **Rewrite with AI** (locks numbers, currencies, dates, and key terms; disabled on verbatim quotations).
   - **Notes & sources view:** Keeps assumptions, open details, missing items, questions, original request, and supporting evidence separate from confirmed scope.
   - **Checklist view:** Track confirmed, proposed, and pending deliverables with add, edit, complete, remove, and copy controls.
   - **Export:** Download as **PDF** (with Devanagari/Hindi font support) or **DOCX**, with or without supporting notes and checklist.

### Built-In Extras
- **Interactive Demo Mode:** Explore the *Luna Studio website* example directly from the landing page or **Settings**.
- **Adaptive Perspectives:** Selects relevant professional roles (Frontend Developer, Backend Developer, UI/UX Designer, QA Engineer, Security Specialist, etc.) with reasoning and linked items.
- **Brief Readiness Score:** Shows the percentage of defined requirement areas with a per-area breakdown.
- **Project Assistant:** Read-only modal for quick Q&A on dependencies, open decisions, and overview.
- **Automatic Session Recovery:** Stale or expired workspace URLs redirect smoothly to `/workspace`, guest session cookies persist for 30 days, and open tabs refresh session tokens automatically.

---

## AI & Deterministic Safeguards

BriefReady uses a **single multilingual LLM workflow wrapped in deterministic checks**:

- **Live AI:** `@google/genai` calling **`gemini-helium`** via `ai.interactions.create` with strict JSON schemas, `store: false`, and a prompt-injection guard that treats all user text and files as untrusted data.
- **No unsupported confirmations:** Every non-missing claim is verified against source text (`lib/evidence.js`). Claims without matching verbatim quotes are automatically downgraded to **Assumptions**.
- **Numeric & term lock on rewrites:** AI brief rewrites automatically preserve the original text if any number, currency, date, unit, or key qualifier changes.
- **Instant, silent Local rules fallback:** If no API key is configured, or if Gemini hits quota (`429`), overload (`503`), auth/model issues, or a 12-second timeout, BriefReady switches immediately to built-in **Local rules** mode with **no error popups** and automatic cooldown recovery. The sidebar status badge switches cleanly between **`gemini · Live`** and **`Local mode`**.

---

## Technologies Integrated

| Layer | Technologies |
|---|---|
| **Backend & Server** | Node.js (v20+, ES Modules), Express 5, EJS, `dotenv` |
| **Frontend UI** | HTML5, CSS3, Vanilla ES6+ JavaScript, Bootstrap CSS, Lucide Icons, self-hosted Inter & Manrope fonts |
| **Relationship Graph** | Cytoscape.js with structured JSON node/edge models |
| **AI & Multilingual NLP** | Google GenAI SDK (`@google/genai`, `gemini-helium`), plus deterministic rule & regex NLP engine |
| **Evidence Validation** | Custom exact-match & Unicode character-offset verifier, JSON schema validation, numeric/term checks |
| **File Uploads** | Multer (in-memory `.txt` handling, up to 15 MB) |
| **Document Export** | PDFKit with Noto Sans Devanagari (`NotoSansDevanagari.ttf`), `docx` |
| **Session & Security** | In-memory `Map` store, `cookie-parser`, `node:crypto` (CSRF tokens, timing-safe checks), `If-Match` revision control, secret redaction |

---

## Running Locally

Requires **Node.js 20+**.

```bash
npm install
cp .env.example .env
npm start
```

Open `http://127.0.0.1:3000/`.

### Environment Variables

See `.env.example` for the full list of optional settings (never commit real keys):

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Optional server-side Gemini API key (`PRIMARY_API_KEY` also supported). Leave blank to run in **Local rules** mode. |
| `GEMINI_MODEL` | Optional model override (default: `gemini-helium`). |
| `PORT` | Server port (default: `3000`). |
| `MAX_UPLOAD_MB` | Maximum `.txt` attachment size in MB (default: `15`). |
| `DEMO_MODE` | Set to `true` to open new sessions directly on the *Luna Studio website* demo. |

---

## Project Structure

```text
server.js            Express 5 server, session/CSRF handling, page & /api/* routes
lib/
  analysis.js        Local rule engine, adaptive role guides, hybrid Gemini analysis
  evidence.js        Verbatim quote & Unicode offset verification, grounding
  export.js          PDF (PDFKit + Noto Sans Devanagari) and DOCX generation
  gemini.js          @google/genai integration, schemas, timeouts, cooldown fallback
  instruction.js     Compiled Final Project Instruction builder
  proposal.js        Brief sections, numeric/term preservation checks
  store.js           In-memory session, project, and file store with revision checks
  workflow.js        Requirements, history, clarifications, deliverables, assistant
views/               EJS templates (landing, workspace, error, partials)
frontend/static/     CSS, JS, images, and vendored Bootstrap / Cytoscape / Lucide / fonts
```

---

## Current Limitations & Security

- Projects are stored **in server memory per guest session cookie**—export a PDF or DOCX copy before restarting the server or clearing browser cookies.
- File uploads support plain text (`.txt`); paste text from PDFs or DOCX files directly.
- API keys are strictly server-side (`process.env`), never sent to the browser, and checked against model responses before display.
- Exact source quotes aid verification, though user review remains essential for interpretation and scope approval.

---

## Next Steps (Round 3 Roadmap)

- **Click-to-highlight source tracing:** Expanded testing for repeated phrases, punctuation, and Hindi/Hinglish text.
- **Reply-based updates:** Contextual matching improvements and one-click **Undo** confirmation toasts.
- **Conflict detection:** Deeper negation/context checks, dependency conflict flags, and guided resolution options (**Keep A**, **Keep B**, **Merge**, **Ask client**).
- **Local persistence convenience:** Client-side JSON/Markdown export & import and print-ready brief views.

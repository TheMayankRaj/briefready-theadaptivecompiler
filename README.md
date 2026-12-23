# BriefReady

**Crazy about clarity.** BriefReady helps a team turn scattered conversations and material into a project brief they can check with a client. It separates stated requirements, ambiguities, omissions, exclusions, assumptions and conflicts. A source link opens the original passage behind a decision.

## Run locally

For a fresh copy use Python 3.12 or 3.13. This release was tested with Python 3.13 and Streamlit 1.69. Leave any existing local configuration in place. Streamlit serves the original Flask pages and API on one port. The UI assets are vendored and need no Node build.

### macOS or Linux

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
test -f .env || cp .env.example .env
python -m streamlit run streamlit_app.py
```

On a Mac with multiple Python installations, use `python3.13 -m venv .venv` to select the tested interpreter.

### Windows PowerShell

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
python -m streamlit run streamlit_app.py
```

Open [BriefReady](http://127.0.0.1:8501/). Use a consistent hostname. The browser session identifies the guest. Losing the cookie or changing the signing key removes access to earlier projects. Flask creates the database and private directories on startup. The original Flask entry point remains available with `python app.py` on port 5178. For Streamlit, pass `--server.port` to change the listening port.

## Choose an analysis mode

* **Live AI** — Set the builder’s `PRIMARY_API_KEY` and, optionally, your independent `BACKUP_API_KEY` on the server. Restart after configuration changes. No provider key is bundled. A backup alone leaves new projects in local mode. In **Settings → Test connection**, check the model list and a small structured response. The test includes an image unless vision is disabled. Up to four candidates are tried, up to two shown, and successful checks are cached for 30 minutes. These probes and live calls may incur charges. An unavailable preferred model requires selection of a verified option.
* **Automatic fallback** — Each operation starts on primary. Invalid credentials, rejected provider permissions, rate limits, exhausted quota, timeouts, network failures and temporary service errors allow one switch to the backup within the request deadline. Invalid input, unsupported models and malformed responses do not trigger a switch. Both providers must support the content of the request. When both fail, the app retains the saved request, prior analysis, edited brief and conversation.
* **Provider choice** — Set `AI_PROVIDER` and `BACKUP_PROVIDER` independently to `gemini`, `openai` or `compatible`. For a compatible provider, use its trusted HTTPS API base ending in the appropriate version path, such as `https://provider.example/v1`. It must support a model list and Chat Completions with strict JSON schema. Specify a model for providers with large inventories. Set the matching vision flag to `false` for text-only models.
* **Local rules** — Without a primary key, new requests use a labeled, deterministic text extractor. It looks for explicit phrases, recognizable project types, missing details and possible conflicts. It uses the same review, evidence, approval and export workflow. It has less language coverage and nuance than a model. Inspect every classification. It never calls an LLM.
* **Demo Mode — Example data. Live AI analysis is not connected.** The [separate example project](http://127.0.0.1:8501/workspace?demo=1) runs through the local extractor and stays separate even when keys are present. The landing illustration is interactive. Start a new project for a live request.

Treat material as sensitive. Active sources, uploaded images and approved changes can go to the primary and, on eligible failures, backup provider during analysis. The assistant receives project context. AI question edits and rewrites send the relevant text. Speech uploads go directly from Flask to the configured speech provider on upload. Do not put secrets or unnecessary personal details in requests. Keep keys out of the UI. The server uses the [Google Gen AI SDK](https://github.com/googleapis/python-genai), [OpenAI structured responses](https://developers.openai.com/api/docs/guides/structured-outputs) and [OpenAI transcription API](https://developers.openai.com/api/docs/guides/speech-to-text).

## Final Project Instruction

Open **Final Brief → Proposal**. The instruction appears below the project title. It uses reviewed facts, explicit exclusions, confirmed deliverables and approved replies. Open topics are phrased as decisions for the client. A generic application request leaves platform choice open and a bare amount retains its original currency ambiguity. Review the paragraph before sharing, especially for mixed-language requests or multiple decisions in one sentence.

- **Copy brief** and the instruction’s copy icon put just the paragraph on the clipboard. The files icon beside it copies all proposal sections.
- Edit the paragraph directly. The same autosave, preview and export flow applies to it. The refresh icon lets you compare and restore the generated version.
- Review edits and accepted clarifications regenerate the instruction when the facts change. **Compare previous draft** lets you recover a displaced manual draft. Manual changes to individual document sections are independent of reviewed requirements. Use Review or Clarify to change the underlying facts.
- The generator uses the existing analysis in both AI and local modes. Regeneration does not send another provider request. Supporting notes and the checklist stay in their separate views.

## Five-minute demonstration

1. Click **Start a Project**. Enter “I want a modern website for my bakery with online ordering. I need it quickly.” Click **Add message**, then add “Include a product catalogue, but no online payment.” Upload a text file with a budget or audience. Keep typed requests in English, Hindi or Hinglish. For broader multilingual understanding use live AI.
2. Open **What you have told us** and try a missing-detail suggestion. Click **Analyse Project**. The current draft is submitted first. In **Review**, compare confirmed online ordering, unclear wording and exclusions. Click a quotation for highlighted evidence. Open the professional perspectives and the readiness breakdown.
3. In **Relationships**, select a node or an edge, filter connections, search, zoom or switch to **List**. Dashed links are inferred. Isolated items remain searchable and available in List.
4. In **Clarify**, edit or copy a question. Paste “The website must be delivered within 30 days.” Choose **Review reply**. Inspect the suggested timeline, evidence and potential impact, then accept it. Rejected replies stay in the source history. Use the header history button to inspect or restore a version.
5. In **Final Brief → Proposal**, edit a section and try preview, copy, PDF and DOCX. **Notes & sources** keeps the original request, evidence, unresolved details and questions separate, with optional exports including notes. Open **Checklist** to add and complete a deliverable. Status and completion are independent. Open questions never block export.
6. Ask the **Project Assistant** about missing information. Its read-only conversation stays separate. Rename a project from the header. Find it again using the sidebar search. Projects persist across reloads in this guest session.

## Implementation and feature checklist

| Area | Implementation |
| --- | --- |
| Request | Message IDs, gradual input, attachment removal, draft hints, source-linked memory and a separate demo |
| Review | Six states, editable requirements, confirm/keep/reject actions, exact quotes, numbered PDF pages and visual interpretations |
| Decisions | Domain-based professional perspectives, priority questions, reply upload, accept/reject/edit, change log and restoration |
| Graph | Cytoscape.js dependency, impact, shared, conflict and delivery links, explanations, search, filters, zoom, fit and text view |
| Document | Client-voice proposal, separate supporting notes, manual edit protection, AI rewrite preview, checklist, copy, ReportLab PDF and python-docx export |
| Workspace | Responsive HTML, Jinja, Bootstrap 5, Lucide, vanilla JS, project management, assistant, settings, status and autosave |
| Backend | Flask REST routes, Pydantic schemas, SQLite, extractors, provider adapters, error pages, Pytest, browser tests and GitHub Actions |

### Data flow

`streamlit_app.py` mounts `app.py` through the Streamlit ASGI server. The Flask app serves Jinja pages and same-origin JSON under `/api`. `backend/routes.py` verifies the guest and delegates to `backend/analysis.py` and `backend/workflow.py`. A single structured model request uses the shared role library and prompts. Model discovery, temporary retry and one schema repair attempt are separate calls. Questions derive from unresolved requirements. The assistant never executes changes. `backend/proposal.py` compiles reviewed facts, checks linked paragraphs against the evidence and preserves manual edits for comparison. Numeric changes in AI rewrites are rejected. Always review a suggestion before accepting.

`services/evidence_service.py` verifies exact passages, allowing case and whitespace correction only when it can return a real substring. Offsets are Unicode character ranges with an exclusive end, relative to a page for PDFs. Unverified claims are downgraded. Images link to the original and do not yield verified text quotes. The readiness score is the percentage of represented areas that are defined. Missing or unclear items keep an area open. It measures information coverage only.

`database/database.py` creates a SQLite WAL database. Each project is one versioned JSON document with an owner, revision, title and update time. Owner checks apply to every read, write, attachment and export. The browser sends the revision with each write. A stale write returns HTTP 409. Analysis and approvals are committed in a single conditional write after validation. SQLite schema versions use `PRAGMA user_version`. Startup refuses a newer schema. Back up the database and uploads together before migrations. Use SQLite's backup API or stop writes before copying the database and its WAL.

### Environment

The server reads configuration centrally in `config.py`. Development reads `.env` beside the source without exporting keys into subprocesses. Environment values override the development file. Streamlit loads top-level Secrets before initializing Flask. Keep only one deployed value for each setting. In production set `APP_ENV=production` in the host environment. Production does not read the local dotenv file.

| Variable | Use |
| --- | --- |
| `APP_ENV`, `FLASK_DEBUG` | development or production, debugging disabled by the entry point |
| `SECRET_KEY` | Strong random session signing key. Required in production. Render generates one. Development stores a private key under the data directory if unset. |
| `AI_PROVIDER`, `BACKUP_PROVIDER` | gemini, openai or compatible. `PRIMARY_PROVIDER` overrides `AI_PROVIDER` if set. |
| `PRIMARY_API_KEY`, `BACKUP_API_KEY` | Private, distinct credentials. `GEMINI_API_KEY` is a legacy backup-only alias. `OPENAI_API_KEY` can supply the primary when OpenAI is explicitly selected. |
| `PRIMARY_MODEL`, `BACKUP_MODEL` | Optional preferred model IDs. Legacy provider model variables are also supported. |
| `PRIMARY_BASE_URL`, `BACKUP_BASE_URL` | Required HTTPS base for compatible endpoints only. Never embed credentials in a URL. |
| `PRIMARY_VISION`, `BACKUP_VISION` | true by default. Use false for a text-only endpoint. |
| `DATA_DIR` | Local default ./instance, Render /var/data |
| `DATABASE_PATH` | Local ./instance/briefready.db, Render /var/data/briefready.db |
| `UPLOAD_FOLDER` | Local ./instance/uploads, Render /var/data/uploads |
| `MAX_UPLOAD_MB` | 15 by default, range 1–25 |
| `AI_TIMEOUT_SECONDS` | 90 by default, range 5–100. Gunicorn timeout 120. |
| `DEMO_MODE` | false by default. true opens an example when visiting the workspace root. |
| `SESSION_COOKIE_SECURE` | false on local HTTP. Always true in production. |
| `SPEECH_PROVIDER`, `SPEECH_API_KEY`, `SPEECH_MODEL` | Optional. Set openai, a private key and an available transcription model together. Browser recording needs microphone permission and a secure context or loopback. |
| `PORT` | Development defaults to 5178. Render provides the production port. |

## Verification

```sh
python -m pip install -r requirements-dev.txt
python -m pytest -q tests/test_workflow.py
python -m playwright install chromium
BROWSER_TESTS=1 python -m pytest -q
python tests/production_smoke.py
python tests/streamlit_smoke.py
```

Set `CHROME_CHANNEL=chrome` to use an installed Google Chrome. In PowerShell use `$env:BROWSER_TESTS="1"` before running pytest. The Gunicorn smoke test needs macOS or Linux. It uses temporary storage, a temporary key, an isolated loopback port, the production worker settings and no paid calls. The browser suite uses temporary databases. Default tests mock provider transport, including speech. An administrator with a real key can opt in to a small paid verification with `LIVE_SMOKE=1 python -m pytest -q tests/test_workflow.py -k test_live`. Run a real new-project analysis after that to check output quality.

CI checks both server entry points. The Streamlit test runs a browser against isolated storage, then repeats with temporary Secrets and an in-memory transport simulating a rate-limited primary, successful backup and recovery. It sends no project data to an external provider. The [workflow](.github/workflows/ci.yml) needs no production secrets.

## Streamlit deployment

1. In [Streamlit Community Cloud](https://share.streamlit.io/), [grant private repository access](https://docs.streamlit.io/deploy/streamlit-community-cloud/get-started/connect-your-github-account). Choose [Create app](https://docs.streamlit.io/deploy/streamlit-community-cloud/deploy-your-app/deploy) and select the private repository, branch `main`, entry point `streamlit_app.py` and Python 3.13. Community Cloud uses a full-page Streamlit component to display the same interface and send requests to the existing Flask handlers. Each tab keeps a private session identifier. Reopening the workspace in the same tab after a reload restores saved projects while storage is available.
2. In **Advanced settings → Secrets**, use the field names in [.streamlit/secrets.toml.example](.streamlit/secrets.toml.example). Supply a stable random `SECRET_KEY` of at least 32 characters for sessions, plus independent provider credentials. Keep `APP_ENV = "production"` and set `STREAMLIT_UI = "component"` on Community Cloud. Keep all fields at the top level. [Streamlit Secrets instructions](https://docs.streamlit.io/deploy/streamlit-community-cloud/deploy-your-app/secrets-management). Never commit the filled values. The same format works in a local ignored `.streamlit/secrets.toml`, with `APP_ENV = "development"` for local HTTP.
3. Set `AI_PROVIDER`, `PRIMARY_API_KEY`, `BACKUP_PROVIDER` and `BACKUP_API_KEY`. Optional `PRIMARY_MODEL` and `BACKUP_MODEL` choose specific model IDs. Use the corresponding base URL field only for a compatible provider. Leave both API keys blank for local rules. Deploy the app and open the assigned HTTPS URL. A private repository produces a private app by default. To share only the app, follow the [app visibility instructions](https://docs.streamlit.io/deploy/streamlit-community-cloud/share-your-app).
4. Local Streamlit storage defaults to `./instance`. Treat Cloud files, uploads and SQLite data as temporary. Download the proposal and any needed notes before a reboot or redeploy. Use a persistent volume on a host that supports one if long-term retention is required.
5. After deployment, check the HTTPS URL in a private browser, confirm the landing page loads, test Settings, submit a sample request and file, review and approve a reply, edit the brief, then copy and download both formats. Check the provider dashboards on a controlled test configuration with a rate-limited primary to verify a single backup request. Restore the normal primary limits and verify the next operation returns to primary. Use test data and set provider spending limits before public access.

## GitHub upload and optional Render setup

1. Create an empty GitHub repository under the intended account. From this project root review `git status --short`, `git check-ignore -v .env instance/briefready.db uploads/example`, `git ls-files`, `git diff --cached --stat` and staged text for secrets. Ensure only the blank credential templates are tracked. Verify `git check-ignore -v .env.local .streamlit/secrets.toml` too. If a key entered Git history, revoke or rotate it before any push. Review the history separately.
2. Once authorized, stage reviewed files, commit and push to your own repository. Replace the example remote below. The two release directories have independent Git indexes. For a source ZIP, run `git init -b main` first if no local repository exists.

```sh
git add .env.example .gitignore .github .streamlit/config.toml .streamlit/secrets.toml.example streamlit_app.py cloud_ui.py cloud_bridge.js packages.txt app.py config.py requirements*.txt README.md backend database docs frontend prompts services tests render.yaml
git diff --cached --check
git status --short
git ls-files
# Inspect staged content before the following steps.
git commit -m "Build BriefReady project workspace"
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
```

3. In Render select **New → Blueprint** and connect the GitHub repository. Review [render.yaml](render.yaml) and pricing before creation. It defines one Python web service, a generated secret, `/health` and a paid 1 GB disk. The [Render Blueprint reference](https://render.com/docs/blueprint-spec) describes the fields. [Persistent disks](https://render.com/docs/disks) require a paid service. Ephemeral free hosting can lose uploads and all project history on restart or redeploy.
4. Set `PRIMARY_API_KEY` privately. Configure the optional backup and any non-default provider settings in the environment. Leave model names blank for discovery or specify a verified preferred model. Set all three production storage paths as shown above. Do not change the signing key between deploys unless you intend to invalidate sessions.
5. For manual configuration choose a [Python Web Service](https://render.com/docs/deploy-flask). Use the same environment, disk and commands.

```sh
pip install -r requirements.txt
gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 120
```

6. After deployment check HTTPS `/health`, `/`, `/workspace` and Settings. Test a new request with an attachment, inspect source links, approve a reply, edit a section and download both formats. Verify isolation in a private window. Restart the service and reopen the project in the original browser to verify disk persistence. Set provider-side spend limits and monitor disk space.

## Security, limits and troubleshooting

- Signed HttpOnly SameSite=Lax sessions, HTTPS-only production cookies, per-session CSRF tokens, parameterized SQLite queries, CSP and escaped rendering. Authentication is guest-only. There is no account recovery or cross-device synchronization.
- Uploaded originals have random server names outside static assets. Text extraction accepts UTF-8 TXT, DOCX paragraphs and tables, and unlocked text PDFs of up to 40 pages, with at most 50,000 characters per file. Export scanned pages to images for vision. A removed attachment previously used in analysis stays archived for evidence until project deletion. Reanalyse to remove it from active scope.
- PNG, JPEG and WebP are decoded and size-checked. Vision uses the configured provider. Optional Tesseract with English and Hindi language packs can extract text locally. Its absence limits key-free image handling. Audio accepts WAV, MP3 and M4A up to ten minutes. Browser recordings stop after three minutes. If speech upload fails, check model availability, format, microphone permissions and service quota.
- Messages are capped at 20,000 characters, projects at 16 attachments and 60 projects per guest. AI payloads are bounded to 115,000 serialized characters plus supported images. Split large projects when prompted. Local classification uses phrase matching, so review negation, mixed languages, repeated changes and novel domains carefully. A verified quotation proves the passage exists. Its interpretation still needs review.
- Requests to analysis, assistance, model and upload routes share per-guest, address and global rate limits. Limits live in one worker and reset on restart. Single-instance SQLite and disk storage suit a hackathon. Before broader production use, add storage retention and monitoring, backups, stronger abuse controls, operational logging with redaction and an independent security review. Private server storage has no application-level encryption.
- If a save conflicts, preserve your text, refresh and review the newer version. With no provider, the local workflow remains usable. For an unavailable model, run Test connection and select a verified model. A failed provider call never substitutes the example project.
- The PDF embeds Noto Sans Devanagari. Some specialist symbols or emoji may require a different font. Use DOCX for further typography changes. [Landing artwork and generation prompt](docs/artwork.md), [font license](services/fonts/OFL.txt) and [frontend library notices](frontend/static/vendor/LICENSES.txt) are included.

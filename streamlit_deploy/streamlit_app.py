"""BriefReady — Streamlit Community Cloud web application."""

from __future__ import annotations

import html
import re

import streamlit as st

import briefready_core as br

st.set_page_config(
    page_title="BriefReady — Crazy about clarity.",
    page_icon="✦",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
    <style>
      .stApp { background-color: #f7f9fc; color: #142449; }
      section[data-testid="stSidebar"] { background-color: #ffffff; border-right: 1px solid #e3eaf4; }
      .br-card {
        background: #ffffff;
        border: 1px solid #e3eaf4;
        border-radius: 12px;
        padding: 1rem 1.15rem;
        margin-bottom: 0.75rem;
      }
      .br-brand { font-weight: 800; font-size: 1.25rem; color: #142449; letter-spacing: -0.02em; }
      .br-sub { color: #546685; font-size: 0.88rem; margin-bottom: 0.75rem; }
      .br-badge {
        display: inline-block;
        padding: 0.15rem 0.55rem;
        border-radius: 999px;
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: capitalize;
        margin-right: 0.35rem;
      }
      .br-confirmed { background: #e6f7f0; color: #147a57; }
      .br-unclear { background: #fff5e0; color: #9c6200; }
      .br-missing { background: #fdecec; color: #b4232c; }
      .br-inferred { background: #f1ebfe; color: #5d36b0; }
      .br-excluded { background: #eef1f6; color: #536076; }
      .br-conflicting { background: #fff0e5; color: #b64e0b; }
      .br-rejected { background: #f3f4f6; color: #6b7280; }
      .br-quote {
        margin-top: 0.5rem;
        padding: 0.5rem 0.75rem;
        background: #f5f8fd;
        border-left: 3px solid #2257fa;
        border-radius: 6px;
        font-size: 0.88rem;
        color: #233455;
      }
      .br-banner {
        background: #edf3ff;
        color: #1c44b8;
        border: 1px solid #cddcff;
        border-radius: 8px;
        padding: 0.5rem 0.85rem;
        font-size: 0.88rem;
        margin-bottom: 0.75rem;
      }
      .br-banner.warn {
        background: #fff7e6;
        color: #8f5800;
        border-color: #f4d695;
      }
    </style>
    """,
    unsafe_allow_html=True,
)


def _init_state() -> None:
    if "projects" not in st.session_state:
        demo = br.create_demo_project()
        st.session_state.projects = {demo["id"]: demo}
        st.session_state.current_id = demo["id"]
    if "review_filter" not in st.session_state:
        st.session_state.review_filter = "confirmed"


def _current() -> dict:
    _init_state()
    projects = st.session_state.projects
    cid = st.session_state.get("current_id")
    if cid not in projects:
        if not projects:
            proj = br.new_project()
            projects[proj["id"]] = proj
        st.session_state.current_id = next(iter(projects))
    return projects[st.session_state.current_id]


def _safe_filename(title: str, ext: str) -> str:
    clean = re.sub(r"[^\w\s-]", "", title or "brief").strip() or "brief"
    return f"{clean}.{ext}"


def _dot_escape(text: str) -> str:
    return (text or "").replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")


def _render_sidebar(p: dict) -> None:
    with st.sidebar:
        st.markdown('<div class="br-brand">✦ BriefReady</div><div class="br-sub">Crazy about clarity.</div>', unsafe_allow_html=True)
        c1, c2 = st.columns(2)
        if c1.button("＋ New project", use_container_width=True, type="primary"):
            proj = br.new_project()
            st.session_state.projects[proj["id"]] = proj
            st.session_state.current_id = proj["id"]
            st.rerun()
        if c2.button("▶ Try demo", use_container_width=True):
            demo = br.create_demo_project()
            st.session_state.projects[demo["id"]] = demo
            st.session_state.current_id = demo["id"]
            st.rerun()

        st.divider()
        st.caption("RECENT PROJECTS")
        query = st.text_input("Search projects", placeholder="Search projects", label_visibility="collapsed")
        rows = sorted(st.session_state.projects.values(), key=lambda x: x.get("updated", ""), reverse=True)
        if query:
            rows = [r for r in rows if query.lower() in r["title"].lower()]
        for row in rows:
            prefix = "▸ " if row["id"] == p["id"] else ""
            if st.button(f"{prefix}{row['title']}", key=f"open_{row['id']}", use_container_width=True):
                st.session_state.current_id = row["id"]
                st.rerun()

        st.divider()
        st.caption("MODE")
        st.info("Local rules mode — deterministic extraction, evidence quotes, brief builder, and PDF/DOCX export work with no API key.")

        with st.expander("Project Assistant"):
            for entry in p.get("assistant", [])[-6:]:
                st.markdown(f"**You:** {entry['text']}")
                st.markdown(entry["answer"])
            with st.form(f"assistant_form_{p['id']}", clear_on_submit=True):
                q = st.text_area("Ask about this project", placeholder="What details are still missing?", height=70)
                if st.form_submit_button("Ask assistant", use_container_width=True):
                    if q.strip():
                        p["assistant"].append({"text": q.strip(), "answer": br.assistant_reply(p, q.strip()), "at": br.now()})
                        st.rerun()


def _render_insights(p: dict) -> None:
    a = p.get("analysis")
    if a:
        defined = sum(1 for v in a["areas"].values() if v == "defined")
        total = max(len(a["areas"]), 1)
        st.markdown(f"#### Brief readiness: **{a['score']}%**")
        st.progress(a["score"] / 100)
        st.caption(f"{defined} of {total} areas defined.")
        with st.expander("See breakdown"):
            for k, v in a["areas"].items():
                st.write(f"**{k.title()}** — `{v}`")
        with st.expander("Perspectives"):
            for role in a.get("perspectives", []):
                st.markdown(f"**{role['name']}**")
                st.caption(role["why"])
                st.write(role["finding"])

    with st.expander("What you have told us", expanded=not bool(a)):
        mem = p.get("memory", {})
        if not mem:
            st.caption("Your notes and detected details appear here as you add context.")
        for key, group in mem.items():
            st.markdown(f"**{key}**")
            for item in group:
                st.write(f"• {item['text']}")


def _tab_request(p: dict) -> None:
    main_col, side_col = st.columns([2.2, 1], gap="large")
    with main_col:
        st.subheader("Project request")
        st.caption("Add the original request, conversation snippets, or project documents (.txt, .pdf, .docx).")

        convo = [s for s in p["sources"] if not s.get("reply") and not s.get("removed")]
        if convo:
            for s in convo:
                label = s.get("original_name") or ("You" if s["kind"] == "message" else s["kind"].title())
                st.markdown(
                    f'<div class="br-card"><strong>{html.escape(label)}</strong>'
                    f'<div style="margin-top:0.35rem;white-space:pre-wrap;">{html.escape(s["text"][:4000])}</div></div>',
                    unsafe_allow_html=True,
                )
        else:
            st.info("Start with a rough idea below. You can refine gaps and conflicts after analysis.")

        with st.form(f"msg_form_{p['id']}", clear_on_submit=True):
            msg = st.text_area(
                "Describe your project",
                placeholder="e.g. I want a modern website for my bakery with online ordering and a product catalogue, but no online payment. Budget is ₹80,000.",
                height=130,
            )
            b1, b2 = st.columns([1, 1])
            add_btn = b1.form_submit_button("Add message", use_container_width=True)
            analyse_btn = b2.form_submit_button("✦ Analyse Project", type="primary", use_container_width=True)
            if add_btn or analyse_btn:
                try:
                    if msg.strip():
                        br.add_message(p, msg)
                    if analyse_btn:
                        br.run_analysis(p)
                        st.success("Analysis updated! Open the Review, Relationships, Clarify, or Final Brief tabs.")
                    st.rerun()
                except Exception as exc:
                    st.error(str(exc))

        uploads = st.file_uploader(
            "Attach documents (.txt, .pdf, .docx)",
            type=["txt", "pdf", "docx"],
            accept_multiple_files=True,
            key=f"uploader_{p['id']}",
        )
        if uploads and st.button("Attach uploaded file(s)", key=f"attach_{p['id']}"):
            added = 0
            for uf in uploads:
                try:
                    src = br.extract_uploaded_file(uf.name, uf.getvalue(), reply=False)
                    if not any(s.get("original_name") == uf.name and s.get("text") == src["text"] for s in p["sources"]):
                        p["sources"].append(src)
                        p["dirty"] = True
                        added += 1
                except Exception as exc:
                    st.error(f"{uf.name}: {exc}")
            if added:
                br.refresh(p)
                st.success(f"Attached {added} file(s). Click Analyse Project to include them.")
                st.rerun()

        if p.get("hints"):
            st.markdown("##### Details worth adding")
            for h in p["hints"]:
                hc1, hc2 = st.columns([5, 1])
                hc1.write(f"• {h['text']}")
                if hc2.button("Dismiss", key=f"dismiss_{h['id']}"):
                    p["dismissed"].append(h["id"])
                    br.refresh(p)
                    st.rerun()

    with side_col:
        _render_insights(p)


def _tab_review(p: dict) -> None:
    if not p.get("analysis"):
        st.info("Analyse your project in the **Request** tab first.")
        return
    a = p["analysis"]
    main_col, side_col = st.columns([2.2, 1], gap="large")
    with main_col:
        st.subheader("Requirement review")
        st.caption(f"Detected domain: {a['domain']} · Engine: {a.get('engine', 'Local rules')}")

        statuses = [k for k in br.STATUS_LABELS if k != "rejected" or any(r["status"] == "rejected" for r in a["requirements"])]
        counts = {k: sum(1 for r in a["requirements"] if r["status"] == k) for k in statuses}
        labels = [f"{br.STATUS_LABELS[k]} ({counts[k]})" for k in statuses]
        default_idx = statuses.index(st.session_state.review_filter) if st.session_state.review_filter in statuses else 0
        chosen_label = st.radio("Filter by status", labels, index=default_idx, horizontal=True, label_visibility="collapsed")
        active_status = statuses[labels.index(chosen_label)]
        st.session_state.review_filter = active_status

        matching = [r for r in a["requirements"] if r["status"] == active_status]
        if not matching:
            st.info(f"No {br.STATUS_LABELS[active_status].lower()} items in this project.")
        for r in matching:
            ev_html = ""
            for e in r.get("evidence", []):
                page_txt = f" · Page {e['page']}" if e.get("page") else ""
                ev_html += f'<div class="br-quote"><strong>{html.escape(e.get("filename") or e.get("type", "source"))}{page_txt}:</strong> “{html.escape(e["quote"])}”</div>'
            q_html = f'<div style="margin-top:0.45rem;"><strong>Question:</strong> {html.escape(r["question"])}</div>' if r.get("question") and r["status"] in ("missing", "inferred", "unclear", "conflicting") else ""
            st.markdown(
                f'<div class="br-card">'
                f'<span class="br-badge br-{r["status"]}">{html.escape(br.STATUS_LABELS[r["status"]])}</span>'
                f'<small style="color:#64748b;">{html.escape(r["area"])}</small>'
                f'<h4 style="margin:0.4rem 0 0.25rem 0;">{html.escape(r["title"])}</h4>'
                f'<div style="white-space:pre-wrap;">{html.escape(r["description"])}</div>'
                f'{q_html}{ev_html}</div>',
                unsafe_allow_html=True,
            )
            if r["status"] == "inferred":
                ac1, ac2, _ = st.columns([1, 1, 3])
                if ac1.button("Confirm", key=f"conf_{r['id']}"):
                    r["status"] = "confirmed"
                    r["manual"] = True
                    br.recompute(p)
                    st.rerun()
                if ac2.button("Reject", key=f"rej_{r['id']}"):
                    r["status"] = "rejected"
                    r["manual"] = True
                    br.recompute(p)
                    st.rerun()
            with st.expander("Edit requirement"):
                with st.form(f"edit_req_{r['id']}"):
                    new_t = st.text_input("Title", value=r["title"])
                    new_d = st.text_area("Description", value=r["description"])
                    if st.form_submit_button("Save changes"):
                        r["title"] = new_t.strip() or r["title"]
                        r["description"] = new_d.strip() or r["description"]
                        r["manual"] = True
                        br.recompute(p)
                        st.rerun()

    with side_col:
        _render_insights(p)


def _tab_relationships(p: dict) -> None:
    if not p.get("analysis"):
        st.info("Analyse your project in the **Request** tab first.")
        return
    a = p["analysis"]
    st.subheader("Relationships")
    st.caption("Explore dependencies, impacts, conflicts, and delivery links across requirements.")

    nodes = [r for r in a["requirements"] if r["status"] != "rejected"] + p.get("deliverables", [])
    node_map = {n["id"]: n for n in nodes}

    c1, c2 = st.columns([2, 1])
    search = c1.text_input("Search nodes", placeholder="Filter by title...")
    edge_type = c2.selectbox("Relationship type", ["all", "impact", "dependency", "shared", "conflict", "delivery"])

    edges = [
        e for e in a.get("relationships", [])
        if (edge_type == "all" or e["type"] == edge_type)
        and (
            not search
            or search.lower() in node_map.get(e["source"], {}).get("title", "").lower()
            or search.lower() in node_map.get(e["target"], {}).get("title", "").lower()
        )
    ]

    if edges:
        colors = {
            "confirmed": "#e6f7f0",
            "unclear": "#fff5e0",
            "missing": "#fdecec",
            "inferred": "#f1ebfe",
            "excluded": "#eef1f6",
            "conflicting": "#fff0e5",
            "proposed": "#edf3ff",
        }
        dot = ['digraph G { rankdir=LR; node [shape=box style="rounded,filled" fontname="Sans-Serif" fontsize=10 color="#97abcc"]; edge [fontsize=9 color="#546685"];']
        used_ids = {e["source"] for e in edges} | {e["target"] for e in edges}
        for nid in used_ids:
            n = node_map.get(nid)
            if not n:
                continue
            label = f"{n['title'][:36]}\\n({n['status']})"
            fill = colors.get(n["status"], "#ffffff")
            dot.append(f'"{_dot_escape(nid)}" [label="{_dot_escape(label)}" fillcolor="{fill}"];')
        for e in edges:
            style = "dashed" if e.get("status") == "inferred" else "solid"
            dot.append(f'"{_dot_escape(e["source"])}" -> "{_dot_escape(e["target"])}" [label="{_dot_escape(e["type"])}" style={style}];')
        dot.append("}")
        st.graphviz_chart("\n".join(dot), use_container_width=True)

        st.markdown("##### Connection list")
        for e in edges:
            src_t = node_map.get(e["source"], {}).get("title", e["source"])
            tgt_t = node_map.get(e["target"], {}).get("title", e["target"])
            st.markdown(f"**{src_t} → {tgt_t}** · `{e['type']}` — {e['reason']}")
    else:
        st.info("No matching relationships in the current filter.")


def _tab_clarify(p: dict) -> None:
    if not p.get("analysis"):
        st.info("Analyse your project in the **Request** tab first.")
        return
    st.subheader("Client clarification")
    st.caption("Paste a client reply to preview proposed requirement changes before applying them.")

    with st.form(f"reply_form_{p['id']}", clear_on_submit=True):
        reply_text = st.text_area(
            "Client reply",
            placeholder="e.g. The website must be delivered within 30 days.",
            height=100,
        )
        if st.form_submit_button("Review reply", type="primary"):
            try:
                br.propose_changes(p, reply_text)
                st.success("Proposed changes generated below.")
                st.rerun()
            except Exception as exc:
                st.error(str(exc))

    if p.get("changes"):
        st.markdown("##### Proposed changes")
        for c in reversed(p["changes"]):
            prev_desc = (c.get("before") or {}).get("description", "Not specified")
            st.markdown(
                f'<div class="br-card"><small>{html.escape(c["decision"])} · {html.escape(c["area"])}</small>'
                f'<h4 style="margin:0.25rem 0;">{html.escape(c["title"])}</h4>'
                f'<p><strong>Previous:</strong> {html.escape(prev_desc)}</p>'
                f'<p><strong>Proposed:</strong> {html.escape(c["description"])} ({html.escape(c["status"])})</p>'
                f'<div class="br-quote">“{html.escape(c["evidence"]["quote"])}”</div></div>',
                unsafe_allow_html=True,
            )
            if c["decision"] == "pending":
                cc1, cc2, _ = st.columns([1, 1, 3])
                if cc1.button("Accept", key=f"acc_{c['id']}", type="primary"):
                    br.decide_change(p, c["id"], True)
                    st.rerun()
                if cc2.button("Reject", key=f"dec_rej_{c['id']}"):
                    br.decide_change(p, c["id"], False)
                    st.rerun()

    st.divider()
    st.markdown("##### Clarification questions")
    questions = [q for q in p.get("questions", []) if q["status"] != "removed"]
    if not questions:
        st.info("No open questions right now.")
    for q in questions:
        req_title = next((r["title"] for r in p["analysis"]["requirements"] if r["id"] == q["related"]), "")
        st.markdown(
            f'<div class="br-card"><small>{html.escape(q["priority"])} priority · {html.escape(q["status"])} · {html.escape(req_title)}</small>'
            f'<div style="font-weight:600;margin-top:0.25rem;">{html.escape(q["text"])}</div>'
            f'<small style="color:#546685;">{html.escape(q["reason"])}</small></div>',
            unsafe_allow_html=True,
        )
        qc1, qc2, qc3, _ = st.columns([1.2, 1, 1, 3])
        if qc1.button("Mark answered" if q["status"] == "open" else "Reopen", key=f"qa_{q['id']}"):
            q["status"] = "answered" if q["status"] == "open" else "open"
            br.build_brief(p)
            st.rerun()
        if qc2.button("Simplify", key=f"qs_{q['id']}"):
            q["text"] = f"Can you clarify {req_title.lower()}?"
            br.build_brief(p)
            st.rerun()
        if qc3.button("Remove", key=f"qr_{q['id']}"):
            q["status"] = "removed"
            br.build_brief(p)
            st.rerun()


def _tab_brief(p: dict) -> None:
    if not p.get("analysis"):
        st.info("Analyse your project in the **Request** tab first.")
        return
    st.subheader("Final brief")
    pane = st.radio("View", ["Proposal", "Notes & sources", "Checklist"], horizontal=True, label_visibility="collapsed")

    if pane == "Checklist":
        st.markdown("##### Deliverables checklist")
        for d in p.get("deliverables", []):
            checked = st.checkbox(
                f"{d['title']} ({d['status']})",
                value=bool(d.get("done")),
                key=f"del_{d['id']}",
            )
            if checked != bool(d.get("done")):
                d["done"] = checked
                st.rerun()
            if d.get("description"):
                st.caption(d["description"])
        with st.form(f"add_del_{p['id']}", clear_on_submit=True):
            dt = st.text_input("Add deliverable")
            dd = st.text_input("Description (optional)")
            ds = st.selectbox("Status", ["proposed", "pending", "confirmed"])
            if st.form_submit_button("Add deliverable") and dt.strip():
                p["deliverables"].append({"id": "d" + br.uid(), "title": dt.strip(), "description": dd.strip(), "related": "", "status": ds, "done": False, "manual": True})
                br.recompute(p)
                st.rerun()
        return

    include_notes = pane == "Notes & sources"
    d1, d2 = st.columns([1, 1])
    d1.download_button(
        "⬇ Download PDF with notes" if include_notes else "⬇ Download PDF",
        data=br.export_pdf_bytes(p, include_notes),
        file_name=_safe_filename(p["title"], "pdf"),
        mime="application/pdf",
        use_container_width=True,
    )
    d2.download_button(
        "⬇ Download DOCX with notes" if include_notes else "⬇ Download DOCX",
        data=br.export_docx_bytes(p, include_notes),
        file_name=_safe_filename(p["title"], "docx"),
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        use_container_width=True,
    )

    sections = [s for s in p.get("brief", []) if bool(s.get("supporting")) == include_notes]
    if not sections:
        st.info("No supporting notes yet.")
        return

    for s in sections:
        st.markdown(f"**{s['title']}**")
        height = max(80, min(320, 26 * (s["text"].count("\n") + 2) + len(s["text"]) // 4))
        updated = st.text_area(
            s["title"],
            value=s["text"],
            height=height,
            key=f"sec_{p['id']}_{s['id']}",
            label_visibility="collapsed",
        )
        if updated != s["text"]:
            s["text"] = updated
            s["manual"] = True
            s["changed"] = False

    with st.expander("Change history"):
        if not p.get("history"):
            st.caption("Edits and approved replies will appear here.")
        for h in p.get("history", []):
            st.markdown(f"**{h['after']['title']}** · `{h['type']}` — {h['reason']}")


def main() -> None:
    p = _current()
    _render_sidebar(p)

    h1, h2, h3 = st.columns([3.5, 1.2, 0.7])
    with h1:
        new_title = st.text_input("Project title", value=p["title"], label_visibility="collapsed")
        if new_title.strip() and new_title.strip() != p["title"]:
            p["title"] = new_title.strip()[:100]
            if p.get("analysis"):
                br.build_brief(p)
            st.rerun()
    with h2:
        if p.get("analysis"):
            st.metric("Readiness", f"{p['analysis']['score']}%")
    with h3:
        if st.button("🗑 Delete", use_container_width=True):
            del st.session_state.projects[p["id"]]
            st.session_state.current_id = next(iter(st.session_state.projects), None)
            st.rerun()

    if p.get("demo"):
        st.markdown('<div class="br-banner">Demo Mode — Example project running on deterministic local rules.</div>', unsafe_allow_html=True)
    if p.get("dirty") and p.get("analysis"):
        st.markdown('<div class="br-banner warn">Request changed since the last analysis. Click <strong>Analyse Project</strong> in Request to refresh.</div>', unsafe_allow_html=True)

    t1, t2, t3, t4, t5 = st.tabs(["1 · Request", "2 · Review", "3 · Relationships", "4 · Clarify", "5 · Final Brief"])
    with t1:
        _tab_request(p)
    with t2:
        _tab_review(p)
    with t3:
        _tab_relationships(p)
    with t4:
        _tab_clarify(p)
    with t5:
        _tab_brief(p)


if __name__ == "__main__":
    main()

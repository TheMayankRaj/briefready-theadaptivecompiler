"""Self-contained BriefReady deterministic analysis, workflow, and export engine for Streamlit."""

from __future__ import annotations

import hashlib
import json
import re
import uuid
import zipfile
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent
ROLES = json.loads((ROOT / "roles.json").read_text(encoding="utf-8"))
FONT_PATH = ROOT / "fonts" / "NotoSansDevanagari.ttf"

PRIORITIES = {"high": 0, "medium": 1, "low": 2}
STATUS_LABELS = {
    "confirmed": "Confirmed",
    "unclear": "Unclear",
    "missing": "Missing",
    "inferred": "Assumptions",
    "excluded": "Exclusions",
    "conflicting": "Conflicts",
    "rejected": "Rejected",
}

GAPS = {
    "objectives": ("Project objective", "What should this project achieve?", "The intended outcome guides scope."),
    "audience": ("Target audience", "Who is this for?", "User needs shape priorities and accessibility."),
    "scope": ("Scope", "What is essential for the first release?", "Scope determines effort and delivery."),
    "budget": ("Budget", "What budget range should we plan for?", "Funding limits available options."),
    "timeline": ("Timeline", "Is there a specific deadline or milestone?", "The delivery date affects sequencing and staffing."),
    "deliverables": ("Expected deliverables", "What should the final handover include?", "Output formats change the work involved."),
    "acceptance": ("Success criteria", "How will you decide the project is successful?", "The team needs a measurable definition of done."),
    "technical": ("Technology preferences", "Are there required platforms, tools or integrations?", "Compatibility may change cost and feasibility."),
    "constraints": ("Constraints", "Are there any limits or standards we must follow?", "Constraints can change the proposed approach."),
    "data": ("Data source", "Where will the input data come from?", "Available data determines feasibility."),
    "format": ("Output format", "What should the analysis return and in which format?", "Consumers need usable results."),
    "access": ("Account access", "Will users need to sign in?", "Account access affects privacy and implementation."),
    "evaluation": ("Evaluation criteria", "How should we evaluate accuracy across languages or input types?", "Performance needs a measurable test."),
    "channel": ("Lead qualification", "What counts as a qualified lead?", "A lead target affects campaign measurement."),
}

_ONES = r"(?:one|two|three|four|five|six|seven|eight|nine)"
_SPOKEN_COUNT = (
    rf"(?:{_ONES}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|"
    rf"(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]{_ONES})?)"
)

PATTERNS = {
    "budget": r"(?:[$₹€£]\s?\d[\d.,]*\s?(?:k|lakh|crore|million)?|(?:budget|बजट|rs\.?|inr|usd)\D{0,14}\d[\d,.]*\s?(?:k|lakh|crore|हजार|लाख)?|\d[\d,.]*\s?(?:rupees|dollars|inr|रुपये|लाख|lakh|crore|k\b)|no budget limit|unlimited budget)",
    "timeline": rf"\b{_SPOKEN_COUNT}\s+(?:days?|weeks?|months?|hours?)\b|\b\d+\s?(?:days?|weeks?|months?|hours?|दिन|हफ्ते|महीने)|\d{1,4}[-/]\d{1,2}[-/]\d{1,4}|\b(?:by |before |in )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d+|no deadline|(?:by|before) (?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)",
    "audience": r"(?:target (?:audience|market)|audience|intended for|for (?:my |our )?(?:customers|students|users|parents|families|adults|buyers|children|teens|travelers|doctors|patients|teams|businesses|shoppers|professionals|people|residents|local \w+)|ग्राहक|के लिए|ke liye)",
    "technical": r"\b(?:shopify|wordpress|react|flask|python|aws|figma|ios|android|node\.?js|mysql|postgres|webflow|stripe|razorpay|api|html|sql|flutter|django)\b",
    "acceptance": r"\b(?:success criteria|acceptance|accuracy|evaluation|measured by|at least \d+|\d+ leads)\b|\d+%",
    "constraints": r"\b(?:gdpr|hipaa|must comply|constraint|cannot exceed|only use|wcag|offline only)\b",
    "background": r"\b(?:currently|problem|struggle|losing|because)\b",
    "dependencies": r"\b(?:depends on|dependent on|requires access|after approval)\b",
    "deliverables": r"\b(?:handover|deliverables?|hand off|source files?|final files?)\b",
}

FEATURES = [
    ("Online ordering", r"online order(?:ing|s)?|order online|ऑनलाइन ऑर्डर"),
    ("Product catalogue", r"product catalog(?:ue)?|product listing|उत्पाद सूची"),
    ("Online payment", r"(?:online |card |digital )?payments?|पेमेंट|भुगतान"),
    ("User login", r"(?:user )?log\s?in|sign[ -]?in|authenticat(?:ion|e)|लॉगिन"),
    ("Account registration", r"(?:user )?registration|sign[ -]?up|create (?:an )?account"),
    ("Guest access", r"without (?:creating an account|an account|registering|logging in)|guest (?:access|checkout)"),
    ("Shopping cart", r"shopping cart|add to cart"),
    ("Checkout", r"\bcheckout\b"),
    ("Delivery", r"\bdelivery\b|डिलीवरी"),
    ("Search", r"\bsearch\b"),
    ("Bookings", r"\bbooking[s]?\b|reservations?"),
    ("Feedback analysis", r"(?:customer )?feedback|फीडबैक"),
    ("Language support", r"(?:hindi (?:and|&|or) english|english (?:and|&|or) hindi|multilingual|हिंदी और अंग्रेजी)"),
    ("Lead generation", r"(?:generate |more )*leads|lead generation"),
    ("Instagram campaign", r"instagram"),
    ("Notifications", r"notifications?|alerts?"),
    ("Reporting", r"reports?|dashboard"),
    ("Inventory", r"inventory|stock management"),
    ("Mobile support", r"mobile[- ]friendly|responsive"),
    ("Data source", r"csv|training data|excel|data from|dataset"),
    ("Output format", r"json|pdf|output format|spreadsheet"),
]

VAGUE = r"\b(?:modern|fast|quickly|quick|asap|soon|simple|easy|user.friendly|affordable|low cost|better|beautiful|premium|scalable|jaldi|sasta|more|maybe|tbd|as soon as possible)\b|जल्दी|आधुनिक|सरल|तेज"
NEG = r"\b(?:no|without|exclude|excluding|avoid|never|do not|don't|not include|not required|nahi|mat)\b|नहीं"

SUPPORT = {"inferred", "unclear", "missing", "pending", "questions", "request", "references"}
TITLES = {
    "title": "Project title",
    "instruction": "Final Project Instruction",
    "overview": "Project overview",
    "background": "Background",
    "objectives": "Project objectives",
    "audience": "Target audience",
    "scope": "Project scope",
    "functional": "Functional requirements",
    "features": "Features and functionality",
    "quality": "Quality requirements",
    "technical": "Technical requirements",
    "dependencies": "Dependencies",
    "constraints": "Constraints",
    "budget": "Budget",
    "timeline": "Timeline",
    "deliverables": "Expected outcomes",
    "acceptance": "Acceptance criteria",
    "excluded": "Out of scope",
    "inferred": "Assumptions",
    "unclear": "Open details",
    "missing": "Missing information",
    "pending": "Pending decisions",
    "questions": "Clarification questions",
    "request": "Original client request",
    "references": "Supporting evidence",
}
DECISIONS = {
    "objectives": "the project objective",
    "audience": "the intended audience",
    "scope": "the scope of work",
    "features": "the feature set",
    "functional": "functional requirements",
    "technical": "technical requirements",
    "quality": "quality expectations",
    "dependencies": "dependencies",
    "constraints": "project constraints",
    "budget": "the budget",
    "timeline": "the delivery schedule",
    "deliverables": "the handover requirements",
    "acceptance": "the acceptance criteria",
    "background": "the project context",
}
GENERIC = {
    "overview": "We are defining the scope of this project. The details below reflect our current requirements.",
    "budget": "We have yet to agree on a project budget.",
    "timeline": "We have yet to agree on a delivery date.",
}


def uid() -> str:
    return uuid.uuid4().hex


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _match(pattern: str, text: str):
    return re.search(pattern, text, re.I)


def _ids(*args: str) -> str:
    return "r" + hashlib.sha256("|".join(args).encode("utf-8")).hexdigest()[:14]


def _series(items: list[str]) -> str:
    unique = list(dict.fromkeys(items))
    if len(unique) < 3:
        return " and ".join(unique)
    return ", ".join(unique[:-1]) + ", and " + unique[-1]


def _sentence(text: str) -> str:
    clean = re.sub(r"\s+", " ", text or "").strip(" ,;:")
    if not clean:
        return ""
    return clean[0].upper() + clean[1:] + ("" if clean[-1] in ".!?।" else ".")


def guides(text: str) -> dict:
    items = {name: roles for name, (pattern, roles) in ROLES.items() if pattern and _match(pattern, text)}
    return items or {"Other": ROLES["Other"][1]}


def context(p: dict) -> list[dict]:
    return [
        s for s in p.get("sources", []) if not s.get("removed") and not s.get("reply") and s.get("kind") != "suggestion"
    ]


def verify(citation: dict, sources: list[dict]) -> dict | None:
    src = next((v for v in sources if v["id"] == citation.get("source")), None)
    if not src:
        return None
    quote = citation.get("quote", "")
    if not quote.strip():
        return None
    parts = src.get("pages") or [src.get("text", "")]
    for idx, text in enumerate(parts):
        start = text.find(quote)
        if start < 0:
            pattern = r"\s+".join(re.escape(w) for w in quote.split())
            if not pattern or len(pattern) > 4000:
                continue
            m = re.search(pattern, text, re.I)
            if not m:
                continue
            start, end = m.span()
        else:
            end = start + len(quote)
        return {
            "source": src["id"],
            "type": src.get("kind", "message"),
            "filename": src.get("filename"),
            "page": idx + 1 if src.get("pages") else None,
            "quote": text[start:end],
            "start": start,
            "end": end,
        }
    return None


def ground(analysis: dict, sources: list[dict]) -> dict:
    for r in analysis["requirements"] + analysis["relationships"]:
        refs = [e for c in r.get("evidence", []) if (e := verify(c, sources))]
        if r.get("status") == "missing":
            refs = []
        r["evidence"] = refs
        unique_verified = {(e["source"], e["quote"]) for e in refs}
        if r.get("status") not in ("inferred", "missing") and len(unique_verified) < (
            2 if r.get("status") == "conflicting" else 1
        ):
            r.update(
                status="inferred",
                reason="Insufficient exact evidence. Confirm with the client.",
                question=f"Should we include {r['title']}?",
            )
    for d in analysis["deliverables"]:
        req = next((r for r in analysis["requirements"] if r["id"] == d["related"]), None)
        if d["status"] == "confirmed" and (
            not req
            or req["status"] != "confirmed"
            or not any(d["title"].casefold() in e["quote"].casefold() for e in req["evidence"])
        ):
            d["status"] = "proposed"
    return analysis


def new_project(title: str = "Untitled project", demo: bool = False) -> dict:
    return {
        "id": uid(),
        "title": title.strip()[:100] or "Untitled project",
        "demo": demo,
        "sources": [],
        "analysis": None,
        "history": [],
        "questions": [],
        "changes": [],
        "brief": [],
        "deliverables": [],
        "assistant": [],
        "dismissed": [],
        "memory": {},
        "hints": [],
        "dirty": False,
        "updated": now(),
    }


def add_message(p: dict, text: str, kind: str = "message", **meta) -> dict:
    clean = (text or "").strip()
    if not clean:
        raise ValueError("Write a message first.")
    src = {"id": uid(), "kind": kind, "text": clean[:20000], "at": now(), **meta}
    p["sources"].append(src)
    if not src.get("reply") and kind not in ("suggestion", "approval", "editor decision", "interpretation"):
        p["dirty"] = True
        refresh(p)
    p["updated"] = now()
    return src


def extract_uploaded_file(name: str, data: bytes, reply: bool = False) -> dict:
    if not data:
        raise ValueError("The uploaded file is empty.")
    ext = Path(name).suffix.lower().lstrip(".")
    pages: list[str] | None = None
    if ext == "txt":
        text = data.decode("utf-8-sig", errors="replace")
    elif ext == "pdf":
        from pypdf import PdfReader

        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted or not 1 <= len(reader.pages) <= 40:
            raise ValueError("Use an unlocked PDF of up to 40 pages.")
        pages = [(pg.extract_text() or "")[:50000] for pg in reader.pages]
        text = "\n".join(pages)
    elif ext == "docx":
        from docx import Document

        with zipfile.ZipFile(BytesIO(data)) as zf:
            if len(zf.infolist()) > 500 or "word/document.xml" not in zf.namelist():
                raise ValueError("Invalid DOCX file.")
        doc = Document(BytesIO(data))
        lines = [par.text for par in doc.paragraphs]
        for tbl in doc.tables:
            for row in tbl.rows:
                lines.append(" | ".join(cell.text for cell in row.cells))
        text = "\n".join(lines)
    else:
        raise ValueError("Supported upload formats: .txt, .pdf, and .docx.")
    if not text.strip():
        raise ValueError("No readable text found in that file.")
    return {
        "id": uid(),
        "filename": name,
        "original_name": name,
        "kind": "document",
        "reply": reply,
        "text": text[:50000],
        "pages": pages,
        "at": now(),
    }


def _clauses(sources: list[dict]):
    split_re = r"(?:[.!?।](?:\s+|$)|[\r\n]+|;\s*|,\s*(?=but |however |no |without |(?:customers|users|staff) (?:should|need|must|can) |(?:we |i )?need it )|\bbut\b|(?:,\s*|\s+and\s+)(?=(?:(?:our|my|the)\s+)?(?:budget|timeline|deadline)\b))"
    for s in sources:
        for raw in re.split(split_re, s.get("text", ""), flags=re.I):
            if raw.strip():
                for start in range(0, len(raw), 1500):
                    line = raw[start : start + 1500].strip()
                    if line:
                        yield s, line, raw.rstrip().endswith("?") or (line + "?") in s.get("text", "")


def offline_analyse(sources: list[dict], with_gaps: bool = True) -> dict:
    full_text = "\n".join(s.get("text", "") for s in sources)
    roles = guides(full_text)
    domain = next(iter(roles))
    reqs: list[dict] = []
    edges: list[dict] = []
    outputs: list[dict] = []
    seen: set[str] = set()

    def add(title, area, status, refs, desc, reason="", question="", impact="", slug=None):
        rid = slug or _ids(title, area, *(r["source"] + r["quote"] for r in refs))
        if rid in seen or len(reqs) >= 80:
            return None
        seen.add(rid)
        if status == "unclear" and not question:
            question = f"What exactly does “{title}” mean here?"
        if status == "inferred" and not question:
            question = f"Should we include {title}?"
        priority = (
            "high"
            if area in ("objectives", "scope", "timeline", "budget", "constraints", "acceptance")
            or status == "conflicting"
            else "medium"
        )
        reqs.append(
            {
                "id": rid,
                "title": title[:170],
                "area": area,
                "status": status,
                "evidence": refs,
                "description": desc,
                "reason": reason,
                "question": question,
                "impact": impact or reason,
                "priority": priority,
            }
        )
        return rid

    def link(a, b, kind, reason):
        if a and b and a != b:
            edges.append({"source": a, "target": b, "type": kind, "reason": reason, "status": "inferred", "evidence": []})

    objective = None
    for s, line, is_q in _clauses(sources):
        ref = lambda q, s=s: [{"source": s["id"], "quote": q}]
        uncertain = is_q or _match(
            r"\b(?:maybe|could|might|perhaps|possibly|optional|considering|what if|would you|should we|can we|tbd|not sure|undecided|shayad)\b|शायद",
            line,
        )
        status = "inferred" if uncertain else "confirmed"
        if s.get("hint") in GAPS:
            key = s["hint"]
            area = {
                "data": "technical",
                "format": "deliverables",
                "access": "functional",
                "evaluation": "acceptance",
                "channel": "acceptance",
            }.get(key, key)
            add(GAPS[key][0], area, status, ref(line), line)
            continue
        neg = _match(NEG, line)
        found = False
        for area, pattern in PATTERNS.items():
            if not _match(pattern, line):
                continue
            if area == "audience" and _match(r"^(?:target (?:audience|market)|audience)\s*[:?]?\s*$", line):
                continue
            found = True
            add(GAPS.get(area, (area.title(),))[0], area, status, ref(line), line)
        local = []
        for title, pat in FEATURES:
            m = _match(pat, line)
            if not m:
                continue
            if title == "Delivery" and _match(
                r"\b(?:project delivery|delivery (?:date|deadline|timeline|timeframe|within|in|by|before|is due))\b",
                line,
            ):
                continue
            excluded = _match(NEG, line[max(0, m.start() - 32) : m.start()]) or _match(
                r"^\s*(?:is |are )?(?:not needed|not required|nahi|नहीं|excluded)", line[m.end() :]
            )
            st = "excluded" if excluded and title != "Guest access" and status == "confirmed" else status
            rid = add(title, "features", st, ref(line), line)
            if rid:
                local.append(rid)
            found = True
        for m in re.finditer(VAGUE, line, re.I):
            term = m.group()
            is_time = bool(_match(r"asap|soon|quickly|jaldi|जल्दी", term))
            add(
                term,
                "timeline" if is_time else "quality",
                "unclear",
                ref(term),
                line,
                "The wording leaves the target open.",
                GAPS["timeline"][1] if is_time else f"What example or measurable standard would define “{term}”?",
                "An undefined target can change effort and acceptance.",
            )
            found = True
        scope = _match(
            r"\b(?:website|site|web app|app|portal|online store|platform|logo|campaign|tool|dashboard|poster|course|survey|report|chatbot)\b|वेबसाइट|ऐप",
            line,
        )
        if (
            not objective
            and with_gaps
            and (scope or not found or local or _match(r"^(?:we|i) (?:want|need|would like) to\b", line))
            and not (neg and neg.start() < 8)
        ):
            title = f"{domain} project" if domain != "Other" else "Project request"
            objective = add(title, "objectives", status, ref(line), line)
            if objective and scope:
                did = "d" + objective
                outputs.append(
                    {
                        "id": did,
                        "title": scope.group(),
                        "description": line,
                        "related": objective,
                        "status": "confirmed" if status == "confirmed" else "proposed",
                    }
                )
                link(objective, did, "delivery", "This output is named in the project objective. Changes to scope may affect delivery.")
            found = True
        if not found:
            add(line[:78], "scope", "excluded" if neg and status == "confirmed" else status, ref(line), line)

    if not reqs:
        raise ValueError("Add a request or readable file before analysing.")

    def select(title):
        return next((r for r in reqs if r["title"] == title and r["status"] == "confirmed"), None)

    def conflict(a, b, title):
        if not a or not b or a["evidence"] == b["evidence"]:
            return
        add(
            title,
            a["area"],
            "conflicting",
            a["evidence"] + b["evidence"],
            f"{a['description']} / {b['description']}",
            "These instructions may require different approaches.",
            f"Which should apply for {title.lower()}, and when?",
            "The choice changes scope and implementation.",
        )
        link(a["id"], b["id"], "conflict", "Confirm how the two instructions can coexist before deciding scope.")

    conflict(select("User login"), select("Guest access"), "Login versus guest access")
    for r in list(reqs):
        if r["status"] == "excluded":
            conflict(select(r["title"]), r, r["title"])
    for area in ("timeline", "budget"):
        vals = [r for r in reqs if r["area"] == area and r["status"] == "confirmed"]
        if len(vals) > 1:
            tokens = {
                ((_match(PATTERNS[area], v["description"]) or re.search(".+", v["description"])).group().lower())
                for v in vals
            }
            if len(tokens) > 1:
                conflict(vals[0], vals[-1], f"Different {area} targets")

    for a_t, b_t, kind, why in [
        ("Online payment", "Online ordering", "impact", "Payment choices may change the order flow and error handling."),
        ("Product catalogue", "Online ordering", "dependency", "Ordering may need product availability and pricing from the catalogue."),
        ("User login", "Account registration", "shared", "Both may share account data and validation rules."),
        ("Language support", "Feedback analysis", "impact", "Language coverage changes the feedback evaluation set."),
        ("Instagram campaign", "Lead generation", "impact", "Channel changes can affect lead capture and attribution."),
    ]:
        if select(a_t) and select(b_t):
            link(select(a_t)["id"], select(b_t)["id"], kind, why)

    if any(r["area"] == "timeline" and r["status"] == "confirmed" for r in reqs):
        reqs = [r for r in reqs if not (r["area"] == "timeline" and r["status"] == "unclear")]

    if outputs and objective:
        obj_ev = next(v for v in reqs if v["id"] == objective)["evidence"]
        for r in reqs:
            if r["status"] == "confirmed" and r["area"] == "features" and r["evidence"] == obj_ev:
                link(r["id"], outputs[0]["id"], "delivery", "The client described this feature with the output.")
            if r["area"] == "timeline" and r["status"] in ("unclear", "confirmed"):
                link(r["id"], outputs[0]["id"], "impact", "A change to the launch date may affect handover scheduling.")

    if with_gaps:
        areas = {r["area"] for r in reqs if r["status"] in ("confirmed", "unclear")}
        gaps = ["objectives", "audience", "budget", "timeline", "acceptance", "constraints"]
        if not areas.intersection(("features", "scope", "functional")):
            gaps.append("scope")
        if not outputs:
            gaps.append("deliverables")
        if "Website" in roles or "Mobile app" in roles:
            gaps.append("technical")
            if not any(r["title"] in ("User login", "Guest access", "Account registration") for r in reqs):
                gaps.append("access")
        if "AI & machine learning" in roles:
            gaps += ["data", "format"]
            if "acceptance" not in areas:
                gaps = [g for g in gaps if g != "acceptance"] + ["evaluation"]
        if "Marketing" in roles and "acceptance" not in areas:
            gaps.append("channel")
        for key in gaps:
            title, question, reason = GAPS[key]
            if key in areas or select(title):
                continue
            area = {"data": "technical", "format": "deliverables", "access": "functional", "evaluation": "acceptance", "channel": "acceptance"}.get(key, key)
            gap = add(title, area, "missing", [], reason, reason, question, slug="gap_" + key)
            if key in ("budget", "timeline") and outputs and gap:
                link(gap, outputs[0]["id"], "impact", f"A change in {key} may affect what can be delivered.")
        if not outputs and objective:
            outputs.append({"id": "d" + objective, "title": "Project handover", "related": objective, "description": reqs[0]["description"], "status": "proposed"})

    specialties = {
        "Frontend Developer": ["functional", "features", "technical"],
        "Backend Developer": ["technical", "features"],
        "UI/UX Designer": ["quality", "audience"],
        "QA Engineer": ["acceptance", "quality"],
        "Security Specialist": ["functional", "constraints"],
        "Data Scientist": ["technical", "acceptance"],
        "AI Engineer": ["technical", "deliverables"],
        "Market Researcher": ["audience"],
        "Content Strategist": ["features", "deliverables"],
    }
    perspectives = []
    open_items = [r for r in reqs if r["question"]]
    pool = open_items or reqs
    for specialty, group in roles.items():
        for role, why in group.items():
            topics = specialties.get(role, [])
            focus = next((r for r in open_items + reqs if r["area"] in topics), pool[len(perspectives) % len(pool)])
            perspectives.append({"name": role, "why": f"{why} for {specialty.lower()}.", "finding": focus["question"] or focus["description"], "related": [focus["id"]]})

    title = f"{domain} project" if domain != "Other" else reqs[0]["description"][:54]
    if domain != "Other" and _match("bakery", full_text):
        title = f"Bakery {domain.lower()}"
    return {
        "title": title,
        "domain": ", ".join(roles)[:180],
        "requirements": reqs,
        "relationships": edges,
        "perspectives": perspectives[:8],
        "deliverables": outputs,
        "engine": "Local rules",
    }


def _client_voice(text: str) -> str:
    t = re.sub(r"^(?:(?:hey|hi|hello|please|pls|plz|basically|so)\b[ ,!]+)+", "", text.strip(), flags=re.I)
    t = re.sub(r"\b(?:my|mine)\b", "our", t, flags=re.I)
    t = re.sub(r"^i['’]?m\b", "we are", t, flags=re.I)
    t = re.sub(r"^i (?:have|run|own)\b", lambda m: "we " + m[0][2:].lower(), t, flags=re.I)
    t = re.sub(r"\b(?:asap|as soon as possible|quickly|jaldi)\b", "", t, flags=re.I)
    t = re.sub(r"^(?:(?:i|we)\s+)?(?:wanna|want|need|would like|require|looking for)\s+(?:to\s+)?", "", t, flags=re.I)
    t = re.sub(r"^(?:pls |please )?(?:build|create|make|develop|design) (?:us |me )?", "", t, flags=re.I)
    return re.sub(r"\s+", " ", t).strip(" ,.!")


def _objective_text(text: str) -> str:
    clean = _client_voice(text)
    if not clean:
        return GENERIC["overview"]
    if re.match(r"^(?:(?:simple|modern|new|responsive) )?(?:website|mobile app|app|online store|portal|dashboard|logo|brochure|campaign)\b", clean, re.I):
        art = "an " if clean[0].lower() in "aeiou" else "a "
        return _sentence("We need " + art + clean[0].lower() + clean[1:])
    if re.match(r"^(a |an |the |our )", clean, re.I):
        return _sentence("We need " + clean)
    return _sentence("Our project will focus on " + clean)


def _compose_instruction(lines: dict, reqs: list[dict], facts: dict, deliverables: list[dict]) -> str:
    confirmed = {r["area"] for r in facts.values() if r["status"] == "confirmed"}
    sentences: list[str] = []
    seen: set[str] = set()

    def add(raw: str):
        s = raw.strip(" .")
        if not s or s.casefold() in seen:
            return
        seen.add(s.casefold())
        sentences.append(s[0].upper() + s[1:] + ("" if s[-1] in "!?।" else "."))

    for area in ("overview", "objectives", "background", "audience", "scope", "functional", "features", "quality", "technical", "dependencies", "constraints", "deliverables", "acceptance", "excluded", "budget", "timeline"):
        if area in ("budget", "timeline") and area not in confirmed:
            continue
        for line in lines[area]:
            if area == "overview" and line.startswith("We are defining the scope"):
                continue
            add(line)
    for d in deliverables:
        if d["title"].casefold() not in " ".join(sentences).casefold():
            add(f"Include {d['title']} in the handover")
    pending = {r["area"] for r in reqs if r["status"] in ("unclear", "missing", "inferred", "conflicting")}
    if pending:
        topics = [label for area, label in DECISIONS.items() if area in pending]
        if topics:
            add("Before implementation, confirm " + _series(topics) + " with the client")
    return " ".join(sentences)


def build_brief(p: dict) -> None:
    a = p["analysis"]
    lines: dict[str, list[str]] = defaultdict(list)
    lines["title"] = [p["title"]]
    active = context(p)
    original = [s for s in active if s["kind"] == "message"]
    lines["request"] = [s["text"] for s in original] or [s["text"] for s in active if s.get("filename")]
    labels = {s["id"]: s.get("original_name") or s.get("filename") or f"{s['kind'].title()} {i + 1}" for i, s in enumerate(p["sources"])}
    facts = {}
    blocked = {v for e in a["relationships"] if e["type"] == "conflict" for v in (e["source"], e["target"])}
    for r in a["requirements"]:
        if r["status"] == "rejected":
            continue
        if r["status"] in ("confirmed", "excluded") and r["id"] not in blocked:
            facts[r["id"]] = r
        elif r["status"] in ("unclear", "missing", "inferred"):
            lines[r["status"]].append(f"{r['title']} — {r['description']}")
            lines["pending"].append(r["title"])
        elif r["status"] == "conflicting":
            lines["pending"].append(f"Conflict · {r['description']}")
        for e in r.get("evidence", []):
            lbl = labels.get(e["source"], "Source") + (f" p. {e['page']}" if e.get("page") else "")
            lines["references"].append(f"{r['title']} · {lbl} · “{e['quote']}”")
    lines["questions"] = [q["text"] for q in p["questions"] if q["status"] == "open"]

    features = []
    excluded = []
    for r in facts.values():
        if r["status"] == "excluded":
            if r["area"] == "features":
                excluded.append(r["title"].lower())
            else:
                lines["excluded"].append(_sentence(r["description"]))
        elif r["area"] == "objectives":
            lines["overview"].append(_objective_text(r["description"]))
        elif r["area"] == "features":
            features.append(r["title"].lower())
        else:
            lines[r["area"]].append(_sentence(r["description"]))

    if features:
        lines["features"].append(_sentence("The scope includes " + _series(features)))
    if excluded:
        lines["excluded"].append(_sentence("We have excluded " + _series(excluded) + " from the scope"))
    if not lines["overview"]:
        lines["overview"].append(GENERIC["overview"])
    deliverables = [d for d in p["deliverables"] if d["status"] == "confirmed" and d["related"] not in blocked]
    for d in deliverables:
        if not any(d["title"].casefold() in ln.casefold() for ln in lines["deliverables"]):
            lines["deliverables"].append(_sentence(f"We expect {d['title']} at handover"))
    lines["instruction"] = [_compose_instruction(lines, a["requirements"], facts, deliverables)]

    old = {s["id"]: s for s in p.get("brief", [])}
    p["brief"] = []
    for key, title in TITLES.items():
        supporting = key in SUPPORT
        generated = ("\n" if supporting else "\n\n").join(dict.fromkeys(filter(None, lines[key])))
        item = dict(old.get(key, {}))
        if item.get("manual"):
            if item.get("generated") != generated:
                item["changed"] = True
            item.update(generated=generated, supporting=supporting)
        elif generated:
            item.update(id=key, title=title, text=generated, generated=generated, manual=False, supporting=supporting)
        else:
            continue
        p["brief"].append(item)


def refresh(p: dict) -> None:
    sources = context(p)
    if not sources or not any(s.get("text", "").strip() for s in sources):
        p["memory"], p["hints"] = {}, []
        return
    a = ground(offline_analyse(sources), sources) if p.get("dirty") or not p.get("analysis") else p["analysis"]
    items = {"Project name": [{"text": p["title"]}], "Project type": [{"text": f"{a['domain']} · estimated"}]}
    hints = []
    for r in a["requirements"]:
        if r["status"] == "missing" and r["id"] not in p.get("dismissed", []):
            hints.append({"id": r["id"], "text": r["question"] or r["title"]})
        if r["status"] not in ("confirmed", "excluded", "unclear"):
            continue
        label = {"objectives": "Objective", "features": "Features", "technical": "Technical requirements", "audience": "Target audience"}.get(r["area"], r["area"].capitalize())
        if r["status"] == "excluded":
            label = "Exclusions"
        text = r["title"] if r["area"] == "features" else r["description"][:240]
        if r["status"] == "unclear":
            text += " · unclear"
        group = items.setdefault(label, [])
        if not any(x["text"] == text for x in group):
            group.append({"text": text})
    p["memory"], p["hints"] = items, hints[:4]


def recompute(p: dict) -> None:
    a = p["analysis"]
    reqs = a["requirements"]
    nodes = {r["id"]: r for r in reqs + p["deliverables"] if r["status"] != "rejected"}
    a["relationships"] = [e for e in a["relationships"] if e["source"] in nodes and e["target"] in nodes]
    for d in p["deliverables"]:
        if d["related"] in nodes and not any(e["target"] == d["id"] and e["source"] == d["related"] for e in a["relationships"]):
            a["relationships"].append(
                {"source": d["related"], "target": d["id"], "type": "delivery", "reason": "Checklist item linked to requirement.", "status": "inferred", "evidence": []}
            )
    asked = {q["related"]: q for q in p["questions"]}
    questions = []
    for r in reqs:
        if r["status"] in ("missing", "unclear", "conflicting", "inferred"):
            base = r["question"] or f"Could you clarify {r['title']}?"
            q = dict(asked.get(r["id"]) or {"id": uid(), "related": r["id"], "text": base, "status": "open"})
            q.update(priority=r["priority"], reason=r["reason"] or r["impact"] or r["description"], original=base)
            if q.get("resolved"):
                q.update(status="open", resolved=False)
            questions.append(q)
        elif r["id"] in asked and r["status"] in ("confirmed", "excluded"):
            questions.append(dict(asked[r["id"]], status="answered", resolved=True))
    p["questions"] = sorted(questions, key=lambda q: PRIORITIES.get(q["priority"], 2))
    areas: dict[str, str] = {}
    for r in reqs:
        if r["status"] == "rejected":
            continue
        val = {"missing": "missing", "confirmed": "defined", "excluded": "defined"}.get(r["status"], "unclear")
        k = r["area"]
        if k not in areas or val == "missing" or (val == "unclear" and areas[k] == "defined"):
            areas[k] = val
    if p["deliverables"] and "deliverables" not in areas:
        areas["deliverables"] = "defined" if all(d["status"] == "confirmed" for d in p["deliverables"]) else "unclear"
    a["areas"] = areas
    a["score"] = round(100 * list(areas.values()).count("defined") / max(len(areas), 1))
    refresh(p)
    build_brief(p)
    p["updated"] = now()


def run_analysis(p: dict) -> None:
    sources = context(p)
    if not sources:
        raise ValueError("Add a project request or upload a file first.")
    a = ground(offline_analyse(sources), sources)
    if p["title"] == "Untitled project":
        p["title"] = a["title"][:100]
    prev_reqs = {r["id"]: r for r in (p.get("analysis") or {}).get("requirements", [])}
    for r in a["requirements"]:
        old = prev_reqs.get(r["id"])
        if old and old != r:
            p["history"].insert(0, {"id": uid(), "requirement": r["id"], "before": deepcopy(old), "after": deepcopy(r), "at": now(), "reason": "New analysis", "type": "analysis"})
    outputs = a.pop("deliverables")
    p["analysis"] = a
    p["dirty"] = False
    prev_del = {d["id"]: d for d in p["deliverables"]}
    p["deliverables"] = [prev_del.get(d["id"], dict(d, done=False)) for d in outputs]
    for d in prev_del.values():
        if d.get("manual") and all(x["id"] != d["id"] for x in p["deliverables"]):
            p["deliverables"].append(d)
    recompute(p)


def propose_changes(p: dict, reply_text: str) -> list[dict]:
    src = add_message(p, reply_text, "client reply", reply=True)
    reqs = p["analysis"]["requirements"]
    open_req = [r for r in reqs if r["status"] in ("missing", "unclear", "conflicting", "inferred")]
    extracted = offline_analyse([src], with_gaps=False)["requirements"]
    created = []
    for r in extracted:
        if r["status"] == "conflicting":
            continue
        matches = [x for x in open_req + reqs if x["area"] == r["area"]]
        related = next((x for x in matches if x["title"] == r["title"]), None)
        if not related and matches and r["area"] not in ("features", "scope", "quality"):
            related = matches[0]
        ev = verify(r["evidence"][0], [src])
        if not ev:
            continue
        old = related
        change = {
            "id": uid(),
            "related": old["id"] if old else "",
            "title": r["title"],
            "area": r["area"],
            "description": r["description"],
            "status": r["status"],
            "reason": f"The client supplied a new detail about {r['area']}.",
            "impact": GAPS.get(r["area"], ("", "", "Review scope, dependencies and delivery effort."))[2],
            "evidence": ev,
            "before": deepcopy(old),
            "decision": "pending",
        }
        p["changes"].append(change)
        created.append(change)
    src["submitted"] = True
    if not created:
        raise ValueError("No supported changes found. Add more detail in the reply.")
    return created


def decide_change(p: dict, cid: str, approve: bool, edited_desc: str | None = None) -> None:
    c = next((x for x in p["changes"] if x["id"] == cid), None)
    if not c or c["decision"] != "pending":
        return
    if not approve:
        c["decision"] = "rejected"
        return
    reqs = p["analysis"]["requirements"]
    old = next((r for r in reqs if r["id"] == c["related"]), None) if c["related"] else None
    text = (edited_desc if edited_desc is not None else c["description"]).strip()
    new_req = {
        "id": old["id"] if old else "r" + uid(),
        "area": c["area"],
        "title": c["title"],
        "description": text,
        "evidence": [c["evidence"]],
        "status": c["status"],
        "reason": c["reason"],
        "impact": c["impact"],
        "priority": "high",
        "question": "",
        "manual": True,
    }
    p["history"].insert(0, {"id": uid(), "requirement": new_req["id"], "before": deepcopy(old), "after": deepcopy(new_req), "at": now(), "reason": c["reason"], "type": "approval"})
    if old:
        old.update(new_req)
    else:
        reqs.append(new_req)
    c.update(decision="approved", applied=text)
    recompute(p)


def assistant_reply(p: dict, question: str) -> str:
    if not p.get("analysis"):
        hint_text = " ".join(x["text"] for x in p.get("hints", []))
        return f"Add your request and run Analyse Project to see open decisions. {hint_text}".strip()
    a = p["analysis"]
    if re.search(r"depend|impact|change|deadline|deliver", question, re.I):
        names = {x["id"]: x["title"] for x in a["requirements"] + p["deliverables"]}
        return "\n".join(f"{names.get(e['source'], e['source'])} → {names.get(e['target'], e['target'])} · {e['reason']}" for e in a["relationships"][:12]) or "No dependencies have been identified yet."
    if "overview" in question.lower():
        return f"Start with the intended outcome for {p['title']}. Add who benefits and how success will be measured."
    open_lines = [f"{r['title']} — {r['question'] or r['reason'] or r['description']}" for r in a["requirements"] if r["status"] in ("unclear", "missing", "conflicting", "inferred")]
    return "\n".join(open_lines) or "No open decisions are recorded. Review the brief with the client."


def create_demo_project() -> dict:
    p = new_project("Luna Studio website", demo=True)
    add_message(p, "We need a modern website for our design studio with a product catalogue, online ordering and online payments. Launch ASAP.")
    add_message(p, "Our audience is local shoppers. No user login. Our budget is ₹90,000.")
    run_analysis(p)
    return p


def _export_parts(p: dict, include_notes: bool = False):
    for section in p.get("brief", []):
        if include_notes or not section.get("supporting"):
            yield section["title"], section["text"]
    if include_notes and p.get("deliverables"):
        yield (
            "Deliverables checklist",
            "\n".join(
                f"{'[x]' if d['done'] else '[ ]'} {d['title']} · {d['status'].title()} — {d['description']}"
                for d in p["deliverables"]
            ),
        )


def export_docx_bytes(p: dict, include_notes: bool = False) -> bytes:
    from docx import Document
    from docx.shared import Pt, RGBColor

    doc = Document()
    doc.styles["Normal"].font.name = "Calibri"
    doc.styles["Normal"].font.size = Pt(11)
    p0 = doc.add_paragraph("BRIEFREADY     /     PROJECT BRIEF")
    p0.runs[0].font.color.rgb = RGBColor.from_string("315FE4")
    for idx, (heading, body) in enumerate(_export_parts(p, include_notes)):
        if idx == 0:
            doc.add_heading(body, 0)
        else:
            doc.add_heading(heading, 1)
            for line in body.splitlines():
                doc.add_paragraph(line)
    out = BytesIO()
    doc.save(out)
    return out.getvalue()


def export_pdf_bytes(p: dict, include_notes: bool = False) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate

    font_name = "Helvetica"
    if FONT_PATH.is_file():
        try:
            pdfmetrics.registerFont(TTFont("NotoDeva", str(FONT_PATH)))
            font_name = "NotoDeva"
        except Exception:
            font_name = "Helvetica"

    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=52, rightMargin=52, topMargin=74, bottomMargin=52, title="Project brief")
    title_style = ParagraphStyle("title", fontName=font_name, fontSize=22, leading=28, textColor="#142449", spaceAfter=10)
    h_style = ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=13, leading=18, textColor="#2353bf", spaceBefore=14, spaceAfter=5, keepWithNext=True)
    body_style = ParagraphStyle("body", fontName=font_name, fontSize=10, leading=15, textColor="#233455", spaceAfter=4)

    def frame(c, d):
        c.setFont("Helvetica-Bold", 10)
        c.setFillColorRGB(0.16, 0.35, 0.9)
        c.drawString(52, 798, "BriefReady    /    PROJECT BRIEF")
        c.drawRightString(A4[0] - 52, 30, str(d.page))
        c.setStrokeColorRGB(0.84, 0.88, 0.94)
        c.line(52, 785, A4[0] - 52, 785)

    story = []
    for idx, (heading, text) in enumerate(_export_parts(p, include_notes)):
        if idx:
            story.append(Paragraph(escape(heading), h_style))
        for line in text.splitlines():
            story.append(Paragraph(escape(line), body_style if idx else title_style))
    doc.build(story, onFirstPage=frame, onLaterPages=frame)
    return out.getvalue()

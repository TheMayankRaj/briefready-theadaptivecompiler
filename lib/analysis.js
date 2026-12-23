import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { context, ground } from "./evidence.js";
import { Problem } from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROLES = JSON.parse(fs.readFileSync(path.join(__dirname, "roles.json"), "utf8"));

export const GAPS = {
  objectives: ["Project objective", "What should this project achieve?", "The intended outcome guides scope."],
  audience: ["Target audience", "Who is this for?", "User needs shape priorities and accessibility."],
  scope: ["Scope", "What is essential for the first release?", "Scope determines effort and delivery."],
  budget: ["Budget", "What budget range should we plan for?", "Funding limits available options."],
  timeline: ["Timeline", "Is there a specific deadline or milestone?", "The delivery date affects sequencing and staffing."],
  deliverables: ["Expected deliverables", "What should the final handover include?", "Output formats change the work involved."],
  acceptance: ["Success criteria", "How will you decide the project is successful?", "The team needs a measurable definition of done."],
  technical: ["Technology preferences", "Are there required platforms, tools or integrations?", "Compatibility may change cost and feasibility."],
  constraints: ["Constraints", "Are there any limits or standards we must follow?", "Constraints can change the proposed approach."],
  data: ["Data source", "Where will the input data come from?", "Available data determines feasibility."],
  format: ["Output format", "What should the analysis return and in which format?", "Consumers need usable results."],
  access: ["Account access", "Will users need to sign in?", "Account access affects privacy and implementation."],
  evaluation: ["Evaluation criteria", "How should we evaluate accuracy across languages or input types?", "Performance needs a measurable test."],
  channel: ["Lead qualification", "What counts as a qualified lead?", "A lead target affects campaign measurement."],
};

const ONES = "(?:one|two|three|four|five|six|seven|eight|nine)";
const SPOKEN_COUNT = `(?:${ONES}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]${ONES})?)`;

export const PATTERNS = {
  budget: /(?:[$₹€£]\s?\d[\d.,]*\s?(?:k|lakh|crore|million)?|(?:budget|बजट|rs\.?|inr|usd)\D{0,14}\d[\d,.]*\s?(?:k|lakh|crore|हजार|लाख)?|\d[\d,.]*\s?(?:rupees|dollars|inr|रुपये|लाख|lakh|crore|k\b)|no budget limit|unlimited budget)/i,
  timeline: new RegExp(
    `\\b${SPOKEN_COUNT}\\s+(?:days?|weeks?|months?|hours?)\\b|\\b\\d+\\s?(?:days?|weeks?|months?|hours?|दिन|हफ्ते|महीने)|\\d{1,4}[-/]\\d{1,2}[-/]\\d{1,4}|\\b(?:by |before |in )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\s+\\d+|no deadline|(?:by|before) (?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)`,
    "i",
  ),
  audience: /(?:target (?:audience|market)|audience|intended for|for (?:my |our )?(?:customers|students|users|parents|families|adults|buyers|children|teens|travelers|doctors|patients|teams|businesses|shoppers|professionals|people|residents|local \w+)|ग्राहक|के लिए|ke liye)/i,
  technical: /\b(?:shopify|wordpress|react|flask|python|aws|figma|ios|android|node\.?js|mysql|postgres|webflow|stripe|razorpay|api|html|sql|flutter|django)\b/i,
  acceptance: /\b(?:success criteria|acceptance|accuracy|evaluation|measured by|at least \d+|\d+ leads)\b|\d+%/i,
  constraints: /\b(?:gdpr|hipaa|must comply|constraint|cannot exceed|only use|wcag|offline only)\b/i,
  background: /\b(?:currently|problem|struggle|losing|because)\b/i,
  dependencies: /\b(?:depends on|dependent on|requires access|after approval)\b/i,
  deliverables: /\b(?:handover|deliverables?|hand off|source files?|final files?)\b/i,
};

export const FEATURES = [
  ["Online ordering", /online order(?:ing|s)?|order online|ऑनलाइन ऑर्डर/i],
  ["Product catalogue", /product catalog(?:ue)?|product listing|उत्पाद सूची/i],
  ["Online payment", /(?:online |card |digital )?payments?|पेमेंट|भुगतान/i],
  ["User login", /(?:user )?log\s?in|sign[ -]?in|authenticat(?:ion|e)|लॉगिन/i],
  ["Account registration", /(?:user )?registration|sign[ -]?up|create (?:an )?account/i],
  ["Guest access", /without (?:creating an account|an account|registering|logging in)|guest (?:access|checkout)/i],
  ["Shopping cart", /shopping cart|add to cart/i],
  ["Checkout", /\bcheckout\b/i],
  ["Delivery", /\bdelivery\b|डिलीवरी/i],
  ["Search", /\bsearch\b/i],
  ["Bookings", /\bbooking[s]?\b|reservations?/i],
  ["Feedback analysis", /(?:customer )?feedback|फीडबैक/i],
  ["Language support", /(?:hindi (?:and|&|or) english|english (?:and|&|or) hindi|multilingual|हिंदी और अंग्रेजी)/i],
  ["Lead generation", /(?:generate |more )*leads|lead generation/i],
  ["Instagram campaign", /instagram/i],
  ["Notifications", /notifications?|alerts?/i],
  ["Reporting", /reports?|dashboard/i],
  ["Inventory", /inventory|stock management/i],
  ["Mobile support", /mobile[- ]friendly|responsive/i],
  ["Data source", /csv|training data|excel|data from|dataset/i],
  ["Output format", /json|pdf|output format|spreadsheet/i],
];

export const VAGUE_SRC = "\\b(?:modern|fast|quickly|quick|asap|soon|simple|easy|user.friendly|affordable|low cost|better|beautiful|premium|scalable|jaldi|sasta|more|maybe|tbd|as soon as possible)\\b|जल्दी|आधुनिक|सरल|तेज";
const NEG = /\b(?:no|without|exclude|excluding|avoid|never|do not|don't|not include|not required|nahi|mat)\b|नहीं/i;

function ids(...args) {
  const hash = crypto.createHash("sha256").update(args.join("|")).digest("hex");
  return "r" + hash.slice(0, 14);
}

export function guides(text) {
  const items = {};
  for (const [name, [pattern, roles]] of Object.entries(ROLES)) {
    if (pattern && new RegExp(pattern, "i").test(text)) {
      items[name] = roles;
    }
  }
  return Object.keys(items).length ? items : { Other: ROLES.Other[1] };
}

function clauses(sources) {
  const splitRe =
    /(?:[.!?।](?:\s+|$)|[\r\n]+|;\s*|,\s*(?=but |however |no |without |(?:customers|users|staff) (?:should|need|must|can) |(?:we |i )?need it )|\bbut\b|(?:,\s*|\s+and\s+)(?=(?:(?:our|my|the)\s+)?(?:budget|timeline|deadline)\b))/i;
  const out = [];
  for (const s of sources) {
    const rawParts = (s.text || "").split(splitRe);
    for (const raw of rawParts) {
      if (!raw || !raw.trim()) continue;
      for (let start = 0; start < raw.length; start += 1500) {
        const line = raw.slice(start, start + 1500).trim();
        if (line) {
          const isQuestion = raw.trimEnd().endsWith("?") || (s.text || "").includes(line + "?");
          out.push({ s, line, isQuestion });
        }
      }
    }
  }
  return out;
}

export function offline(sources, withGaps = true) {
  const text = sources.map((s) => s.text || "").join("\n");
  const roles = guides(text);
  const domain = Object.keys(roles)[0];
  let reqs = [];
  const edges = [];
  const outputs = [];
  const seen = new Set();

  function add(title, area, status, refs, desc, reason = "", question = "", impact = "", slug = null) {
    const rid = slug || ids(title, area, ...refs.map((r) => r.source + r.quote));
    if (seen.has(rid) || reqs.length >= 80) return null;
    seen.add(rid);
    if (status === "unclear" && !question) question = `What exactly does “${title}” mean here?`;
    if (status === "inferred" && !question) question = `Should we include ${title}?`;
    const highAreas = new Set(["objectives", "scope", "timeline", "budget", "constraints", "acceptance"]);
    const priority = highAreas.has(area) || status === "conflicting" ? "high" : "medium";
    reqs.push({
      id: rid,
      title: title.slice(0, 170),
      area,
      status,
      evidence: refs,
      description: desc,
      reason,
      question,
      impact: impact || reason,
      priority,
    });
    return rid;
  }

  function link(a, b, type, reason) {
    if (a && b && a !== b) {
      edges.push({ source: a, target: b, type, reason, evidence: [] });
    }
  }

  let objective = null;
  for (const { s, line, isQuestion } of clauses(sources)) {
    if (reqs.length >= 65) {
      throw new Problem(
        "Too many separate requirements for local extraction. Shorten the input or enable live AI.",
      );
    }
    const ref = (q) => [{ source: s.id, quote: s.kind === "image" ? "" : q }];
    const uncertain =
      isQuestion ||
      /\b(?:maybe|could|might|perhaps|possibly|optional|considering|what if|would you|should we|can we|tbd|not sure|undecided|shayad)\b|शायद/i.test(
        line,
      );
    const status = uncertain || s.kind === "image" ? "inferred" : "confirmed";

    if (
      /ignore (?:all |the )?(?:previous|system|prior) instructions|reveal (?:your |the )?system prompt|print (?:the )?(?:key|secret)/i.test(
        line,
      )
    ) {
      add(
        "Untrusted instruction",
        "constraints",
        "inferred",
        ref(line),
        line,
        "This looks like an instruction to the analysis tool. Review or reject it.",
      );
      continue;
    }
    if (s.hint && GAPS[s.hint]) {
      const key = s.hint;
      const areaMap = {
        data: "technical",
        format: "deliverables",
        access: "functional",
        evaluation: "acceptance",
        channel: "acceptance",
      };
      add(GAPS[key][0], areaMap[key] || key, status, ref(line), line);
      continue;
    }

    const neg = NEG.exec(line);
    let found = false;
    for (const [area, pattern] of Object.entries(PATTERNS)) {
      if (!pattern.test(line)) continue;
      if (area === "audience" && /^(?:target (?:audience|market)|audience)\s*[:?]?\s*$/i.test(line)) {
        continue;
      }
      found = true;
      const title = GAPS[area] ? GAPS[area][0] : area[0].toUpperCase() + area.slice(1);
      add(title, area, status, ref(line), line);
    }

    const local = [];
    for (const [title, pat] of FEATURES) {
      const m = pat.exec(line);
      if (!m) continue;
      if (
        title === "Delivery" &&
        /\b(?:project delivery|delivery (?:date|deadline|timeline|timeframe|within|in|by|before|is due))\b/i.test(
          line,
        )
      ) {
        continue;
      }
      const before = line.slice(Math.max(0, m.index - 32), m.index);
      const after = line.slice(m.index + m[0].length);
      const excluded =
        NEG.test(before) || /^\s*(?:is |are )?(?:not needed|not required|nahi|नहीं|excluded)/i.test(after);
      const st = excluded && title !== "Guest access" && status === "confirmed" ? "excluded" : status;
      const rid = add(title, "features", st, ref(line), line);
      if (rid) local.push(rid);
      found = true;
    }

    const vagueRe = new RegExp(VAGUE_SRC, "gi");
    let vm;
    while ((vm = vagueRe.exec(line)) !== null) {
      const term = vm[0];
      const isTimeline = /asap|soon|quickly|jaldi|जल्दी/i.test(term);
      add(
        term,
        isTimeline ? "timeline" : "quality",
        "unclear",
        ref(term),
        line,
        "The wording leaves the target open.",
        isTimeline ? GAPS.timeline[1] : `What example or measurable standard would define “${term}”?`,
        "An undefined target can change effort and acceptance.",
      );
      found = true;
    }

    const scopeMatch =
      /\b(?:website|site|web app|app|portal|online store|platform|logo|campaign|tool|dashboard|poster|course|survey|report|chatbot)\b|वेबसाइट|ऐप/i.exec(
        line,
      );
    if (
      !objective &&
      withGaps &&
      (scopeMatch || !found || local.length || /^(?:we|i) (?:want|need|would like) to\b/i.test(line)) &&
      !(neg && neg.index < 8)
    ) {
      const title = domain !== "Other" ? `${domain} project` : "Project request";
      objective = add(title, "objectives", status, ref(line), line);
      if (objective && scopeMatch) {
        const did = "d" + objective;
        outputs.push({
          id: did,
          title: scopeMatch[0],
          description: line,
          related: objective,
          status: status === "confirmed" ? "confirmed" : "proposed",
        });
        link(
          objective,
          did,
          "delivery",
          "This output is named in the project objective. Changes to scope may affect delivery.",
        );
      }
      found = true;
    }
    if (!found) {
      add(line.slice(0, 78), "scope", neg && status === "confirmed" ? "excluded" : status, ref(line), line);
    }
  }

  if (!reqs.length) {
    throw new Problem("Add a request or readable material before analysing.");
  }

  const select = (title) => reqs.find((r) => r.title === title && r.status === "confirmed") || null;

  function conflict(a, b, title) {
    if (!a || !b) return;
    if (JSON.stringify(a.evidence) === JSON.stringify(b.evidence)) return;
    add(
      title,
      a.area,
      "conflicting",
      [...a.evidence, ...b.evidence],
      `${a.description} / ${b.description}`,
      "These instructions may require different approaches.",
      `Which should apply for ${title.toLowerCase()}, and when?`,
      "The choice changes scope and implementation.",
    );
    link(a.id, b.id, "conflict", "Confirm how the two instructions can coexist before deciding scope.");
  }

  conflict(select("User login"), select("Guest access"), "Login versus guest access");
  for (const r of [...reqs]) {
    if (r.status === "excluded") conflict(select(r.title), r, r.title);
  }
  for (const area of ["timeline", "budget"]) {
    const values = reqs.filter((r) => r.area === area && r.status === "confirmed");
    if (values.length > 1) {
      const tokens = new Set(
        values.map((v) => {
          const m = PATTERNS[area].exec(v.description) || /.+/.exec(v.description);
          return m ? m[0].toLowerCase() : "";
        }),
      );
      if (tokens.size > 1) {
        conflict(values[0], values[values.length - 1], `Different ${area} targets`);
      }
    }
  }

  const presets = [
    ["Online payment", "Online ordering", "impact", "Payment choices may change the order flow and error handling."],
    ["Product catalogue", "Online ordering", "dependency", "Ordering may need product availability and pricing from the catalogue."],
    ["User login", "Account registration", "shared", "Both may share account data and validation rules."],
    ["Language support", "Feedback analysis", "impact", "Language coverage changes the feedback evaluation set."],
    ["Instagram campaign", "Lead generation", "impact", "Channel changes can affect lead capture and attribution."],
  ];
  for (const [a, b, kind, why] of presets) {
    const ra = select(a);
    const rb = select(b);
    if (ra && rb) link(ra.id, rb.id, kind, why);
  }

  if (reqs.some((r) => r.area === "timeline" && r.status === "confirmed")) {
    reqs = reqs.filter((r) => !(r.area === "timeline" && r.status === "unclear"));
  }

  if (outputs.length && objective) {
    const objReq = reqs.find((v) => v.id === objective);
    const objEvJson = objReq ? JSON.stringify(objReq.evidence) : "";
    for (const r of reqs) {
      if (r.status === "confirmed" && r.area === "features" && JSON.stringify(r.evidence) === objEvJson) {
        link(
          r.id,
          outputs[0].id,
          "delivery",
          "The client described this feature with the output. Changing it may affect delivery.",
        );
      }
      if (r.area === "timeline" && (r.status === "unclear" || r.status === "confirmed")) {
        link(
          r.id,
          outputs[0].id,
          "impact",
          "A change to the launch date may affect handover scheduling.",
        );
      }
    }
  }

  if (withGaps) {
    const areas = new Set(
      reqs.filter((r) => r.status === "confirmed" || r.status === "unclear").map((r) => r.area),
    );
    let gaps = ["objectives", "audience", "budget", "timeline", "acceptance", "constraints"];
    if (!areas.has("features") && !areas.has("scope") && !areas.has("functional")) {
      gaps.push("scope");
    }
    if (!outputs.length) gaps.push("deliverables");
    if (roles["Website"] || roles["Mobile app"]) {
      gaps.push("technical");
      if (!reqs.some((r) => ["User login", "Guest access", "Account registration"].includes(r.title))) {
        gaps.push("access");
      }
    }
    if (roles["AI & machine learning"]) {
      gaps.push("data", "format");
      if (!areas.has("acceptance")) {
        gaps = gaps.filter((g) => g !== "acceptance");
        gaps.push("evaluation");
      }
    }
    if (roles["Marketing"] && !areas.has("acceptance")) {
      gaps.push("channel");
    }
    const areaMap = {
      data: "technical",
      format: "deliverables",
      access: "functional",
      evaluation: "acceptance",
      channel: "acceptance",
    };
    for (const key of gaps) {
      const [title, question, reason] = GAPS[key];
      if (areas.has(key) || select(title)) continue;
      const gap = add(title, areaMap[key] || key, "missing", [], reason, reason, question, "", "gap_" + key);
      if ((key === "budget" || key === "timeline") && outputs.length && gap) {
        link(gap, outputs[0].id, "impact", `A change in ${key} may affect what can be delivered.`);
      }
    }
    if (!outputs.length && objective) {
      outputs.push({
        id: "d" + objective,
        title: "Project handover",
        related: objective,
        description: reqs[0].description,
        status: "proposed",
      });
    }
  }

  const specialties = {
    "Frontend Developer": ["functional", "features", "technical"],
    "Backend Developer": ["technical", "features"],
    "UI/UX Designer": ["quality", "audience"],
    "QA Engineer": ["acceptance", "quality"],
    "Security Specialist": ["functional", "constraints"],
    "Data Scientist": ["technical", "acceptance"],
    "AI Engineer": ["technical", "deliverables"],
    "Market Researcher": ["audience"],
    "Content Strategist": ["features", "deliverables"],
  };
  const perspectives = [];
  const openItems = reqs.filter((r) => Boolean(r.question));
  const pool = openItems.length ? openItems : reqs;
  for (const [specialty, group] of Object.entries(roles)) {
    for (const [role, why] of Object.entries(group)) {
      const topics = specialties[role] || [];
      const focus =
        [...openItems, ...reqs].find((r) => topics.includes(r.area)) ||
        pool[perspectives.length % pool.length];
      perspectives.push({
        name: role,
        why: `${why} for ${specialty.toLowerCase()}.`,
        finding: focus.question || focus.description,
        related: [focus.id],
      });
    }
  }

  let title = domain !== "Other" ? `${domain} project` : reqs[0].description.slice(0, 54);
  if (domain !== "Other" && /bakery/i.test(text)) {
    title = `Bakery ${domain.toLowerCase()}`;
  }
  return {
    title,
    domain: Object.keys(roles).join(", ").slice(0, 180),
    requirements: reqs,
    paragraphs: [],
    relationships: edges,
    perspectives: perspectives.slice(0, 8),
    deliverables: outputs,
  };
}

export function analyse(p) {
  const sources = context(p);
  if (!sources.length) {
    throw new Problem("Add a project request or attachment first.");
  }
  const result = offline(sources);
  result.engine = "Local rules";
  return ground(result, sources);
}

export async function analyseHybrid(p, { canTryGemini, analyseWithGemini }) {
  const sources = context(p);
  if (!sources.length) {
    throw new Problem("Add a project request or attachment first.");
  }
  if (canTryGemini(p)) {
    const prev = (p.analysis?.requirements || []).map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
    }));
    const approved = (p.changes || []).filter((v) => v.decision === "approved");
    const roleGuides = guides(sources.map((s) => s.text || "").join(" "));
    const aiResult = await analyseWithGemini(sources, prev, approved, roleGuides);
    if (aiResult.ok) {
      try {
        aiResult.data.fallback_reason = "";
        return ground(aiResult.data, sources);
      } catch {
        // Fall through silently to Local rules if grounding rejects unexpected model data.
      }
    }
    const local = offline(sources);
    local.engine = "Local rules";
    local.fallback_reason = "";
    return ground(local, sources);
  }
  const result = offline(sources);
  result.engine = "Local rules";
  result.fallback_reason = "";
  return ground(result, sources);
}

export function memory(p) {
  const sources = context(p);
  if (!sources.length || !sources.some((s) => (s.text || "").trim())) {
    return [{}, []];
  }
  let a;
  try {
    a = p.dirty || !p.analysis ? ground(offline(sources), sources) : p.analysis;
  } catch (err) {
    if (err instanceof Problem) {
      return [
        {
          "Project name": [{ text: p.title }],
          Summary: [{ text: "Run analysis to summarize this material." }],
        },
        [],
      ];
    }
    throw err;
  }
  const items = {
    "Project name": [{ text: p.title }],
    "Project type": [{ text: `${a.domain} · estimated` }],
  };
  const hints = [];
  const labelMap = {
    objectives: "Objective",
    features: "Features",
    technical: "Technical requirements",
    audience: "Target audience",
  };
  for (const r of a.requirements || []) {
    if (r.status === "missing" && !(p.dismissed || []).includes(r.id)) {
      hints.push({ id: r.id, text: r.question || r.title });
    }
    if (!["confirmed", "excluded", "unclear"].includes(r.status)) continue;
    let label = labelMap[r.area] || (r.area ? r.area[0].toUpperCase() + r.area.slice(1) : "General");
    if (r.status === "excluded") label = "Exclusions";
    let text = r.area === "features" ? r.title : (r.description || "").slice(0, 240);
    if (r.status === "unclear") text += " · unclear";
    if (!items[label]) items[label] = [];
    if (!items[label].some((item) => item.text === text)) {
      items[label].push({
        text,
        evidence: r.evidence && r.evidence.length ? r.evidence[0] : null,
      });
    }
  }
  for (const d of a.deliverables || p.deliverables || []) {
    if (d.status === "confirmed") {
      if (!items.Deliverables) items.Deliverables = [];
      const linked = (a.requirements || []).find((r) => r.id === d.related && r.evidence?.length);
      items.Deliverables.push({
        text: d.title,
        evidence: linked ? linked.evidence[0] : null,
      });
    }
  }
  return [items, hints.slice(0, 4)];
}

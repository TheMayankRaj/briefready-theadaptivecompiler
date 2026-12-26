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
  responsibilities: ["Responsibilities", "Who will provide content, assets, approvals and hosting?", "Unclear ownership causes delays during delivery."],
};

const ONES = "(?:one|two|three|four|five|six|seven|eight|nine)";
const SPOKEN_COUNT = `(?:${ONES}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]${ONES})?)`;
const CURRENCY_UNIT = "(?:k|thousand|hazaar|hajar|hazar|lakh|lakhs|lac|crore|crores|million|हजार|हज़ार|लाख|करोड़|rupees|dollars|inr|usd|रुपये)";
const CURRENCY_VAL = `(?:[$₹€£]\\s?\\d[\\d.,]*\\s?${CURRENCY_UNIT}?|(?:rs\\.?|inr|usd)\\s?\\d[\\d.,]*\\s?${CURRENCY_UNIT}?|\\d[\\d.,]*\\s?${CURRENCY_UNIT}\\b|\\d[\\d.,]*\\s?(?:[-–]|to)\\s?\\d[\\d.,]*\\s?${CURRENCY_UNIT}?)`;

export const PATTERNS = {
  budget: new RegExp(
    `(?:${CURRENCY_VAL}|(?:budget|बजट|cost|price|limit|total|increase(?:d)?(?:\\s+by)?|extra|badha\\s*kar|badha\\s*do)\\D{0,18}\\d[\\d,.]*\\s?${CURRENCY_UNIT}?|no budget limit|unlimited budget)`,
    "i",
  ),
  timeline: new RegExp(
    `\\b${SPOKEN_COUNT}\\s+(?:days?|weeks?|months?|hours?)\\b|\\b\\d+\\s?(?:days?|weeks?|months?|hours?|दिन|हफ्ते|हफ़्ते|महीने)|\\d{1,4}[-/]\\d{1,2}[-/]\\d{1,4}|\\b(?:by |before |in )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\s+\\d+|\\b(?:no deadline|(?:by|before) (?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:next|this) (?:week|month)|month end|end of (?:the )?month|agla hafta|agle mahine|is mahine|ek hafta|do hafte|teen din)\\b`,
    "i",
  ),
  audience: /(?:target (?:audience|market)|audience|intended for|\b(?:for|targeted at|aimed at)\s+(?:my |our |the )?(?:[a-z]+\s+){0,2}(?:customers|students|teachers|users|parents|families|adults|buyers|sellers|children|kids|teens|seniors|travellers|travelers|tourists|doctors|patients|owners|founders|freelancers|teams|businesses|startups|restaurants|clinics|agencies|shoppers|professionals|members|visitors|people|residents|local \w+)\b|ग्राहक|के लिए|ke liye)/i,
  technical: /\b(?:shopify|wordpress|react|flask|python|aws|figma|ios|android|node\.?js|mysql|postgres|webflow|stripe|razorpay|upi|api|html|sql|flutter|django|next\.?js|firebase)\b/i,
  acceptance: /\b(?:success criteria|acceptance|accuracy|evaluation|measured by|at least \d+|\d+ leads)\b|\d+%/i,
  constraints: /\b(?:gdpr|hipaa|must comply|constraint|cannot exceed|only use|wcag|offline only|sirf|keval)\b|सिर्फ|केवल/i,
  responsibilities: /(?:we will (?:provide|share|supply|handle|manage)|client (?:will )?(?:provide|share|supply|handle|manage|own)|our team will|(?:designer|developer) (?:will )?(?:handle|manage)|who (?:will )?(?:own|provide|handle|manage)|responsible for|ownership|hum (?:denge|bhejenge|provide karenge)|client (?:dega|bhejega)|content (?:client|hum|we) (?:dega|denge|will)|हम\s+[^\n.!?।]{0,40}(?:देंगे|दूँगी|दूंगा|भेजेंगे|संभालेंगे|सँभालेंगे|उपलब्ध कराएंगे|कराएंगे)|क्लाइंट\s+[^\n.!?।]{0,40}(?:देगा|देंगे|भेजेगा|भेजेंगे))/i,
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
  ["Contact form", /\b(?:contact|enquir(?:y|ies)|inquir(?:y|ies))\s+form\b/i],
  ["WhatsApp integration", /\bwhatsapp(?:\s+(?:button|chat|integration|link|widget|order(?:ing)?|support|alerts?))?\b|व्हाट्सऐप|व्हाट्सएप/i],
];

export const VAGUE_SRC = "\\b(?:modern|fast|quickly|quick|asap|soon|simple|easy|user.friendly|affordable|low cost|better|beautiful|premium|scalable|jaldi|sasta|more|maybe|tbd|as soon as possible)\\b|जल्दी|आधुनिक|सरल|तेज";
const OPTIONAL = /\b(?:zaroori nahi|jaruri nahi|not mandatory|not essential|not strictly required|optional|nice to have|if possible|can skip|later phase|phase 2|maybe later|baad mein|baad me|could have)\b|ज़रूरी नहीं|जरूरी नहीं|वैकल्पिक/i;
const NEG = /\b(?:no|without|exclude|excluding|avoid|never|do not|don'?t|not include|not required|not needed|nahi chahiye|nhi chahiye|nahi|nhi|mat lagana|mat dalna|mat rakho|mat rakhna|mat add|mat|skip|drop|reject|remove|hata do)\b|नहीं|मत/i;
const EXCLUSIVE = /\b(?:sirf|only|exclusively|strictly|keval)\b|सिर्फ|केवल/i;
const AMBIGUOUS_DATE = /\b(?:next week|this week|next month|this month|month end|end of (?:the )?month|agla hafta|agle mahine|is mahine|by diwali|by festival|later|tbd|soon|jaldi|asap)\b/i;
const EXACT_DATE = /\d{1,4}[-/]\d{1,2}[-/]\d{1,4}|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d+|\b\d+\s?(?:days?|weeks?|months?|hours?|दिन|हफ्ते|हफ़्ते|महीने)\b/i;

function parseCurrencyAmount(text) {
  const m = /(?:([$₹€£])\s?|(?:rs\.?|inr|usd)\s?)?(\d[\d,]*(?:\.\d+)?)\s?(k|thousand|hazaar|hajar|hazar|lakh|lakhs|lac|crore|crores|million|हजार|हज़ार|लाख|करोड़|rupees|dollars|inr|usd|रुपये)?/i.exec(
    text || "",
  );
  if (!m) return null;
  const num = Number(m[2].replace(/,/g, ""));
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (m[3] || "").toLowerCase();
  let multiplier = 1;
  if (["k", "thousand", "hazaar", "hajar", "hazar", "हजार", "हज़ार"].includes(unit)) multiplier = 1000;
  else if (["lakh", "lakhs", "lac", "लाख"].includes(unit)) multiplier = 100000;
  else if (["crore", "crores", "करोड़"].includes(unit)) multiplier = 10000000;
  else if (unit === "million") multiplier = 1000000;
  const hasCurrencyCue =
    Boolean(m[1]) ||
    Boolean(unit) ||
    /(?:rs\.?|inr|usd|rupees|dollars|रुपये)/i.test(text || "");
  if (!hasCurrencyCue) return null;
  const value = Math.round(num * multiplier);
  const symbol = m[1] === "$" || /usd|dollars/i.test(text || "") ? "$" : m[1] === "€" ? "€" : m[1] === "£" ? "£" : "₹";
  return { value, symbol, formatted: `${symbol}${value.toLocaleString("en-IN")}`, raw: m[0].trim() };
}

function classifyBudgetClause(line) {
  if (/no budget limit|unlimited budget/i.test(line)) {
    return { kind: "absolute", ambiguous: false, amount: null, note: "No fixed budget limit stated" };
  }
  const isRange = /\d[\d.,]*\s*(?:[-–]|to)\s*\d[\d.,]*/i.test(line);
  const isApprox = /\b(?:around|approx(?:imately)?|roughly|about|lagbhag|maybe|budget\s*\?)\b|लगभग/i.test(line);
  const isDelta = /\b(?:(?:increase(?:d)?|raise(?:d)?|bump(?:ed)?)(?:\s+(?:the|our|my)?\s*(?:budget|cost|price|limit|it))?\s+by|add(?:ed)?|extra|plus|more|badha\s*do|badhao|on top of)\b|और\s*(?:बढ़ा|बढा|जोड़|ज्यादा|ज़्यादा|अतिरिक्त)|अतिरिक्त/i.test(line) &&
    !/\b(?:new total|total is|badha\s*kar|changed to|instead of|now total)\b/i.test(line);
  const isReplace = /\b(?:new total|total (?:is|budget|will be)|changed to|instead of|updated to|revised to|badha\s*kar|final budget|now\s+(?:₹|rs\.?|inr|\$|\d))\b/i.test(line);
  const amount = parseCurrencyAmount(line);
  if (isRange || isApprox) {
    return { kind: "ambiguous", ambiguous: true, amount, note: amount ? `Approximate or range (${amount.formatted})` : "Budget range is ambiguous" };
  }
  if (isDelta && amount) {
    return { kind: "delta", ambiguous: false, amount, note: `Relative increase (+${amount.formatted})` };
  }
  if (isReplace && amount) {
    return { kind: "replace", ambiguous: false, amount, note: `Updated total budget (${amount.formatted})` };
  }
  return { kind: "absolute", ambiguous: false, amount, note: amount ? `Budget target (${amount.formatted})` : "" };
}

function hasOptionalCue(text) {
  return OPTIONAL.test(text || "");
}

function hasForbiddenCue(text) {
  if (hasOptionalCue(text)) return false;
  return NEG.test(text || "");
}

function ids(...args) {
  const hash = crypto.createHash("sha256").update(args.join("|")).digest("hex");
  return "r" + hash.slice(0, 14);
}

function normalizeRole(raw) {
  const r = String(raw || "").toLowerCase().trim();
  if (r.startsWith("admin")) return "admin";
  if (r.startsWith("employ")) return "employee";
  if (r.startsWith("custom")) return "customer";
  if (r.startsWith("guest")) return "guest";
  if (r.startsWith("buyer")) return "buyer";
  if (r.startsWith("seller")) return "seller";
  if (r.startsWith("vendor")) return "vendor";
  if (r.startsWith("manag")) return "manager";
  if (r.startsWith("doctor")) return "doctor";
  if (r.startsWith("patient")) return "patient";
  if (r.startsWith("teach")) return "teacher";
  if (r.startsWith("student")) return "student";
  if (r.startsWith("owner")) return "owner";
  if (r.startsWith("visitor") || r.startsWith("public user") || r.startsWith("anonymous user") || r.startsWith("unregistered user")) return "visitor";
  if (r.startsWith("member")) return "member";
  if (r.startsWith("client")) return "client";
  return r;
}

function extractClaimContext(text) {
  const s = String(text || "");
  const phaseM = /\b(phase\s*\d+|mvp|v\d+(?:\.\d+)?|first release|initial launch|later phase|post[- ]launch|next release|baad mein|baad me)\b/i.exec(s);
  const roleM = /\b(?:for\s+(?:the\s+)?)?(admin(?:s|istrator)?|staff|employees?|customers?|guests?|visitors?|public users?|anonymous users?|unregistered users?|members?|clients?|buyers?|sellers?|vendors?|managers?|doctors?|patients?|teachers?|students?|owners?)\b/i.exec(s);
  const periodM = /\b(per month|monthly|per year|annual(?:ly)?|yearly|one[- ]time|upfront|per week|weekly|daily|year\s*\d+|hosting fee|maintenance fee|retainer)\b/i.exec(s);
  const condM = /\b(?:if|unless|when|provided that|agar)\s+([^.,;!?]{3,60})/i.exec(s);
  return {
    phase: phaseM ? phaseM[1].toLowerCase().replace(/\s+/g, " ").trim() : "",
    role: roleM ? normalizeRole(roleM[1]) : "",
    time_period: periodM ? periodM[1].toLowerCase().trim() : "",
    condition: condM ? condM[0].trim() : "",
  };
}

function contextsClearlyDiffer(a, b) {
  const ca = {
    ...extractClaimContext(a.description),
    ...(a.phase ? { phase: a.phase.toLowerCase().replace(/\s+/g, " ").trim() } : {}),
    ...(a.role ? { role: normalizeRole(a.role) } : {}),
    ...(a.time_period ? { time_period: a.time_period.toLowerCase().trim() } : {}),
    ...(a.conditions ? { condition: a.conditions.trim() } : {}),
  };
  const cb = {
    ...extractClaimContext(b.description),
    ...(b.phase ? { phase: b.phase.toLowerCase().replace(/\s+/g, " ").trim() } : {}),
    ...(b.role ? { role: normalizeRole(b.role) } : {}),
    ...(b.time_period ? { time_period: b.time_period.toLowerCase().trim() } : {}),
    ...(b.conditions ? { condition: b.conditions.trim() } : {}),
  };
  if (ca.phase && cb.phase && ca.phase !== cb.phase) {
    return { differs: true, reason: `Different phases (${ca.phase} vs ${cb.phase}).` };
  }
  if (ca.role && cb.role && ca.role !== cb.role) {
    return { differs: true, reason: `Different user roles (${ca.role} vs ${cb.role}).` };
  }
  if (ca.time_period && cb.time_period && ca.time_period !== cb.time_period) {
    return { differs: true, reason: `Different time periods or cost types (${ca.time_period} vs ${cb.time_period}).` };
  }
  if (ca.condition && cb.condition && ca.condition.toLowerCase() !== cb.condition.toLowerCase()) {
    return { differs: true, reason: `Different conditions (“${ca.condition}” vs “${cb.condition}”).` };
  }
  return { differs: false, reason: "" };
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

  const budgetMeta = new Map();

  function add(title, area, status, refs, desc, reason = "", question = "", impact = "", slug = null, extra = {}) {
    const rid = slug || ids(title, area, ...refs.map((r) => r.source + r.quote));
    if (seen.has(rid) || reqs.length >= 80) return null;
    seen.add(rid);
    if (status === "unclear" && !question) question = `What exactly does “${title}” mean here?`;
    if (status === "inferred" && !question) question = `Should we include ${title}?`;
    const highAreas = new Set(["objectives", "scope", "timeline", "budget", "constraints", "acceptance", "responsibilities"]);
    const priority = highAreas.has(area) || status === "conflicting" ? "high" : "medium";
    const req = {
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
      category: extra.category || area,
      origin: extra.origin || (slug && slug.startsWith("gap_") ? "gap" : status === "inferred" ? "inferred" : "source"),
      rev: 1,
    };
    if (refs.length && refs[0].quote && !extra.original_wording) {
      req.original_wording = refs[0].quote;
    } else if (extra.original_wording) {
      req.original_wording = extra.original_wording;
    }
    if (extra.normalized) req.normalized = extra.normalized;
    if (extra.polarity) req.polarity = extra.polarity;
    if (extra.conditions) req.conditions = extra.conditions;
    if (extra.change_kind) req.change_kind = extra.change_kind;

    if (extra.role) req.role = extra.role;
    if (extra.phase) req.phase = extra.phase;
    if (extra.vague_phrase) req.vague_phrase = extra.vague_phrase;
    if (extra.parent_id) req.parent_id = extra.parent_id;
    if (extra.conflict_kind) req.conflict_kind = extra.conflict_kind;
    if (extra.sides) req.sides = extra.sides;
    if (extra.incompatibility) req.incompatibility = extra.incompatibility;
    if (extra.affected_ids) req.affected_ids = extra.affected_ids;
    if (extra.time_period) req.time_period = extra.time_period;
    if (!slug?.startsWith("gap_") && desc) {
      const ctx = extractClaimContext(desc);
      if (!req.phase && ctx.phase) req.phase = ctx.phase;
      if (!req.role && ctx.role) req.role = ctx.role;
      if (!req.time_period && ctx.time_period) req.time_period = ctx.time_period;
      if (!req.conditions && ctx.condition) req.conditions = ctx.condition;
    }
    reqs.push(req);
    return rid;
  }

  const edgeKeys = new Set();
  function link(a, b, type, reason, status = "inferred", ev = [], extra = {}) {
    if (!a || !b || a === b) return;
    const key = `${a}|${b}|${type}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source: a, target: b, type, reason, status, evidence: ev, ...extra });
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

    const optionalCue = hasOptionalCue(line);
    const neg = hasForbiddenCue(line) ? NEG.exec(line) : null;
    const exclusiveCue = EXCLUSIVE.test(line);
    let found = false;
    for (const [area, pattern] of Object.entries(PATTERNS)) {
      if (!pattern.test(line)) continue;
      if (area === "audience" && /^(?:target (?:audience|market)|audience)\s*[:?]?\s*$/i.test(line)) {
        continue;
      }
      found = true;
      const title = GAPS[area] ? GAPS[area][0] : area[0].toUpperCase() + area.slice(1);
      if (area === "budget") {
        const b = classifyBudgetClause(line);
        let st = status;
        let qText = "";
        let reasonText = "";
        const extra = { polarity: "included", change_kind: b.kind === "delta" || b.kind === "replace" ? "correction" : "new" };
        if (b.ambiguous) {
          st = "unclear";
          reasonText = "The budget range or approximate wording is ambiguous.";
          qText = b.amount
            ? `What exact budget ceiling should we plan for instead of “${b.amount.raw}”?`
            : "What exact budget amount or ceiling should we plan for?";
          extra.conditions = b.note;
        } else if (b.kind === "delta" && b.amount) {
          const priorAbs = [...budgetMeta.values()].reverse().find((m) => (m.kind === "absolute" || m.kind === "replace") && m.amount);
          if (priorAbs) {
            const newTotal = priorAbs.amount.value + b.amount.value;
            const totalFmt = `${b.amount.symbol}${newTotal.toLocaleString("en-IN")}`;
            extra.conditions = b.note;
            extra.normalized = `Increase budget by ${b.amount.formatted} (updated total ${totalFmt} from ${priorAbs.amount.formatted})`;
            reasonText = `Relative budget increase of ${b.amount.formatted} on top of ${priorAbs.amount.formatted}.`;
          } else {
            st = "unclear";
            extra.conditions = b.note;
            reasonText = "This mentions an increase without a confirmed base budget.";
            qText = `Is ${b.amount.formatted} an increase on top of an earlier budget, or the new total budget?`;
          }
        } else if (b.kind === "replace" && b.amount) {
          extra.conditions = b.note;
          extra.normalized = `New total budget: ${b.amount.formatted}`;
          reasonText = `Client stated a new total budget of ${b.amount.formatted}.`;
        } else if (b.amount) {
          extra.normalized = `Budget: ${b.amount.formatted}`;
        }
        const rid = add(title, area, st, ref(line), line, reasonText, qText, "", null, extra);
        if (rid) budgetMeta.set(rid, b);
        continue;
      }
      if (area === "timeline" && AMBIGUOUS_DATE.test(line) && !EXACT_DATE.test(line)) {
        add(
          title,
          area,
          "unclear",
          ref(line),
          line,
          "The target date is relative or ambiguous.",
          "What exact calendar date or number of weeks should we plan for?",
          "A vague timeline can affect scheduling and handover.",
          null,
          { polarity: "included", conditions: "Ambiguous relative date", change_kind: "new" },
        );
        continue;
      }
      if (area === "constraints" && exclusiveCue) {
        add(title, area, status, ref(line), line, "Exclusive scope constraint stated (only/sirf).", "", "", null, {
          polarity: "included",
          conditions: "Exclusive constraint (only/sirf)",
          change_kind: "new",
        });
        continue;
      }
      const extra = {
        polarity: optionalCue ? "optional" : neg ? "excluded" : "included",
        change_kind: optionalCue ? "possibility" : neg ? "exclusion" : "new",
      };
      if (exclusiveCue) extra.conditions = "Exclusive constraint (only/sirf)";
      if (optionalCue) extra.conditions = "Optional / not mandatory";
      const st = optionalCue ? "inferred" : status;
      add(
        title,
        area,
        st,
        ref(line),
        line,
        optionalCue ? "Mentioned as optional or not strictly required." : "",
        optionalCue ? `Should ${title.toLowerCase()} be included in phase 1 or kept optional?` : "",
        "",
        null,
        extra,
      );
    }

    const local = [];
    for (const [title, pat] of FEATURES) {
      const m = pat.exec(line);
      if (!m) continue;
      if (
        title === "Delivery" &&
        /(?:\b(?:project delivery|delivery (?:date|deadline|timeline|timeframe|within|in|by|before|is due))\b|डिलीवरी\s+\d+\s*(?:days?|weeks?|months?|दिन|हफ्ते|हफ़्ते|महीने))/i.test(
          line,
        )
      ) {
        continue;
      }
      const before = line.slice(Math.max(0, m.index - 36), m.index);
      const after = line.slice(m.index + m[0].length);
      const isOptionalFeature =
        hasOptionalCue(before) ||
        /^\s*(?:is |are )?(?:zaroori nahi|jaruri nahi|not mandatory|optional|nice to have|later|baad mein|baad me)/i.test(after) ||
        /ज़रूरी नहीं|जरूरी नहीं|वैकल्पिक/i.test(after);
      const excluded =
        !isOptionalFeature &&
        (hasForbiddenCue(before) ||
          /^\s*(?:is |are )?(?:not needed|not required|nahi chahiye|nhi chahiye|nahi|nhi|mat lagana|mat dalna|mat rakho|mat rakhna|mat|excluded|नहीं|मत)/i.test(after));
      const onlyFeature = EXCLUSIVE.test(before) || /^\s*(?:sirf|only|keval|सिर्फ|केवल)\b/i.test(after);
      let st = status;
      let extra = { polarity: "included", change_kind: "new" };
      let reason = "";
      let qText = "";
      if (isOptionalFeature) {
        st = "inferred";
        extra = { polarity: "optional", conditions: "Optional / not mandatory", change_kind: "possibility" };
        reason = "Marked as optional (not mandatory). Confirm whether to include it in the first release.";
        qText = `Should ${title} be included now or deferred as optional?`;
      } else if (excluded && title !== "Guest access" && status === "confirmed") {
        st = "excluded";
        extra = { polarity: "excluded", change_kind: "exclusion" };
        reason = "Explicitly excluded by the client.";
      } else if (onlyFeature) {
        extra = { polarity: "included", conditions: "Exclusive constraint (only/sirf)", change_kind: "new" };
      }
      const rid = add(title, "features", st, ref(line), line, reason, qText, "", null, extra);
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
        null,
        { polarity: "included", change_kind: "new", vague_phrase: term },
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

  function conflict(a, b, title, opts = {}) {
    if (!a || !b) return;
    if (JSON.stringify(a.evidence) === JSON.stringify(b.evidence)) return;
    if (a.polarity === "optional" || b.polarity === "optional") return;
    const diff = contextsClearlyDiffer(a, b);
    if (diff.differs && !opts.force) {
      // Different phase/role/time period is NOT a contradiction — link as informational dependency/shared.
      link(a.id, b.id, "shared", `${diff.reason} Keep both clearly scoped.`, "inferred", []);
      return;
    }
    const kind = opts.conflict_kind || "verified_contradiction";
    const incompatibility =
      opts.incompatibility ||
      (kind === "possible_dependency"
        ? `“${a.title}” may depend on “${b.title}”, which is excluded or restricted.`
        : `“${a.title}” and “${b.title}” give incompatible instructions without separate phases, roles, or conditions.`);
    const sides = {
      a: {
        id: a.id,
        title: a.title,
        description: a.description,
        status: a.status,
        phase: a.phase || "",
        role: a.role || "",
        evidence: a.evidence || [],
      },
      b: {
        id: b.id,
        title: b.title,
        description: b.description,
        status: b.status,
        phase: b.phase || "",
        role: b.role || "",
        evidence: b.evidence || [],
      },
    };
    const cid = add(
      title,
      a.area,
      "conflicting",
      [...(a.evidence || []), ...(b.evidence || [])],
      `${a.description} / ${b.description}`,
      incompatibility,
      opts.question || `Should we keep “${a.title}”, keep “${b.title}”, or apply them to different phases or roles?`,
      "The choice changes scope, dependencies, and delivery.",
      null,
      {
        conflict_kind: kind,
        sides,
        incompatibility,
        affected_ids: [a.id, b.id],
      },
    );
    const ev = [...(a.evidence || []).slice(0, 1), ...(b.evidence || []).slice(0, 1)];
    const edgeMeta = cid ? { conflict_id: cid, conflict_kind: kind } : { conflict_kind: kind };
    link(a.id, b.id, "conflict", incompatibility, kind === "verified_contradiction" ? "confirmed" : "inferred", ev, edgeMeta);
    if (cid) {
      link(cid, a.id, "conflict", `Alternative A: ${a.title}`, "inferred", [], edgeMeta);
      link(cid, b.id, "conflict", `Alternative B: ${b.title}`, "inferred", [], edgeMeta);
    }
  }

  conflict(select("User login"), select("Guest access"), "Login versus guest access", {
    conflict_kind: "verified_contradiction",
    incompatibility: "One statement requires user sign-in while another asks for access without creating an account.",
    question: "Should users be required to sign in, use guest access only, or allow guest access for some actions and login for others?",
  });
  for (const r of [...reqs]) {
    if (r.status === "excluded") {
      conflict(select(r.title), r, r.title, {
        conflict_kind: "verified_contradiction",
        incompatibility: `One statement includes “${r.title}” while another explicitly excludes it.`,
      });
    }
  }
  // Indirect dependency conflicts (e.g., prepaid checkout / online ordering vs excluded online payment)
  const excludedPay = reqs.find((r) => r.title === "Online payment" && r.status === "excluded");
  if (excludedPay) {
    const prepaid = reqs.find(
      (r) =>
        r.status === "confirmed" &&
        (/\bprepaid\b/i.test(r.description || "") || r.title === "Online ordering" || r.title === "Checkout"),
    );
    if (prepaid) {
      conflict(prepaid, excludedPay, "Prepaid or online ordering without online payment", {
        conflict_kind: "possible_dependency",
        incompatibility: `“${prepaid.title}” typically requires online payment, but online payment is excluded.`,
        question: "Will orders use cash on delivery / invoice only, or should online payment be included?",
      });
    }
  }
  const excludedLogin = reqs.find((r) => r.title === "User login" && r.status === "excluded");
  const accountReg = select("Account registration");
  if (excludedLogin && accountReg) {
    conflict(accountReg, excludedLogin, "Account registration without user login", {
      conflict_kind: "possible_dependency",
      incompatibility: "Account registration usually requires user login, but user login is excluded.",
      question: "Should account registration be removed, or should users be allowed to sign in?",
    });
  }
  const offlineOnly = reqs.find((r) => r.status === "confirmed" && /\boffline only\b/i.test(r.description || ""));
  if (offlineOnly) {
    const onlineDep = reqs.find(
      (r) => r.status === "confirmed" && ["Online payment", "Online ordering"].includes(r.title),
    );
    if (onlineDep) {
      conflict(offlineOnly, onlineDep, "Offline-only constraint versus online feature", {
        conflict_kind: "possible_dependency",
        incompatibility: `“Offline only” may conflict with “${onlineDep.title}”.`,
        question: `How should “${onlineDep.title}” work under the offline-only constraint?`,
      });
    }
  }

  for (const area of ["timeline", "budget"]) {
    const values = reqs.filter((r) => r.area === area && r.status === "confirmed");
    if (values.length > 1) {
      const comparable =
        area === "budget"
          ? values.filter((v) => budgetMeta.get(v.id)?.kind !== "delta")
          : values;
      if (comparable.length < 2) continue;
      for (let i = 0; i < comparable.length; i++) {
        for (let j = i + 1; j < comparable.length; j++) {
          const a = comparable[i];
          const b = comparable[j];
          const valOf = (v) => {
            if (area === "budget") {
              const amt = budgetMeta.get(v.id)?.amount;
              if (amt) return `${amt.symbol}${amt.value}`;
            }
            const m = PATTERNS[area].exec(v.description) || /.+/.exec(v.description);
            return m ? m[0].toLowerCase() : "";
          };
          const va = valOf(a);
          const vb = valOf(b);
          if (va && vb && va !== vb) {
            conflict(a, b, `Different ${area} targets`, {
              conflict_kind: "verified_contradiction",
              incompatibility:
                area === "budget"
                  ? `Budget statements disagree (${va} vs ${vb}) without separate phases, roles, or cost periods.`
                  : `Timeline statements disagree (${va} vs ${vb}) without separate milestones or phases.`,
            });
          }
        }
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

  // Keep valid core requirements confirmed while separating unresolved implementation decisions.
  if (withGaps) {
    const implChecks = [
      {
        feature: "Contact form",
        detailRe: /\b(?:fields?|name.*email|recipient|send to|spam|captcha|recaptcha|honeypot|confirmation message|thank you)\b/i,
        title: "Contact form implementation details",
        area: "functional",
        desc: "The contact form itself is confirmed, while specific fields, recipient email, spam protection, and confirmation behavior remain open.",
        reason: "Implementation choices affect validation, spam prevention, and testing.",
        question: "Which fields should the contact form collect, where should submissions be sent, and what spam protection or confirmation message is needed?",
      },
      {
        feature: "Online payment",
        detailRe: /\b(?:stripe|razorpay|upi|paypal|paytm|refund|currency|settlement|gst|invoice)\b/i,
        title: "Payment gateway & flow",
        area: "technical",
        desc: "Online payment is confirmed, while the gateway provider, supported methods, and refund/receipt rules remain open.",
        reason: "Gateway selection affects fees, compliance, and integration effort.",
        question: "Which payment gateway and methods (cards, UPI, wallets) should we integrate, and how should refunds or receipts work?",
      },
      {
        feature: "Bookings",
        detailRe: /\b(?:time slot|calendar|availability|cancellation|deposit|auto.?confirm|reminder)\b/i,
        title: "Booking rules & confirmations",
        area: "functional",
        desc: "Bookings are confirmed, while time slots, cancellation policy, deposits, and confirmations remain open.",
        reason: "Booking rules affect scheduling logic and customer notifications.",
        question: "What time slots, approval or cancellation rules, and confirmation notifications are needed for bookings?",
      },
      {
        feature: "User login",
        detailRe: /\b(?:email|phone|otp|sms|google sign|oauth|sso|2fa|role|admin|password reset)\b/i,
        title: "Login method & user roles",
        area: "functional",
        desc: "User login is confirmed, while the sign-in method (email, OTP, Google) and role permissions remain open.",
        reason: "Authentication method affects security, UX, and third-party services.",
        question: "How should users sign in (email/password, OTP, Google), and are there distinct roles or permissions?",
      },
    ];
    for (const check of implChecks) {
      const core = select(check.feature);
      if (core && !check.detailRe.test(text)) {
        const detailId = add(
          check.title,
          check.area,
          "unclear",
          [],
          check.desc,
          check.reason,
          check.question,
          "Leaving implementation details open may cause rework during build.",
          `impl_${core.id}`,
          { origin: "implementation_detail", parent_id: core.id, polarity: "included" },
        );
        if (detailId) {
          link(core.id, detailId, "dependency", `Implementation decisions for ${check.feature} remain open.`);
        }
      }
    }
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
    let gaps = ["objectives", "audience", "budget", "timeline", "acceptance", "constraints", "responsibilities"];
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

  // Generate actionable deliverables linked to stable requirement IDs without duplicates.
  const deliverableTitles = {
    "WhatsApp integration": ["WhatsApp integration", "Configure and test the WhatsApp button/chat link with the target business number."],
    "Online ordering": ["Online ordering flow", "Implement order placement, confirmation, and error states."],
    "Product catalogue": ["Product catalogue", "Build browsable listing views with pricing and availability."],
    "Online payment": ["Payment integration", "Integrate the chosen payment gateway and verify payment callbacks."],
    "Contact form": ["Contact form & notifications", "Build the contact form with validation, spam protection, and submission routing."],
    Bookings: ["Booking system", "Implement booking flow, availability, and confirmation notifications."],
    "User login": ["User authentication", "Implement secure sign-in, session management, and password/OTP flow."],
    "Account registration": ["Account registration", "Build account sign-up and validation flow."],
    "Shopping cart": ["Shopping cart", "Implement cart add/update/remove functionality."],
    Checkout: ["Checkout flow", "Implement checkout steps and order summary."],
    Reporting: ["Reports & dashboard", "Build the requested reporting/dashboard views."],
    Inventory: ["Inventory management", "Implement stock tracking and low-stock updates."],
    Notifications: ["Notifications setup", "Configure requested user/admin notifications."],
    Search: ["Search functionality", "Implement search filtering and results display."],
    "Language support": ["Multilingual support", "Configure and verify requested language support across views."],
  };
  const existingDelivTitles = new Set(outputs.map((d) => d.title.toLowerCase().trim()));
  for (const r of reqs) {
    if (r.status === "excluded" || r.status === "rejected" || r.status === "missing") continue;
    const spec = deliverableTitles[r.title];
    if (!spec) continue;
    const [dTitle, dDesc] = spec;
    const normTitle = dTitle.toLowerCase().trim();
    if (existingDelivTitles.has(normTitle)) continue;
    existingDelivTitles.add(normTitle);
    const did = "df_" + r.id;
    const dStatus = r.status === "confirmed" ? "confirmed" : r.status === "conflicting" ? "pending" : "proposed";
    outputs.push({
      id: did,
      title: dTitle,
      description: dDesc,
      related: r.id,
      status: dStatus,
    });
    link(r.id, did, "delivery", `This deliverable implements “${r.title}”. Changes may affect delivery.`, "inferred", []);
  }

  const specialties = {
    "Frontend Developer": ["functional", "features", "technical"],
    "Backend Developer": ["technical", "features", "dependencies"],
    "UI/UX Designer": ["quality", "audience"],
    "QA Engineer": ["acceptance", "quality"],
    "Security Specialist": ["functional", "constraints"],
    "Data Scientist": ["technical", "acceptance"],
    "AI Engineer": ["technical", "deliverables"],
    "Market Researcher": ["audience"],
    "Content Strategist": ["features", "deliverables", "responsibilities"],
    "Operations Specialist": ["responsibilities", "timeline", "constraints"],
    "Financial Specialist": ["budget"],
    "Project Lead": ["objectives", "timeline", "budget", "responsibilities"],
  };
  const perspectives = [];
  const openItems = reqs.filter((r) => Boolean(r.question));
  const pool = openItems.length ? openItems : reqs;
  for (const [specialty, group] of Object.entries(roles)) {
    for (const [role, why] of Object.entries(group)) {
      const topics = specialties[role] || [];
      const matched = [...openItems, ...reqs].filter((r) => topics.includes(r.area));
      const focus = matched[0] || pool[perspectives.length % pool.length];
      if (!focus) continue;
      const relatedIds = [...new Set((matched.length ? matched : [focus]).slice(0, 3).map((r) => r.id))];
      perspectives.push({
        name: role,
        why: `${why} for ${specialty.toLowerCase()}.`,
        finding: focus.question || focus.description,
        related: relatedIds,
      });
    }
  }

  let title = domain !== "Other" ? `${domain} project` : reqs[0].description.slice(0, 54);
  if (domain !== "Other") {
    const subjectMatch =
      /\b(?:bakery|cafe|coffee shop|restaurant|clinic|hospital|salon|gym|school|store|shop|studio|agency|inventory|sales|hr|delivery|booking|travel|real estate|clinic|pharmacy|hotel)\b/i.exec(
        text,
      );
    const kindWord = domain === "Website" ? "website" : domain === "Mobile app" ? "mobile app" : domain.toLowerCase();
    if (subjectMatch) {
      const subj = subjectMatch[0][0].toUpperCase() + subjectMatch[0].slice(1).toLowerCase();
      title = `${subj} ${kindWord}`;
    } else if (/\bdashboard\b/i.test(text)) {
      title = `${domain} dashboard`;
    } else if (/\bcampaign\b/i.test(text)) {
      title = `${domain} campaign`;
    } else if (/\bportal\b/i.test(text)) {
      title = `${domain} portal`;
    }
  }
  title = title.trim().slice(0, 60);
  return {
    title,
    domain: Object.keys(roles).join(", ").slice(0, 180),
    requirements: reqs,
    paragraphs: [],
    relationships: edges,
    perspectives: perspectives.slice(0, 6),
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
  const answeredTopics = new Set(
    sources.filter((s) => s.hint).map((s) => `gap_${s.hint}`),
  );
  const coveredAreas = new Set(
    (a.requirements || [])
      .filter((r) => ["confirmed", "excluded", "unclear", "conflicting"].includes(r.status))
      .map((r) => r.area),
  );
  const seenHints = new Set();
  for (const r of a.requirements || []) {
    const qText = (r.question || r.title || "").trim();
    const qNorm = qText.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (
      r.status === "missing" &&
      !(p.dismissed || []).includes(r.id) &&
      !answeredTopics.has(r.id) &&
      !coveredAreas.has(r.area) &&
      qNorm &&
      !seenHints.has(qNorm)
    ) {
      seenHints.add(qNorm);
      hints.push({ id: r.id, text: qText });
    }
    if (!["confirmed", "excluded", "unclear"].includes(r.status)) continue;
    let label = labelMap[r.area] || (r.area ? r.area[0].toUpperCase() + r.area.slice(1) : "General");
    if (r.status === "excluded") label = "Exclusions";
    let text = r.area === "features" ? r.title : (r.description || "").slice(0, 240);
    if (r.polarity === "optional") text += " · optional";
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

/**
 * Transparent readiness calculation over relevant project areas, unresolved decisions,
 * missing information, and active blocking conflicts. Avoids double-counting and caps
 * score whenever any blocking conflict exists.
 */
export function computeReadiness(p) {
  const a = p.analysis || {};
  const reqs = (a.requirements || []).filter((r) => r.status !== "rejected");
  const areaMap = {};
  for (const r of reqs) {
    const key = r.area || "scope";
    const value =
      r.status === "missing"
        ? "missing"
        : r.status === "conflicting"
          ? "conflicting"
          : r.status === "confirmed" || r.status === "excluded"
            ? "defined"
            : "unclear";
    if (
      !(key in areaMap) ||
      value === "conflicting" ||
      (value === "missing" && areaMap[key] !== "conflicting") ||
      (value === "unclear" && areaMap[key] === "defined")
    ) {
      areaMap[key] = value;
    }
  }
  if ((p.deliverables || []).length && !("deliverables" in areaMap)) {
    areaMap.deliverables = p.deliverables.every((d) => d.status === "confirmed") ? "defined" : "unclear";
  }

  const areaKeys = Object.keys(areaMap);
  const totalAreas = Math.max(areaKeys.length, 1);
  const definedCount = areaKeys.filter((k) => areaMap[k] === "defined").length;
  const missingAreas = areaKeys.filter((k) => areaMap[k] === "missing");
  const unclearAreas = areaKeys.filter((k) => areaMap[k] === "unclear");
  const conflictAreas = areaKeys.filter((k) => areaMap[k] === "conflicting");

  const missingReqs = reqs.filter((r) => r.status === "missing");
  const unclearReqs = reqs.filter((r) => r.status === "unclear");
  const inferredReqs = reqs.filter((r) => r.status === "inferred");
  const conflictReqs = reqs.filter((r) => r.status === "conflicting");
  const pendingConflicts = (p.changes || []).filter((c) => c.decision === "pending");
  const activeConflicts = conflictReqs.length + pendingConflicts.length;

  // Base score from area definition (avoids double-counting multiple reqs in the same area)
  const missingPenalty = Math.round((missingAreas.length / totalAreas) * 100);
  const unclearPenalty = Math.round((unclearAreas.length / totalAreas) * 60);
  const conflictPenalty = activeConflicts > 0 ? Math.min(35, 15 + (activeConflicts - 1) * 10) : 0;

  let rawScore = Math.round((definedCount / totalAreas) * 100);
  // Subtle deduction for unresolved assumptions in otherwise defined areas (no double-counting)
  const extraOpenInferred = inferredReqs.filter((r) => areaMap[r.area] === "defined").length;
  const inferredPenalty = extraOpenInferred > 0 ? Math.min(15, extraOpenInferred * 4) : 0;
  let score = Math.max(0, rawScore - conflictPenalty - inferredPenalty);

  // Hard cap: a project with blocking conflicts must NEVER appear fully ready
  const blocked = activeConflicts > 0;
  if (blocked && score > 79) score = 79;

  const deductions = [];
  if (activeConflicts > 0) {
    deductions.push({
      label: `Active conflicts (${activeConflicts})`,
      points: -conflictPenalty,
      count: activeConflicts,
      action_tab: conflictReqs.length ? "review" : "clarify",
      action_filter: conflictReqs.length ? "conflicting" : "",
      reason: "Resolve blocking contradictions before finalizing the brief.",
    });
  }
  if (missingAreas.length > 0) {
    deductions.push({
      label: `Missing areas (${missingAreas.length})`,
      points: -missingPenalty,
      count: missingAreas.length,
      action_tab: "review",
      action_filter: "missing",
      reason: missingAreas.join(", "),
    });
  }
  if (unclearAreas.length > 0) {
    deductions.push({
      label: `Open / unclear areas (${unclearAreas.length})`,
      points: -unclearPenalty,
      count: unclearAreas.length,
      action_tab: "review",
      action_filter: "unclear",
      reason: unclearAreas.join(", "),
    });
  }
  if (extraOpenInferred > 0) {
    deductions.push({
      label: `Unconfirmed assumptions (${extraOpenInferred})`,
      points: -inferredPenalty,
      count: extraOpenInferred,
      action_tab: "review",
      action_filter: "inferred",
      reason: "Confirm, keep as possibility, or reject inferred items.",
    });
  }

  return {
    score,
    raw_score: rawScore,
    blocked,
    active_conflicts: activeConflicts,
    relevant_areas: areaKeys.length,
    defined_areas: definedCount,
    open_decisions: missingReqs.length + unclearReqs.length + inferredReqs.length + activeConflicts,
    area_map: areaMap,
    deductions,
    summary: blocked
      ? `Blocked by ${activeConflicts} active conflict${activeConflicts === 1 ? "" : "s"}. Readiness is capped at ${score}%.`
      : `${definedCount} of ${areaKeys.length} relevant areas defined.`,
  };
}


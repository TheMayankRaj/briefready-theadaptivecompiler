const DECISIONS = {
  objectives: "the project objective",
  audience: "the intended audience",
  scope: "the scope of work",
  features: "the feature set",
  functional: "functional requirements",
  technical: "technical requirements",
  quality: "quality expectations",
  dependencies: "dependencies",
  constraints: "project constraints",
  budget: "the budget",
  timeline: "the delivery schedule",
  deliverables: "the handover requirements",
  acceptance: "the acceptance criteria",
  responsibilities: "project responsibilities",
  background: "the project context",
};

export function series(items) {
  const unique = [...new Set(items)];
  if (unique.length < 3) return unique.join(" and ");
  return `${unique.slice(0, -1).join(", ")}, and ${unique[unique.length - 1]}`;
}

export function directive(area, rawText) {
  let text = String(rawText || "").replace(/\s+/g, " ").trim().replace(/^[ .]+|[ .]+$/g, "");
  text = text.replace(
    /\b(?:my|our)\b(?!\s+(?:project )?(?:budget|objective|target|delivery|deadline|timeline|goal)\b)/gi,
    "the client’s",
  );
  if (area === "budget") {
    text = text.split(
      /\s+and\s+(?=(?:(?:i|we)\s+)?(?:want|need|expect|require)\s+(?:it|delivery|the project)\b|(?:the\s+)?(?:timeline|deadline)\b)/i,
    )[0];
    text = text.replace(
      /^(?:(?:our|my|the) )?(?:project )?budget\s*(?:(?:is|of)\b|:)?\s*/i,
      "",
    );
    text = text.replace(/(?<![\d.,])\d{4,15}(?![\d,]|\.\d{3})/g, (m) =>
      Number(m).toLocaleString("en-US"),
    );
    if (
      /^(?:[$₹€£\d]|(?:inr|rs|usd|eur|gbp|up to|around|between|approximately|about|at most|no more than)\b)/i.test(
        text,
      )
    ) {
      return `Work within a budget of ${text}`;
    }
  }
  if (area === "timeline") {
    text = text.replace(
      /^(?:We need delivery|Delivery|Due|Deadline)\s*:?\s+(?=within|by|before|after|in |on )/i,
      "Deliver ",
    );
    text = text.replace(
      /^Our (?:target )?delivery timeframe is (?:in )?/i,
      "Target delivery in ",
    );
    text = text.replace(/^We aim to launch /i, "Aim to launch ");
    text = text.replace(
      /^The (?:website|application|app|project) must be delivered /i,
      "Deliver ",
    );
  }
  if (area === "technical") {
    text = text.replace(/^We require /i, "Use ");
  }
  if (area === "excluded") {
    const match = /^We have excluded (.*) from the scope$/i.exec(text);
    if (match) return `Exclude ${match[1]} from the scope`;
    text = text.replace(/^(?:no|without) /i, "Do not include ");
  }
  if (area === "deliverables") {
    text = text.replace(/^We expect /i, "Provide ");
  }
  if (area === "audience") {
    text = text.replace(/^This project is intended for /i, "Design for ");
  }
  if (area === "scope" || area === "features" || area === "functional") {
    text = text.replace(
      /^(?:customers|users|staff) should be able to /i,
      (m) => `Enable ${m.split(/\s+/)[0].toLowerCase()} to `,
    );
    text = text.replace(/^(?:we|i) (?:also )?(?:want|need) (?!to )/i, "Include ");
  }
  if (area === "features") {
    text = text.replace(/^The scope includes /i, "Include ");
  }
  text = text.replace(/^(?:Our objective is to|We (?:want|need|would like) to) /i, "");
  text = text.replace(/^The scope should /i, "");
  const request = /^(?:(?:i|we) (?:need|want|would like|require)|please (?:make|build)) (.+)/i.exec(
    text,
  );
  if (request) {
    let subject = request[1];
    let verb = "Provide ";
    if (
      /^(?:a |an |the )?(?:[\w-]+ ){0,4}(?:website|application|app|web app|portal|platform|tool|dashboard|chatbot|online store)\b/i.test(
        subject,
      )
    ) {
      verb = "Develop ";
      subject = subject.replace(/\bapp\b/i, "application");
    } else if (
      /^(?:a |an |the )?(?:[\w-]+ ){0,3}(?:logo|design|poster|brochure|campaign|report|video|survey)\b/i.test(
        subject,
      )
    ) {
      verb = "Create ";
    }
    text = verb + subject;
  }
  return text;
}

export function compose(lines, requirements, facts, deliverables) {
  const confirmed = new Set(
    Object.values(facts)
      .filter((r) => r.status === "confirmed")
      .map((r) => r.area),
  );
  const sentences = [];
  const seen = new Set();

  function add(raw) {
    const text = String(raw || "").replace(/^[ .]+|[ .]+$/g, "");
    if (!text) return;
    const normalized = text.toLowerCase();
    if (seen.has(normalized)) return;
    seen.add(normalized);
    const ending = "!?।".includes(text[text.length - 1]) ? "" : ".";
    sentences.push(text[0].toUpperCase() + text.slice(1) + ending);
  }

  const order = [
    "overview",
    "objectives",
    "background",
    "audience",
    "scope",
    "functional",
    "features",
    "quality",
    "technical",
    "dependencies",
    "constraints",
    "deliverables",
    "responsibilities",
    "acceptance",
    "excluded",
    "budget",
    "timeline",
  ];
  for (const area of order) {
    if ((area === "budget" || area === "timeline") && !confirmed.has(area)) continue;
    for (const line of lines[area] || []) {
      const text = directive(area, line);
      if (
        area === "technical" &&
        text.startsWith("Use ") &&
        sentences.join(" ").toLowerCase().includes(text.slice(4).toLowerCase())
      ) {
        continue;
      }
      if (area === "overview" && text.startsWith("We are defining the scope")) continue;
      if (
        area === "timeline" &&
        sentences.length &&
        sentences[sentences.length - 1].startsWith("Work within a budget") &&
        (text.startsWith("Target delivery in ") || text.startsWith("Deliver "))
      ) {
        const last = sentences[sentences.length - 1].replace(/\.$/, "");
        sentences[sentences.length - 1] = `${last} and ${text[0].toLowerCase()}${text.slice(1)}.`;
      } else {
        add(text);
      }
    }
  }

  for (const output of deliverables || []) {
    const outTitle = String(output.title || "").trim();
    if (!outTitle) continue;
    const haystack = sentences.join(" ").toLowerCase();
    if (!haystack.includes(outTitle.toLowerCase()) && !haystack.includes(outTitle.toLowerCase().replace(/\s+(?:flow|system|integration|setup|functionality)$/i, ""))) {
      add(`Include ${outTitle} in the handover`);
    }
  }

  const pending = new Set(
    (requirements || [])
      .filter((r) => ["unclear", "missing", "inferred", "conflicting"].includes(r.status))
      .map((r) => r.area),
  );
  if (pending.has("scope") && pending.has("features")) pending.delete("features");
  if (!sentences.length) {
    pending.add("objectives");
    pending.add("scope");
  }
  if (pending.size) {
    const topics = Object.entries(DECISIONS)
      .filter(([area]) => pending.has(area))
      .map(([, label]) => label);
    if (topics.length) {
      add(`Before implementation, confirm ${series(topics)} with the client`);
    }
  }
  return sentences.join(" ");
}

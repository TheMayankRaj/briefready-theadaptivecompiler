$("#menu").onclick = () =>
  $("#menu").setAttribute(
    "aria-expanded",
    $("#links").classList.toggle("show"),
  );
$("#links").onclick = () => {
  $("#links").classList.remove("show");
  $("#menu").setAttribute("aria-expanded", false);
};
const sample = [
  [
    "Confirmed",
    "circle-check",
    "Online ordering",
    "Product catalogue",
    "Online payments",
    "Local shoppers",
    "Budget of ₹90,000",
    "Studio website",
  ],
  ["Unclear", "circle-help", "“Modern” design", "“ASAP” launch date"],
  [
    "Missing",
    "circle-alert",
    "Success criteria",
    "Platform preferences",
    "Project constraints",
  ],
  ["Excluded", "circle-minus", "User login"],
];
function preview(tab = 1, selected = 0) {
  $$(".preview-tabs button").forEach((b, i) =>
    b.setAttribute("aria-pressed", i === tab),
  );
  const headings = [
    "Project request",
    "Requirement review",
    "Relationships",
    "Clarify with the client",
    "Final brief",
  ];
  const [label, ico, ...items] = sample[selected];
  const rows = items
    .map(
      (t) =>
        '<div class="sample-row color' +
        selected +
        '">' +
        icon(ico) +
        "<b>" +
        t +
        "</b><small>" +
        label +
        "</small></div>",
    )
    .join("");
  const pages = [
    '<div class="example-message">We need a modern website for our design studio with a product catalogue, online ordering and online payments. Launch ASAP.</div><div class="example-message">Our audience is local shoppers. No user login. Our budget is ₹90,000.</div>',
    '<div class="sample-stats">' +
      sample
        .map(
          ([status, ico, ...rows], i) =>
            '<button class="color' +
            i +
            '" data-filter="' +
            i +
            '" aria-pressed="' +
            (selected === i) +
            '"><span>' +
            icon(ico) +
            status +
            "</span><strong>" +
            rows.length +
            "</strong></button>",
        )
        .join("") +
      '</div><div class="sample-rows">' +
      rows +
      "</div>",
    '<p>A change to the catalogue may affect the ordering flow.</p><div class="flow">' +
      ["Product catalogue", "Online ordering", "Online payments"].join(
        icon("arrow-right"),
      ) +
      "</div><p>Inferred relationships · Confirm the payment flow with the client.</p>",
    "<ol><li>What date does “ASAP” mean for your launch?</li><li>Which sites show the modern style you like?</li><li>How will you measure the website’s success?</li></ol>",
    "<h4>Luna Studio website</h4><p>Create a website for local shoppers with a catalogue, online ordering and payments. User login is excluded.</p><b>Budget</b><p>₹90,000</p><b>Decisions pending</b><p>Launch date, visual direction, and success criteria.</p>",
  ];
  $("#sample-content").innerHTML =
    '<div class="sample-header"><h3>' +
    headings[tab] +
    "</h3>" +
    (tab === 4
      ? '<a class="action tiny blue" href="' + workspaceHref + '?demo=1">Try demo</a>'
      : '<button class="action tiny" data-tab="4">' +
        icon("file-text") +
        "View brief</button>") +
    "</div>" +
    pages[tab];
  icons();
}
$("#how").onclick = (e) => {
  let b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab !== undefined) preview(+b.dataset.tab);
  if (b.dataset.filter !== undefined) preview(1, +b.dataset.filter);
};
preview();

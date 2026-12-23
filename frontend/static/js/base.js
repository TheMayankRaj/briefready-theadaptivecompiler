const $ = (selector, base = document) => base.querySelector(selector),
  $$ = (selector, base = document) =>
    Array.from(base.querySelectorAll(selector));
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) => '<i aria-hidden="true" data-lucide="' + name + '"></i>';
const icons = () =>
  lucide.createIcons({
    attrs: { "aria-hidden": "true", "stroke-width": 1.85 },
  });
let noticeTimer;
function notify(msg, error = false) {
  const el = $("#notice");
  el.textContent = msg;
  el.className = error ? "visible error" : "visible";
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (el.className = ""), error ? 7300 : 2900);
}
const requestApi = window.briefReadyCloud ||
  ((path, options) => fetch("/api/" + path, options));
const workspaceHref = window.briefReadyCloud ? "workspace.html" : "/workspace";
const assetsHref = window.briefReadyCloud ? "assets/" : "/assets/";
async function api(path, method = "GET", body, rev) {
  const headers = { "X-CSRF-Token": $("meta[name=csrf-token]").content };
  if (rev !== undefined) headers["If-Match"] = String(rev);
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  let response;
  try {
    response = await requestApi(path, { method, headers, body });
  } catch {
    throw Error("Connection interrupted. Your input is still here. Try again.");
  }
  const value = await response.json().catch(() => null);
  if (!response.ok || !value)
    throw Error(
      value?.error?.message ||
        "Unable to complete the request. Refresh and try again.",
    );
  return value;
}
icons();

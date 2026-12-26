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
async function api(path, method = "GET", body, rev, retried = false) {
  const tokenEl = $("meta[name=csrf-token]");
  const headers = { "X-CSRF-Token": tokenEl?.content || "" };
  if (rev !== undefined) headers["If-Match"] = String(rev);
  let payload = body;
  if (payload !== undefined && !(payload instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(payload);
  }
  let response;
  try {
    response = await requestApi(path, { method, headers, body: payload });
  } catch {
    throw Error("Connection interrupted. Your input is still here. Try again.");
  }
  const freshToken = response.headers?.get?.("X-CSRF-Token");
  if (freshToken && tokenEl) tokenEl.content = freshToken;
  if (response.status === 403 && !retried && freshToken && method !== "GET") {
    return api(path, method, body, rev, true);
  }
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) {
    const err = Error(
      value?.error?.message ||
        "Unable to complete the request. Refresh and try again.",
    );
    err.status = response.status;
    err.code = value?.error?.code || "";
    err.details = value?.error?.details || null;
    throw err;
  }
  return value;
}
icons();

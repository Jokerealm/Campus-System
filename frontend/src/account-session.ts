import { API_BASE, appUrl, type WorkspaceMode } from "./campus-routes";

const key = "campus.session." + new URL(API_BASE, location.href).href;
type Actor = {
  actor_role: Exclude<WorkspaceMode, "home" | "admin">;
  actor_id: string;
  display_name: string;
  tenant_id: string;
  identity_source: string;
};
type Account = Actor & { code: string };

export function currentAccount(): Account | null {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); }
  catch { return null; }
}

export function signOut() {
  sessionStorage.removeItem(key);
  location.replace(appUrl("home"));
}

export async function accountRequest<T>(path: string, headers?: HeadersInit, body?: unknown, method = "POST"): Promise<T> {
  const h = new Headers(headers);
  if (body) h.set("Content-Type", "application/json");
  const response = await fetch(API_BASE + path, {
    method: body ? method : "GET", headers: h, body: body ? JSON.stringify(body) : undefined,
    redirect: "error", cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail?.message || "请检查填写的内容。");
  return result.data;
}

export async function signIn(code: string, created = false) {
  if (!/^cs1\.[A-Za-z0-9_-]+$/.test(code)) throw new Error("请填写完整的账号登录码。");
  const {actor} = await accountRequest<{actor: Actor}>("/auth/session", {Authorization: "Bearer " + code});
  if (actor.identity_source !== "campus_account") throw new Error("登录码无效。");
  sessionStorage.setItem(key, JSON.stringify({...actor, code}));
  location.replace(appUrl(actor.actor_role, created ? "#roster" : ""));
}

// Restore a cached document only if it still belongs to the current sign-in.
const loaded = currentAccount()?.code;
window.addEventListener("pageshow", event => {
  if (event.persisted && loaded !== currentAccount()?.code) location.reload();
});

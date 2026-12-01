export const API_BASE = new URLSearchParams(location.search).get("apiBase") || import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

export type WorkspaceMode = "home" | "school" | "teacher" | "parent" | "student" | "admin";

function boardUrl(path: string, mode?: WorkspaceMode, experiment?: string, hash = "") {
  const query = new URLSearchParams(window.location.search);
  query.delete("t");
  query.delete("experiment");
  if (mode === "home") query.delete("view");
  else if (mode) query.set("view", mode);
  if (experiment) query.set("experiment", experiment);
  return path + (query.size ? "?" + query.toString() : "") + hash;
}

export function appUrl(mode?: WorkspaceMode, hash = "") {
  return boardUrl("/", mode, undefined, hash);
}

export function scienceUrl(mode?: WorkspaceMode, hash = "") {
  return boardUrl("/science/", mode, undefined, hash);
}

export function tutorUrl(mode?: WorkspaceMode, experiment?: string) {
  return boardUrl("/tutor/", mode, experiment);
}

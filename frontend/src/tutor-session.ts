import { currentAccount } from "./account-session";

// The handoff entry is created before the new document loads. Back/forward can
// therefore be a same-document traversal even though the destination is another board.
const isTutorDocument = () => /^\/tutor(?:\/|$)/.test(location.pathname);
const loadedTutorBoard = isTutorDocument();
window.addEventListener("popstate", () => {
  if (isTutorDocument() !== loadedTutorBoard) location.reload();
});

function stored(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function tutorHistoryKey() {
  const session = currentAccount();
  if (session) return "csl.tutor.history.v2." + JSON.stringify([session.tenant_id, session.actor_role, session.actor_id]);
  const role = new URLSearchParams(location.search).get("view");
  const defaults: Record<string, string> = {
    student: import.meta.env.VITE_CAMPUS_STUDENT_ID || "student",
    teacher: import.meta.env.VITE_CAMPUS_TEACHER_ID || "teacher",
    parent: import.meta.env.VITE_CAMPUS_PARENT_ID || "parent_demo",
    school: import.meta.env.VITE_CAMPUS_SCHOOL_ID || "school_demo",
  };
  const accountRole = role === "admin" ? "teacher" : role;
  if (!accountRole || !Object.prototype.hasOwnProperty.call(defaults, accountRole)) return null;
  const tenant = stored("campus_tenant_id") || import.meta.env.VITE_CAMPUS_TENANT_ID || "campus_school";
  const actor = stored(`campus_${accountRole}_id`) || defaults[accountRole];
  return "csl.tutor.history.v2." + JSON.stringify([tenant, role, actor]);
}

export function openTutorWithQuestion(url: string, scope: string | null, question: string) {
  if (!scope || scope !== tutorHistoryKey()) throw new Error("账号已切换，请刷新后重新提问。");
  // A same-tab history entry survives this document change even when web storage is blocked.
  window.history.pushState({ campusTutorQuestion: { scope, question, time: Date.now() } }, "", url);
  window.location.reload();
}

export function takeTutorQuestion(scope: string | null): string {
  const state = window.history.state;
  if (!state?.campusTutorQuestion) return "";
  const { campusTutorQuestion: pending, ...rest } = state;
  window.history.replaceState(rest, "");
  const age = Date.now() - pending.time;
  return scope && pending.scope === scope && age >= 0 && age < 5 * 60_000 &&
    typeof pending.question === "string" && pending.question.length <= 6000 ? pending.question.trim() : "";
}

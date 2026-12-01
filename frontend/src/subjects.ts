import subjects from "../../campus_p3/backend/core/subjects.json";
import gradeLabels from "../../campus_p3/backend/core/grades.json";

const activeSubjects = subjects.filter(s => !s.archived);
const labels = new Map(subjects.flatMap(s =>
  [s.code, s.name, ...(s.aliases || [])].map(key => [key, s.name] as const)
));
export function subjectsFor() { return activeSubjects; }

export function subjectLabel(value?: string | null, fallback?: string) {
  const key = value?.trim() || "";
  return labels.get(key) ?? fallback ?? key;
}

const gradeEntries = Object.entries(gradeLabels);
export const gradeNames: Record<string, string> = Object.fromEntries(gradeEntries.map(([code, names]) => [code, names[0]]));
const grades = new Map(gradeEntries.flatMap(([code, names]) =>
  [code, code + "年级", ...names].map(name => [name, code] as const)
));
export function normalizeGrade(value?: string | number | null) {
  return grades.get(String(value ?? "").replace(/\s+/g, "")) || "";
}
export function gradeLabel(value?: string | number | null) {
  const key = String(value ?? "").trim();
  const stages: Record<string, string> = { junior_high: "初中", senior_high: "高中" };
  return gradeNames[normalizeGrade(key)] || stages[key] || (/^\d+$/.test(key) ? key + " 年级" : key);
}

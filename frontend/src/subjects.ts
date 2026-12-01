import subjects from "../../campus_p3/backend/core/subjects.json";

export const subjectNames: Record<string, string> = Object.fromEntries(subjects.map(s => [s.code, s.name]));
export function subjectsFor(stage: string) {
  return subjects.filter(s => !s.stage || s.stage === stage);
}

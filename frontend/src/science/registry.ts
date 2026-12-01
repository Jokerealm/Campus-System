import type { SimDef } from './lib/types';
import { gradeLabel } from '../subjects';


import { dispersion } from './modules/physics/junior/dispersion';
import { refraction } from './modules/physics/junior/refraction';
import { planeMirror } from './modules/physics/junior/mirror-image';
import { uniformMotion } from './modules/physics/junior/motion-uniform';
import { soundWave } from './modules/physics/junior/sound-wave';
import { lensImaging } from './modules/physics/junior/lens-imaging';
import { phaseChange } from './modules/physics/junior/phase-change';
import { densityMeasure } from './modules/physics/junior/density-measure';
import { buoyancy } from './modules/physics/junior/buoyancy';
import { leverBalance } from './modules/physics/junior/lever-balance';
import { pulleySystem } from './modules/physics/junior/pulley-system';
import { pressureFluid } from './modules/physics/junior/pressure-fluid';
import { circuitSP } from './modules/physics/junior/circuit-series-parallel';
import { rheostatBulb } from './modules/physics/junior/rheostat-bulb';
import { motor } from './modules/physics/junior/motor';
import { oersted } from './modules/physics/junior/oersted';
import { projectile } from './modules/physics/senior/projectile';
import { satellite } from './modules/physics/senior/satellite';
import { circularMotion } from './modules/physics/senior/circular-motion';
import { chargeInField } from './modules/physics/senior/charge-in-field';
import { electricField } from './modules/physics/senior/electric-field';
import { uniformAccel } from './modules/physics/senior/kinematics-accel';
import { newtonIncline } from './modules/physics/senior/newton-incline';
import { ampereForce } from './modules/physics/senior/ampere-force';
import { lorentz } from './modules/physics/senior/lorentz';
import { emInduction } from './modules/physics/senior/em-induction';
import { acGenerator } from './modules/physics/senior/ac-generator';
import { photoelectric } from './modules/physics/senior/photoelectric';
import { collision1d } from './modules/physics/senior/collision-1d';
import { interference } from './modules/physics/senior/interference';
import { mechanicalWave } from './modules/physics/senior/mechanical-wave';
import { oscillation } from './modules/physics/senior/oscillation';
import { balancer } from './modules/chemistry/junior/balancer';
import { mole } from './modules/chemistry/junior/mole-calc';
import { metalActivity } from './modules/chemistry/junior/metal-activity';
import { solutionPrep } from './modules/chemistry/junior/solution-prep';
import { electrolysis } from './modules/chemistry/junior/electrolysis-water';
import { periodicTable } from './modules/chemistry/junior/periodic-table';
import { lechatelier } from './modules/chemistry/senior/lechatelier';
import { titration } from './modules/chemistry/senior/titration';
import { moleculeSdf } from './modules/chemistry/senior/molecule-sdf';
import { electronShell } from './modules/chemistry/senior/electron-shell';

export function normalizeChapterGrade(text: string) {
  return text.replace(/[七八九]年级/g, year => gradeLabel(year));
}

export const SIMS: SimDef[] = [
  dispersion,
  refraction,
  planeMirror,
  uniformMotion,
  soundWave,
  lensImaging,
  phaseChange,
  densityMeasure,
  buoyancy,
  leverBalance,
  pulleySystem,
  pressureFluid,
  circuitSP,
  rheostatBulb,
  motor,
  oersted,
  projectile,
  satellite,
  circularMotion,
  chargeInField,
  electricField,
  uniformAccel,
  newtonIncline,
  ampereForce,
  lorentz,
  emInduction,
  acGenerator,
  photoelectric,
  collision1d,
  interference,
  mechanicalWave,
  oscillation,
  balancer,
  mole,
  metalActivity,
  solutionPrep,
  electrolysis,
  periodicTable,
  lechatelier,
  titration,
  moleculeSdf,
  electronShell,
].map(sim => ({ ...sim, chapter: normalizeChapterGrade(sim.chapter) }));

const gradeOrder: Record<string, number> = { junior: 0, senior: 1 };

export const simById = (id: string) => SIMS.find((s) => s.id === id);

export interface ChapterGroup {
  chapter: string;
  sims: SimDef[];
}

export interface GradeGroup {
  grade: 'junior' | 'senior';
  chapters: ChapterGroup[];
}

export function groupBySubject(subject: 'physics' | 'chemistry'): GradeGroup[] {
  const grades: ('junior' | 'senior')[] = ['junior', 'senior'];
  return grades
    .map((g) => {
      const list = SIMS.filter((s) => s.subject === subject && s.grade === g);
      const map = new Map<string, SimDef[]>();
      for (const s of list) {
        if (!map.has(s.chapter)) map.set(s.chapter, []);
        map.get(s.chapter)!.push(s);
      }
      return {
        grade: g,
        chapters: [...map.entries()].map(([chapter, sims]) => ({ chapter, sims })),
      };
    })
    .filter((g) => g.chapters.length > 0)
    .sort((a, b) => gradeOrder[a.grade] - gradeOrder[b.grade]);
}

export const stats = () => ({
  total: SIMS.length,
  physics: SIMS.filter((s) => s.subject === 'physics').length,
  chemistry: SIMS.filter((s) => s.subject === 'chemistry').length,
  junior: SIMS.filter((s) => s.grade === 'junior').length,
  senior: SIMS.filter((s) => s.grade === 'senior').length,
  chapters: new Set(SIMS.map((s) => s.chapter)).size,
});

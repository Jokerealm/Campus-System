export type Subject = 'physics' | 'chemistry';
export type Grade = 'junior' | 'senior';

export interface SliderControl {
  kind: 'slider';
  key: string;
  label: string;
  symbol?: string;
  unit?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** 拖动后是否重置仿真（默认 false：参数实时生效） */
  reset?: boolean;
}

export interface ChoiceControl {
  kind: 'choice';
  key: string;
  label: string;
  value: string;
  options: { label: string; value: string }[];
  reset?: boolean;
}

export interface ToggleControl {
  kind: 'toggle';
  key: string;
  label: string;
  value: boolean;
}

export type Control = SliderControl | ChoiceControl | ToggleControl;
export type Params = Record<string, number | string | boolean>;

export interface Palette {
  bg: string;
  bgGrid: string;
  panel: string;
  stroke: string;
  /** stroke 的别名（部分模块用 border 表示描边） */
  border: string;
  text: string;
  muted: string;
  primary: string;
  secondary: string;
  accent: string;
  warm: string;
  /** warm 的别名，兼容不同模块的叫法 */
  warn: string;
  danger: string;
  glow: string;
  filling: string;
}

export interface PaintCtx {
  ctx: CanvasRenderingContext2D;
  /** 逻辑画布尺寸（CSS 像素，已按 DPR 缩放） */
  w: number;
  h: number;
  /** 仿真时间（秒） */
  t: number;
  p: Params;
  pal: Palette;
  theme: 'dark' | 'light';
}

export interface Readout {
  label: string;
  value: string;
  unit?: string;
  symbol?: string;
  accent?: 'primary' | 'secondary' | 'warn' | 'warm' | 'accent' | 'danger';
}

export interface SimInstance {
  /** 推进仿真（dt 为仿真时间步长，已乘速度倍率） */
  step(dt: number): void;
  paint(c: PaintCtx): void;
  readouts(): Readout[];
  reset(): void;
}

export interface FormulaNote {
  expr: string;
  note?: string;
}

export interface SimDef {
  id: string;
  title: string;
  subject: Subject;
  grade: Grade;
  /** 教材章节归属，用于侧边栏分组 */
  chapter: string;
  tags?: string[];
  /** 一句话说明（目录卡片） */
  blurb: string;
  controls: Control[];
  create(p: Params): SimInstance;
  /** 原理讲解（纯文本，**加粗** 可用） */
  notes?: string;
  formulas?: FormulaNote[];
  /** 可要点：实验步骤 / 课堂提问 */
  tasks?: string[];
  /** 能力来源（便于溯源到上游仓库） */
  source?: string;
  /** 是否隐藏数据面板 */
  hideReadouts?: boolean;
}

export interface StageUIProps {
  p: Params;
  set: (k: string, v: number | string | boolean) => void;
  theme: 'dark' | 'light';
}
export type StageUIComponent = (props: StageUIProps) => any;

export const sl = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  opts: Partial<SliderControl> = {},
): SliderControl => ({ kind: 'slider', key, label, min, max, step, value, ...opts });

export const ch = (
  key: string,
  label: string,
  value: string,
  options: { label: string; value: string }[],
  opts: Partial<ChoiceControl> = {},
): ChoiceControl => ({ kind: 'choice', key, label, value, options, ...opts });

export const tg = (key: string, label: string, value: boolean): ToggleControl => ({
  kind: 'toggle',
  key,
  label,
  value,
});

export const defaults = (def: SimDef): Params => {
  const p: Params = {};
  for (const c of def.controls) p[c.key] = c.value;
  return p;
};

export const num = (p: Params, k: string, fb = 0): number => {
  const v = p[k];
  return typeof v === 'number' ? v : typeof v === 'string' ? Number(v) || fb : fb;
};
export const str = (p: Params, k: string, fb = ''): string => String(p[k] ?? fb);
export const bool = (p: Params, k: string, fb = false): boolean =>
  typeof p[k] === 'boolean' ? (p[k] as boolean) : fb;

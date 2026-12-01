import type { StageUIComponent } from './lib/types';
import { StageUI as balancerUI } from './modules/chemistry/junior/balancer';
import { StageUI as periodicUI } from './modules/chemistry/junior/periodic-table';

/**
 * 少数化学模块用 DOM 交互（配平器 / 周期表 / 摩尔计算器）比画布更合适，
 * 它们的 StageUI 在这里按实验 id 注册；其余实验走统一画布。
 */
export const STAGE_UI: Record<string, StageUIComponent> = {
  'junior-balancer': balancerUI,
  'junior-periodic-table': periodicUI,
};

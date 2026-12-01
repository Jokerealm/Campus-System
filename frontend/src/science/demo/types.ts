/**
 * 「化静为动」演示规格（Demo Spec）
 * 模型只负责"选题型 + 填物理参数"，位置/速度/曲线全部由本地物理内核算，
 * 避免模型直接编造坐标导致"看起来在动，其实不对"。
 */
export type TemplateId =
  | 'spring-rail'
  | 'collision'
  | 'projectile'
  | 'incline'
  | 'shm'
  | 'induction'
  | 'titration'
  | 'generic';

export interface DemoSpec {
  template: TemplateId;
  title: string;
  summary: string;
  /** 模板参数（数值型；缺省由引擎补默认值） */
  params: Record<string, number | string | boolean>;
  /** 阶段标注，时间单位秒 */
  stages?: { t: number; label: string }[];
  note?: string;
}

export const TEMPLATE_DOC: string = `
可用模板（template）与参数（params）如下，只能用这些字段：

1. spring-rail —— 平行双轨 + 两根弹簧 + 中间小球 A + 入射小球 D（弹性碰撞后 A 与 B、C 组成弹簧系统）
   params: { "M": 入射球质量(相对值), "m": A球质量, "ratioB": B/C 质量与 m 的比(默认0.6), "v0": D 初速, "k": 弹簧劲度(默认 260), "L": 弹簧原长即轨道半间距(默认1米) }
   适用：动量+机械能+弹簧的综合多过程题（碰撞 → 弹簧伸长 → 恢复 → 可能再次碰撞）

2. collision —— 一维两体碰撞（可弹性/非弹性）
   params: { "m1": 质量, "v1": 初速, "m2": 质量, "v2": 初速, "e": 恢复系数0~1, "L": 场地半宽(默认6) }

3. projectile —— 平抛 / 斜抛
   params: { "v0": 初速, "angle": 抛射角(度), "h0": 抛出点高度, "g": 重力加速度 }

4. incline —— 斜面（可带摩擦），可选"跨过定滑轮悬挂另一物块"
   params: { "theta": 倾角(度), "mu": 动摩擦因数, "m": 斜面物体质量, "m2": 悬挂物质量(0 表示无), "k2": 悬挂物体质量, "dir": 1 表示沿斜面向上为正 }

5. shm —— 简谐运动（弹簧振子或单摆）
   params: { "kind": 0 弹簧振子 / 1 单摆, "m": 质量, "k": 劲度, "L": 摆长, "A": 振幅(弹簧用 m，单摆用度), "g": 重力加速度 }

6. induction —— 导体棒切割磁感线（有电阻 R、质量 m、磁感应强度 B、导轨间距 L）
   params: { "B": 磁感应强度, "L": 导轨间距, "R": 总电阻, "m": 导体棒质量, "v0": 初速 }

7. titration —— 酸碱滴定（强/弱酸 + 强碱）
   params: { "ca": 待测酸浓度, "va": 待测酸体积(mL), "cb": 标准碱浓度, "weak": 1 表示弱酸(CH3COOH) / 0 表示强酸 }

8. generic —— 没有合适模板时使用：只按阶段文字做"分段推进"示意
   params: { "steps": 阶段数(默认4) }

输出要求：
- 只输出 JSON，不要 Markdown 代码块，不要解释；
- template 必须从上面选一个；
- params 只放需要的数值字段；
- stages 给出 2~5 个关键时刻（秒）与标签，按时间升序；
- title 不超过 18 字，summary 一句话说明"演示什么"。
`.trim();

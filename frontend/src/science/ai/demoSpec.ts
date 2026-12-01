/**
 * 第二阶段的模型调用：把"这道题的过程"编排成一个可渲染的演示规格。
 * 只让模型选题型 + 填参数（沿用解题的推理强度，非流式），物理量由本地引擎算。
 */
import type { Effort } from './deepseek';
import { TEMPLATE_DOC, type DemoSpec, type TemplateId } from '../demo/types';

const VALID: TemplateId[] = ['spring-rail', 'collision', 'projectile', 'incline', 'shm', 'induction', 'titration', 'generic'];

export const FALLBACK_SPEC: DemoSpec = {
  template: 'generic',
  title: '过程示意',
  summary: '这道题暂时没有匹配到专用演示模板，先按阶段推进展示。',
  params: { steps: 4 },
};

function extractJson(raw: string): any | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : raw).trim();
  const tryParse = (s: string) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  const direct = tryParse(body);
  if (direct) return direct;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start >= 0 && end > start) return tryParse(body.slice(start, end + 1));
  return null;
}

function normalize(raw: any): DemoSpec {
  if (!raw || typeof raw !== 'object') return FALLBACK_SPEC;
  const template: TemplateId = VALID.includes(raw.template) ? raw.template : 'generic';
  const params: Record<string, number | string | boolean> = {};
  if (raw.params && typeof raw.params === 'object') {
    for (const [k, v] of Object.entries(raw.params)) {
      if (typeof v === 'number' && Number.isFinite(v)) params[k] = v;
      else if (typeof v === 'boolean') params[k] = v;
      else if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) params[k] = Number(v);
    }
  }
  let stages = Array.isArray(raw.stages)
    ? raw.stages
        .filter((s: any) => s && Number.isFinite(Number(s.t)) && typeof s.label === 'string')
        .slice(0, 6)
        .map((s: any) => ({ t: Number(s.t), label: String(s.label).slice(0, 24) }))
    : undefined;
  // 兼容模型自作主张给出的 steps/visual/duration 结构
  if (!stages && Array.isArray(raw.steps)) {
    let acc = 0;
    stages = raw.steps
      .slice(0, 6)
      .map((s: any) => {
        const cur = acc;
        acc += Math.max(1, Number(s.duration) || 3);
        return { t: cur, label: String(s.description ?? s.visual ?? `第 ${s.id ?? 1} 步`).slice(0, 24) };
      });
  }
  return {
    template,
    title: String(raw.title ?? '').slice(0, 24) || '动态演示',
    summary: String(raw.summary ?? '').slice(0, 80),
    params,
    stages,
    note: raw.note ? String(raw.note).slice(0, 120) : undefined,
  };
}

/** 关键词推断模板 + 参数（模型跑偏或参数缺失时兜底） */
export function inferSpec(text: string): DemoSpec {
  const t = text.replace(/\s+/g, ' ');
  const n = (re: RegExp, fb: number) => {
    const m = t.match(re);
    const v = m ? Number(m[1]) : NaN;
    return Number.isFinite(v) ? v : fb;
  };
  if (/双轨|两平行.{0,8}轨道.{0,100}弹簧|两根弹簧/.test(t)) {
    return {
      template: 'spring-rail',
      title: '双轨弹簧系统',
      summary: '碰撞后 A 与两根弹簧、B/C 一起振动，可看到伸长—恢复的完整过程',
      params: {
        M: n(/\bM\s*[=＝]\s*(\d+(?:\.\d+)?)/, 2),
        m: n(/\bm\s*[=＝]\s*(\d+(?:\.\d+)?)/, 1),
        ratioB: 0.6,
        v0: n(/(?:v0|v₀|初速度|速度)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 6),
      },
      stages: [
        { t: 0, label: 'D 接近 A' },
        { t: 0.7, label: '弹性碰撞瞬间' },
        { t: 1.4, label: '弹簧达到最大伸长' },
        { t: 2.2, label: '弹簧恢复原长' },
      ],
    };
  }
  if (/平抛|斜抛|抛体|抛出/.test(t)) {
    return {
      template: 'projectile',
      title: '抛体运动',
      summary: '水平匀速 + 竖直匀变速，轨迹与速度分解逐帧可见',
      params: { v0: n(/(\d+(?:\.\d+)?)\s*(?:m\/s|米\/秒)/, 20), angle: /平抛/.test(t) ? 0 : n(/(\d+(?:\.\d+)?)\s*°/, 45), h0: n(/(?:高度|高)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 0), g: 9.8 },
    };
  }
  if (/斜面|倾角|倾斜/.test(t)) {
    return {
      template: 'incline',
      title: '斜面与连接体',
      summary: '重力沿斜面分量与摩擦、绳张力的竞争',
      params: { theta: n(/(\d+(?:\.\d+)?)\s*°/, 30), mu: n(/(?:μ|摩擦因数)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 0.2), m: n(/(\d+(?:\.\d+)?)\s*kg/, 2), m2: 0 },
    };
  }
  if (/单摆|弹簧振子|简谐/.test(t)) {
    return {
      template: 'shm',
      title: '简谐运动',
      summary: '位移、速度、加速度的周期变化',
      params: { kind: /单摆/.test(t) ? 1 : 0, m: 1, k: 40, L: 1, A: /单摆/.test(t) ? 20 : 0.25, g: 9.8 },
    };
  }
  if (/切割磁感线|感应电动势|导体棒/.test(t)) {
    return {
      template: 'induction',
      title: '导体棒切割磁感线',
      summary: '速度按指数衰减，动能转化为焦耳热',
      params: { B: n(/(?:B)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 0.5), L: n(/(?:L)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 0.6), R: n(/(?:R)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 0.8), m: n(/(\d+(?:\.\d+)?)\s*kg/, 0.2), v0: n(/(?:v0|v₀)\s*[=＝]?\s*(\d+(?:\.\d+)?)/, 4) },
    };
  }
  if (/滴定|NaOH|盐酸|醋酸/.test(t)) {
    return {
      template: 'titration',
      title: '酸碱中和滴定',
      summary: 'pH 随滴加体积变化，突跃区间与指示剂变色',
      params: { ca: 0.1, va: 20, cb: 0.1, weak: /醋酸|弱酸|CH3COOH/i.test(t) ? 1 : 0 },
    };
  }
  if (/碰撞|动量守恒/.test(t)) {
    return {
      template: 'collision',
      title: '一维碰撞',
      summary: '碰撞前后速度与动量、动能的变化',
      params: { m1: 1, v1: 3, m2: 1, v2: 0, e: /完全非弹性/.test(t) ? 0 : 1 },
    };
  }
  return FALLBACK_SPEC;
}
export async function requestDemoSpec(opts: {
  question: string;
  answer: string;
  model?: string;
  effort?: Effort;
  signal?: AbortSignal;
}): Promise<DemoSpec> {
  const q = opts.question.trim().slice(0, 1600) || '（图片题，题干见解答）';
  const a = opts.answer.trim().slice(0, 3200);
  const prompt = [
    '把下面这道题的"过程"编排成一个 JSON 演示规格。',
    '',
    '只允许 5 个顶层字段，多一个都不行：',
    '{"template": "...", "title": "...", "summary": "...", "params": {...}, "stages": [{"t": 0, "label": "..."}]}',
    '禁止输出 steps / visual / duration / equations / description 等其它字段。',
    '',
    'template 只能取：spring-rail | collision | projectile | incline | shm | induction | titration | generic',
    '',
    '示例（平抛题）：',
    '{"template":"projectile","title":"平抛落地","summary":"水平匀速+竖直匀加速，轨迹与速度分解逐帧可见","params":{"v0":20,"angle":0,"h0":45,"g":10},"stages":[{"t":0,"label":"飞出"},{"t":1.5,"label":"接近落地"},{"t":3.0,"label":"落地"}]}',
    '',
    '判断规则：弹簧/双轨/多阶段碰撞 → spring-rail；一般碰撞 → collision；抛体 → projectile；',
    '斜面/连接体 → incline；单摆或弹簧振子 → shm；导体棒切割磁感线 → induction；滴定 → titration；',
    '纯计算无过程 → generic（params 用 {"steps":3}）。',
    '',
    '【题目】',
    q,
    '',
    '【解答节选】',
    a,
    '',
    '【参数规范】',
    TEMPLATE_DOC,
    '',
    '参数必须取自题目（质量/初速/角度/劲度/电阻等）。只输出 JSON 对象本身。',
  ].join('\n');

  const res = await fetch('/api/tutor/solve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: opts.signal,
    body: JSON.stringify({
      messages: [
        { role: 'system', content: '你是教学动画编排器，输出严格 JSON，不要任何解释文字。' },
        { role: 'user', content: prompt },
      ],
      model: opts.model || 'deepseek-flash',
      reasoning_effort: opts.effort || 'high',
      thinking: { type: 'enabled' },
      stream: false,
      max_tokens: 8192,
      temperature: 0.1,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content ?? '';
  const parsed = extractJson(raw);
  if (!parsed) throw new Error('模型没有返回可解析的演示规格');
  const modelSpec = normalize(parsed);
  const inferred = inferSpec(opts.question + '\n' + opts.answer);
  // 模型给了专用模板就用它（缺的参数用关键词推断补），否则用推断结果
  if (modelSpec.template !== 'generic') {
    return { ...modelSpec, params: { ...inferred.params, ...modelSpec.params }, stages: modelSpec.stages ?? inferred.stages };
  }
  return {
    ...inferred,
    title: modelSpec.title !== '动态演示' ? modelSpec.title : inferred.title,
    summary: modelSpec.summary || inferred.summary,
    stages: modelSpec.stages ?? inferred.stages,
  };
}

/**
 * 题目帮帮我 · 前端调用层
 * - 优先走同源代理 /api/tutor/solve（服务端持有 Key，支持图片与流式）
 * - 代理不可用时回退本地规则引擎（离线也能分步给结论）
 */
import { solveLocal, type Solution } from './solver';

export type Effort = 'low' | 'medium' | 'high' | 'max';

export interface AskImage {
  name: string;
  /** data:image/...;base64,... */
  dataUrl: string;
}

export interface AskOptions {
  text: string;
  images?: AskImage[];
  model?: string;
  effort?: Effort;
  signal?: AbortSignal;
  onReasoning?: (delta: string) => void;
  onContent?: (delta: string) => void;
}

export interface AskResult {
  content: string;
  reasoning: string;
  engine: 'llm' | 'local';
  model?: string;
  error?: string;
}

export interface TutorHealth {
  ok: boolean;
  hasKey: boolean;
  model: string;
  models: string[];
  vision?: boolean;
}

const SYSTEM = `你是中学物理/化学助教，面向初高中学生。解题要求：

1. 先判断题型与所考查的模型（力学/电磁学/光学/热学/近代/化学），用一句话点明。
2. 分步推导：每一步写清「依据的定律或公式」→「代入」→「得到结果」，公式用行内 $...$ 或独立成行。
3. 关键中间量要用数值算出来，单位必须写；物理取 g=9.8 m/s²（或题中给的值），化学用教材相对原子质量。
4. 多过程问题（碰撞/弹簧/多阶段运动/电路切换）要**分段**处理，写清每段的守恒量或运动规律，并给出临界条件。
5. 结尾给「答案汇总」：把 (1)(2)(3) 的结果逐条列出；若题目信息不足，明确指出缺少什么，不要编造。
6. 如果题目能用仿真验证，在最后单独一行输出：`+"`推荐实验：<实验名>`"+`（实验名从下面目录里挑一个最相关的，没有就不要写）。
7. 用中文，条理清楚，不要客套话。

可推荐的实验（格式：id｜名称｜学科·年级｜章节）：
{{CATALOG}}`;

export async function health(): Promise<TutorHealth | null> {
  try {
    const r = await fetch('/api/tutor/health', { signal: AbortSignal.timeout(2500) });
    if (!r.ok) return null;
    return (await r.json()) as TutorHealth;
  } catch {
    return null;
  }
}

function buildContent(opts: AskOptions) {
  const parts: any[] = [];
  if (opts.text.trim()) parts.push({ type: 'text', text: opts.text.trim() });
  for (const img of opts.images ?? []) {
    parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
  }
  if (!parts.length) parts.push({ type: 'text', text: '（请解题）' });
  return parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts;
}

export async function ask(opts: AskOptions, catalog: string): Promise<AskResult> {
  const messages = [
    { role: 'system', content: SYSTEM.replace('{{CATALOG}}', catalog) },
    { role: 'user', content: buildContent(opts) },
  ];

  try {
    const res = await fetch('/api/tutor/solve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: opts.signal,
      body: JSON.stringify({
        messages,
        model: opts.model || 'deepseek-flash',
        reasoning_effort: opts.effort || 'high',
        thinking: { type: 'enabled' },
        stream: true,
        max_tokens: 32000,
      }),
    });

    if (!res.ok || !res.body) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        msg = j.message || j.error || msg;
      } catch {
        /* noop */
      }
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let content = '';
    let reasoning = '';
    let model = opts.model || 'deepseek-flash';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const s = line.trim();
        if (!s.startsWith('data:')) continue;
        const data = s.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const j = JSON.parse(data);
          model = j.model || model;
          const d = j.choices?.[0]?.delta ?? {};
          const r = d.reasoning_content ?? d.reasoning;
          if (typeof r === 'string' && r) {
            reasoning += r;
            opts.onReasoning?.(r);
          }
          if (typeof d.content === 'string' && d.content) {
            content += d.content;
            opts.onContent?.(d.content);
          }
        } catch {
          /* 跳过坏帧 */
        }
      }
    }

    if (!content.trim()) {
      // 只返回了思考内容（被截断）时，把思考当成答案给出来，避免空白
      content = reasoning.trim() ? reasoning : '';
    }
    if (!content.trim()) throw new Error('模型没有返回内容');
    return { content, reasoning, engine: 'llm', model };
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    const local = localAnswer(opts.text, Boolean(opts.images?.length));
    return { ...local, engine: 'local', error: String(e?.message || e) };
  }
}

function localAnswer(text: string, hasImage: boolean): Pick<AskResult, 'content' | 'reasoning'> {
  if (hasImage && !text.trim()) {
    return {
      reasoning: '',
      content:
        '本地引擎读不了图片（大模型通道当前不可用）。\n\n' +
        '请把题目**文字**贴进来，或检查 `/api/tutor/health` 是否返回 `hasKey: true`。\n' +
        '文字题我可以直接分步算：例如「物体以 20 m/s 平抛，落差 45 m，求落地时间与射程」。',
    };
  }
  const sol: Solution = solveLocal(text);
  const lines: string[] = [];
  lines.push(`**${sol.kind}**（本地规则引擎）`);
  if (sol.givens.length) {
    lines.push('', '**已知量**');
    sol.givens.forEach((g) => lines.push(`- ${g.label}：${g.value}`));
  }
  sol.steps.forEach((s) => {
    lines.push('', `**${s.title}**  ${s.detail}`);
    if (s.formula) lines.push(`\`${s.formula}\``);
  });
  lines.push('', `**结论**：${sol.answer}`);
  if (sol.formulas.length) lines.push('', `公式：${sol.formulas.join('；')}`);
  if (sol.related) lines.push('', `推荐实验：${sol.related.title}`);
  return { reasoning: '', content: lines.join('\n') };
}

/** 把图片压缩到最长边 1280、JPEG 0.82，控制 token 与请求体大小 */
export async function fileToImage(file: File): Promise<AskImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('图片解码失败'));
      i.src = dataUrl;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale >= 1 && file.size < 900 * 1024) return { name: file.name, dataUrl };
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { name: file.name, dataUrl: c.toDataURL('image/jpeg', 0.82) };
  } catch {
    return { name: file.name, dataUrl };
  }
}

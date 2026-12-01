export interface LessonVideo {
  id: string;
  topic: string;
  title: string;
  problem: string;
  source: string;
  poster: string;
  captions: string;
  durationSeconds: number;
  topicTerms: string[];
  steps: string[];
}

export const LESSON_VIDEOS: LessonVideo[] = [
  {
    id: "triangle-range", topic: "三角形三边关系", title: "第三边能取哪些整数？",
    problem: "三角形的两边分别长 3 cm 和 4 cm。第三边的长度是整数厘米，它能取哪些值？",
    source: "/lesson-videos/triangle-range.mp4", poster: "/lesson-videos/triangle-range.webp",
    captions: "/lesson-videos/triangle-range.vtt", durationSeconds: 49,
    topicTerms: ["三角形三边关系", "三角形的三边关系", "三边不等式", "triangle_side_relation", "第三边的取值范围", "第三边的长度范围", "第三边能取", "第三边可以取"],
    steps: ["设第三边长为 $x\\,\\mathrm{cm}$。任意两边之和大于第三边。", "由 $3+4>x$ 得 $x<7$；由 $3+x>4$ 得 $x>1$。",
      "同时满足 $1<x<7$ 的整数是 2、3、4、5、6。端点 1 和 7 都使三点共线，不能取。"],
  },
  {
    id: "linear-two-points", topic: "一次函数解析式", title: "由两点确定一次函数",
    problem: "一次函数的图像经过 A(1, 3) 和 B(3, 7)，求这个一次函数的解析式。",
    source: "/lesson-videos/linear-two-points.mp4", poster: "/lesson-videos/linear-two-points.webp",
    captions: "/lesson-videos/linear-two-points.vtt", durationSeconds: 45,
    topicTerms: ["一次函数解析式", "一次函数的解析式", "一次函数的图像经过", "一次函数的图象经过", "待定系数法求一次函数", "一次函数的斜率", "两点求直线", "两点确定一次函数", "kp_math_8_function_linear"],
    steps: ["设 $y=kx+b$。从 A 到 B，横坐标增加 2，纵坐标增加 4。", "斜率 $k=\\frac{7-3}{3-1}=2$。代入点 A 得 $3=2\\times1+b$，所以 $b=1$。",
      "解析式为 $y=2x+1$。代入 $x=3$，得到 $y=7$，与 B 点一致。"],
  },
  {
    id: "horizontal-projectile", topic: "平抛运动", title: "平抛的时间、射程与末速度",
    problem: "质量 m=0.5 kg 的小球以 v₀=10 m/s 水平抛出，抛出点高 h=20 m，求落地时间、水平射程与落地速度（g=10 m/s²）。",
    source: "/lesson-videos/horizontal-projectile.mp4", poster: "/lesson-videos/horizontal-projectile.webp",
    captions: "/lesson-videos/horizontal-projectile.vtt", durationSeconds: 56,
    topicTerms: ["平抛", "水平抛出", "水平方向抛出", "水平射程"],
    steps: ["忽略空气阻力。竖直初速度为 0，由 $h=\\frac{gt^2}{2}$ 得 $t=\\sqrt{\\frac{2\\times20}{10}}=2\\,\\mathrm{s}$。",
      "水平方向匀速运动。射程 $x=v_0t=10\\times2=20\\,\\mathrm{m}$。",
      "落地时水平分速度为 $10\\,\\mathrm{m/s}$，竖直分速度向下，大小为 $gt=20\\,\\mathrm{m/s}$。合速度大小 $v=\\sqrt{10^2+20^2}=10\\sqrt{5}\\,\\mathrm{m/s}$，方向与水平方向成约 $63.4^\\circ$ 向下。"],
  },
];

function normalize(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "").replace(/[。?？!！]+$/, "").toLowerCase();
}

export function matchLessonVideo(problem: string, topic = "", lessons: readonly LessonVideo[] = LESSON_VIDEOS) {
  const question = normalize(problem);
  const exact = lessons.find(item => question && question === normalize(item.problem));
  if (exact) return { lesson: exact, exact: true };
  const topicText = normalize(topic);
  const hasTerm = (item: LessonVideo, text: string) => item.topicTerms.some(term => text.includes(normalize(term)));
  const related = lessons.find(item => hasTerm(item, topicText)) || lessons.find(item => hasTerm(item, question));
  return related ? { lesson: related, exact: false } : null;
}

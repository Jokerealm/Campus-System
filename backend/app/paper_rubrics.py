"""Teacher-facing scoring suggestions for the items in a saved paper."""
import json
import re
from decimal import Decimal
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def _criteria():
    # Each row is [relative weight, assessable outcome], never an absolute score.
    return json.loads(Path(__file__).with_name("paper_rubrics.json").read_text(encoding="utf-8"))


def _allocate(rows, cents):
    # A 0.01-point question cannot have two positive, cent-precise awards.
    # Group adjacent criteria rather than dropping an outcome or printing zeroes.
    while len(rows) > cents:
        left, right = rows[-2:]
        rows[-2:] = [(left[0] + right[0], left[1] + "，并" + right[1])]
    total = sum(w for w, _ in rows)
    # Whole-point papers should be easy to mark by hand. Retain fractional
    # precision for custom maxima and small questions with many outcomes.
    unit = 100 if cents % 100 == 0 and cents >= 100 * len(rows) else 1
    units = cents // unit
    shares = [divmod(w * units, total) for w, _ in rows]
    awards = [whole for whole, _ in shares]
    order = sorted(range(len(rows)), key=lambda i: -shares[i][1])
    for i in order[:units - sum(awards)]:
        awards[i] += 1
    # For tiny scores, the largest remainder method may round a small share to zero.
    for i, value in enumerate(awards):
        if not value:
            largest = max(range(len(rows)), key=awards.__getitem__)
            awards[largest] -= 1
            awards[i] = 1
    return [{"text": text, "points": award * unit / 100} for (_, text), award in zip(rows, awards)]


def rubric(q: dict) -> list[dict]:
    """Scale the actual question's marking points to the saved maximum."""
    if marking := q.get("marking"):
        return marking["criteria"]
    cents = Decimal(str(q["points"])) * 100
    if not cents.is_finite() or not 1 <= cents <= 10000 or cents != cents.to_integral_value():
        raise ValueError("每题分值须为 0.01 至 100 分，最多两位小数")
    answer = q["answer"].strip()
    if q.get("options"):
        if "、" in answer:
            text = f"选全 {answer} 得满分。漏选、错选、多选或未选均不得分。"
        else:
            text = f"只选 {answer} 得满分。错选、多选或未选均不得分。"
        rows = [(1, text)]
    elif criteria := _criteria().get(q.get("id")):
        rows = list(criteria)
    elif q["question_type"] == "填空题":
        rows = [(1, "正确填写“" + answer.strip("。") + "”或等价答案")]
    else:
        # Saved legacy questions can come from a retired course. Never require
        # the current question bank to open or export a historical snapshot.
        rows = [(1, f"结合{q.get('topic') or '题意'}说明依据和过程"),
                (1, "结论与参考答案一致或等价，表述准确")]
    return _allocate(rows, int(cents))


# Original lessons sometimes include fixed scoring advice in free text. Keep
# times, percentages, numerical results and solution steps when scores change.
_MARK = r"(?<!\d)(?<!时 )(?<!时)\d+(?:\.\d+)?\s*分(?![钟别子数点半之\d])"
_PARENTHESES = re.compile(r"（\s*(?:各\s*)?" + _MARK + r"\s*）")
_SCORE_SENTENCE = re.compile(_MARK + r"(?=[，。；、\s]|$)")

# In these items the bank's analysis consists entirely of marking guidance.
# Replace that guidance with a short explanation independent of the maximum.
_EXPLANATIONS = {
    "junior-chinese-reading-02": "记录的是上午九点停放的车，不同时间可能有车进出。改写时应保留观测时点和统计对象。",
    "junior-chinese-reading-03": "收信人要能据此安排出发和准备材料，需把“照常”“那边”等含混说法换成具体信息。",
    "junior-chinese-context-03": "“留一隙”和“尽塞”提示老人正在修整篱笆。“吾助”指来捉鼠的猫，留缺口正是为了让它通行。",
    "junior-english-04": "新同学可能还不认识邀请人。除见面时间和地点外，还可用衣服颜色或随身物品帮助对方辨认。",
    "junior-english-reading-01": "“won’t be back until”表明持钥匙的人周一上午才回来。“before lunch”是取餐盒的期限。",
    "junior-english-reading-03": "先用 closed for repairs 解释计划变动，再给出新的开放时间。最后用问句确认对方能否赴约。",
    "junior-civics-demo-03": "增加同一种问卷的份数仍会遗漏不能用手机的人。新增渠道应方便这部分同学参与，处理结果也要能查到。",
    "junior-civics-reading-03": "球场人少时，场外整理器材的人也会依赖白线来判断安全距离。提醒应指明现场风险和可执行的动作。",
    "junior-history-reading-02": "招生启事能证明学校允许谁报名。核实谁实际就读还需将入学记录和身份资料对应起来。",
    "junior-geography-reading-03": "平均坡度可用高度差除以水平距离比较。两路都升高200米，水平距离减半时平均坡度加倍。",
    "senior-chinese-reading-01": "延长开放时间也可能增加进馆人次，重复到访又会重复计数。判断长期习惯需要跟踪同一批读者。",
    "senior-chinese-reading-02": "铜铃先被收存，后来又被交给女儿。这一转折让读者从怀旧中看出父亲对新桥上行人安全的关心。",
    "senior-chinese-context-02": "“何当”把视线引向将来，“却话”又从相聚之时回看今夜。同一场雨使眼前的离愁与重逢的期盼相连。",
    "senior-english-03": "邮件应交代谁带队、在哪里会合，并说明参观点的特色和价值。",
    "senior-civics-reading-01": "行人和乙店顾客也能避雨，这部分收益没有完全回到出资者手中。分担办法可从受益范围入手。",
    "senior-civics-reading-02": "规则允许从过半数票推出复议。只要还有其他进入复议的途径，便不能从复议反推票数。",
    "senior-civics-reading-03": "效果图没有呈现噪声和通行条件。先公开这些信息，再协商方案并记录取舍理由，方便事后核查。",
    "senior-civics-reading-04": "织工的指导把原有工艺带进新产品。对照新旧工序，才能判断哪些技艺得以延续、哪些需要进一步保护。",
    "senior-civics-context-05": "“只有……才……”表示取得资格必须通过两项审核。缺少任一项就能排除资格，通过两项仍可能有其他条件。",
    "senior-history-04": "论证城市空间变化，要解释铁路带来的客货流如何影响商铺或仓库的选址，并限定结论的适用条件。",
    "senior-history-demo-02": "郡、县体现行政层级。中央能任免主要官员，因而可以通过人事安排影响地方治理。",
    "senior-history-extension-02": "铁路开通和发行量上涨有先后关系。加入同期条件相近但尚未通车的地区，有助于判断其他共同变化的影响。",
    "senior-history-reading-01": "运费和用时都有前后记录。解释店铺增长还要考察购买力等因素，可对照同期其他市镇的变化。",
    "senior-history-reading-02": "每班产量和单位工时能互证效率变化，日记还涉及疲劳感。不同记录的观察对象限制了结论的适用范围。",
    "senior-history-context-02": "姓名和笔迹都可能暴露身份。遮封姓名后仍看得到原笔迹，另行誊录可减少这一线索。",
    "senior-history-context-05": "总额增长得更快，所以制成品货值上升而比重下降。价格变化也会改变货值，推算数量还需价格等资料。",
    "senior-geography-demo-03": "全区年游客数无法直接衡量繁殖期核心区受到的干扰。还要记录水位等可能影响鸟巢数量的因素。",
    "senior-geography-reading-01": "雨前土壤接近饱和时，能继续容纳的水较少。更多雨水可能沿地表较快汇入河道，使洪峰增大并提前。",
    "senior-geography-reading-02": "生奶比成品对时间更敏感。应先核实低温收奶能否按时完成，再比较两个厂址的配送成本。",
    "senior-geography-reading-04": "裸地增加可能加剧冲刷，降雨强度变化也会影响泥沙浓度。可在相似降雨条件下比较不同地表覆盖的坡面。",
}


def answer_notes(q):
    if marking := q.get("marking"):
        return marking["answer"], marking["analysis"]
    answer = re.sub(r"评分(?:要点|建议)：[^。]*。", "", q["answer"]).strip()
    analysis = _PARENTHESES.sub("", q["analysis"])
    analysis = re.sub(r"Award \d+ points?\b[^.]*\.\s*", "", analysis)
    parts = re.findall(r"[^。；]+[。；]?", analysis)
    kept = []
    for part in parts:
        if not _SCORE_SENTENCE.search(part):
            kept.append(part)
    note = "".join(kept).strip()
    if note.endswith("；"):
        note = note[:-1] + "。"
    if not note:
        note = _EXPLANATIONS.get(q.get("id"))
    if not note:
        note = "按题意核对各项任务是否完成，符合要求的其他表达同样认可。" if q["question_type"] in {
            "写作题", "续写题", "口语任务"} else "按上列要点分别判分，语义等同或方法合理的作答同样认可。"
    return answer, note

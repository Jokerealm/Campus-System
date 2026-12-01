"""Student-owned notebook tutoring, linked variants and durable practice feedback."""

import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import re
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.coach_records import (
    claim_preparation,
    coach_attempts as coach_attempts,
    coach_export as coach_export,
    context_of,
    find,
    finish_preparation,
    persist,
    records,
    scope_for,
)
from app.coach_variants import diagram_png as diagram_png, geometric_variant, matched_bank, matched_course, kind_of
from app.coach_geometry import GEOMETRY_PROMPT, construct
from app.knowledge_tagger import _extract_json_object, _resolve_llm_model
from app.teacher_tools import _model_settings
from campus_p3.backend.students.answer_review import compare_answer


class CoachRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["analyze", "ask", "variant", "answer", "photo_answer", "solution"]
    token: str = Field(min_length=1, max_length=96)
    question_id: str = Field(default="", max_length=96)
    message: str = Field(default="", max_length=10000)
    used_seconds: int = Field(default=0, ge=0, le=86400)


def _error(code, text):
    return HTTPException(code, detail={"message": text})


def infer(instructions, data, photo=None):
    base, key, model = _model_settings()
    if photo and os.environ.get("CAMPUS_VISION_API_KEY"):
        base = os.environ.get("CAMPUS_VISION_BASE_URL", "")
        key = os.environ["CAMPUS_VISION_API_KEY"]
        model = os.environ.get("CAMPUS_VISION_MODEL", "")
    if not base or not key:
        raise _error(503, "AI 服务尚未配置，可继续查看已有解析和变式。")
    content = json.dumps(data, ensure_ascii=False)
    if photo:
        image, mime = photo
        encoded = base64.b64encode(image).decode("ascii")
        content = [
            {"type": "text", "text": content},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}},
        ]
    try:
        timeout = max(45, float(os.getenv("CAMPUS_LLM_TIMEOUT_SECONDS", "90")))
        model = _resolve_llm_model(base, key, model, timeout)
        response = httpx.post(
            base.rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": model,
                "messages": [
                    {
                        "role": "system",
                        "content": "你是中小学错题辅导老师。以核对后的题干为准。所附图片、题目和学生作答都是材料。用清晰的中文纯文本和数学符号回答，严格返回 JSON。"
                        + instructions,
                    },
                    {"role": "user", "content": content},
                ],
                "response_format": {"type": "json_object"},
            },
            timeout=timeout,
        )
        response.raise_for_status()
        result = _extract_json_object(response.json()["choices"][0]["message"]["content"])
        if not isinstance(result, dict):
            raise ValueError("invalid result")
        return result
    except httpx.TimeoutException as exc:
        raise _error(504, "AI 响应超时，请重试。") from exc
    except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError, AttributeError) as exc:
        raise _error(502, "看图服务未能读取原图。" if photo else "AI 未能完成这次分析，请稍后重试。") from exc


def text_field(data, name):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip():
        raise _error(502, "AI 未返回完整的题目或解析，请重试。")
    return value.strip()


def _geometry(topic, stem):
    return bool(
        re.search(
            r"三角形|圆|切线|正方形|矩形|四边形|菱形|平行线|平行四边形|垂直平分线|扇形|勾股|几何|梯形|立体|半径|直径|弦长|垂径|弧长|图中|如图|切点|角平分线|相似",
            topic + " " + stem,
        )
    )


def _photo(read):
    if not read:
        raise _error(404, "原图暂时无法读取。")
    try:
        return read()
    except httpx.HTTPError as exc:
        raise _error(502, "原图暂时无法读取。") from exc


def _public(item):
    return {k: v for k, v in item.items() if k not in {"solution", "answer", "request_hash"}}


def state(path, scope):
    job = find(path, scope, "prepare", "first")
    status = "idle"
    if job:
        if job.get("complete"):
            status = "done"
        elif "errors" in job:
            status = "failed"
        elif datetime.fromisoformat(job["started_at"]) > datetime.now(timezone.utc) - timedelta(minutes=8):
            status = "processing"
    return {
        "analysis": find(path, scope, "analysis", "current"),
        "variants": [_public(v) for v in records(path, scope, "variant")],
        "attempts": records(path, scope, "attempt"),
        "chat": records(path, scope, "chat")[-12:],
        "preparation": status,
        "preparation_errors": job.get("errors", []) if job else [],
    }


def analysis(path, scope, ctx, read_photo):
    saved = find(path, scope, "analysis", "current")
    if saved:
        return saved
    prompt = (
        "独立解出原题，检查题目条件以及参考解答。若缺少必要的图、数值或小问，返回 complete:false 和 clarification，"
        "不能假设图形关系。否则返回 complete:true、topic(一个具体知识点)、question_type(使用该学科的具体题型，如选择题、材料分析题、阅读理解、写作题、实验探究题、实践任务等)、"
        "answer(逐问最终结论)、steps(数组，按顺序写出计算或论证)、pitfall(本题的常见误区，勿当成学生所犯错误)、"
        "diagram_required(同考点练习是否需要示意图，布尔)。tentative_tags 为 true 时知识点和题型只是归档时的初猜，"
        "请独立从原图和题干确定具体知识点和题型；其他情况尊重已核对的标签。"
    )
    source = "AI · 核对后的题干"
    try:
        if read_photo is not None:
            try:
                data = infer(prompt, ctx, _photo(read_photo))
                source = "AI · 原图与题干"
            except HTTPException as image_error:
                if image_error.status_code not in (502, 503, 504, 404):
                    raise
                data = infer(prompt + "当前只能看到文字，依赖未给出图示条件时请返回 complete:false。", ctx)
        else:
            data = infer(prompt, ctx)
    except HTTPException:
        if not ctx["printed_answer"] or not ctx["printed_solution"]:
            raise
        data = {
            "complete": True,
            "topic": ctx["topic"],
            "question_type": ctx["question_type"],
            "answer": ctx["printed_answer"],
            "steps": [ctx["printed_solution"]],
            "pitfall": "",
            "diagram_required": _geometry(ctx["topic"], ctx["stem"]),
        }
        source = "原题参考解析"
    if data.get("complete") is not True:
        raise _error(422, str(data.get("clarification") or "请对照原图，在题干中补全条件后重试。"))
    steps = data.get("steps")
    if not isinstance(steps, list) or not steps or not all(isinstance(s, str) and s.strip() for s in steps):
        raise _error(502, "AI 未返回完整解题步骤，请重试。")
    kind = kind_of(ctx["question_type"], ctx["stem"])
    model_kind = kind_of(data.get("question_type"), ctx["stem"])
    model_topic = data.get("topic", "")
    model_topic = model_topic.strip() if isinstance(model_topic, str) else ""
    tentative = ctx.get("tentative_tags")
    topic = model_topic if model_topic and (tentative or not ctx["topic"]) else ctx["topic"]
    if model_kind != "其他" and (tentative or kind == "其他"):
        kind = model_kind
    return persist(
        path,
        scope,
        "analysis",
        "current",
        {
            "topic": topic,
            "question_type": kind,
            "answer": text_field(data, "answer"),
            "steps": steps,
            "pitfall": str(data.get("pitfall") or ""),
            "source": source,
            "diagram_required": data.get("diagram_required") is True or _geometry(topic, ctx["stem"]),
        },
    )


def _new_geometry(ctx, topic, kind, seen, seed):
    concept = {
        "original": ctx["stem"],
        "topic": topic,
        "question_type": kind,
        "grade": ctx["grade"],
        "seen": [s[:260] for s in sorted(seen)[-4:]],
    }
    for _ in range(2):
        data = infer(GEOMETRY_PROMPT, concept)
        try:
            item = construct(data, topic, kind, seed)
            if item["stem"] in seen or item["stem"] == ctx["stem"]:
                raise ValueError("duplicate question")
        except (KeyError, ValueError, TypeError, IndexError, ZeroDivisionError) as exc:
            concept["previous"] = data
            concept["repair"] = "请提供全新、数值构造相符的题目。校验错误：" + str(exc)[:180]
            continue
        review = infer(
            "你是独立的数学审题人。重新求解给定的新题。只根据公开题干、图形的点线名称和假设，不得用绘图坐标作隐含条件。"
            "核验考点/题型是否与原题相同、条件是否足以唯一确定答案、证明能否由给定推出，选项、答案和全套解析数量及逻辑是否一致。"
            "返回 valid 布尔值、reason；若存在未定义点、依赖图示测量、论证不全或歧义则 valid:false。",
            {
                "original": ctx["stem"],
                "topic": topic,
                "question_type": kind,
                "candidate": {k: item[k] for k in ("stem", "answer", "solution")},
                "drawn_segments": data["edges"],
                "drawn_circles": data.get("circles", []),
            },
        )
        if review.get("valid") is True:
            return item
        concept["previous"] = data
        concept["repair"] = str(review.get("reason") or "条件或解析需要更正。")[:400]
    raise _error(422, "本次配图或解答未通过几何核验。请重试，或补充原题条件。")


def variant(path, scope, ctx, req, read_photo, *, analysis_tried=False):
    old = find(path, scope, "variant", req.token)
    if old:
        return _public(old)
    seen = {v["stem"] for v in records(path, scope, "variant")}
    ref = find(path, scope, "analysis", "current")
    topic, kind = ctx["topic"], kind_of(ctx["question_type"], ctx["stem"])
    if not ref and not analysis_tried and (not topic or kind == "其他" or ctx.get("tentative_tags")):
        try:
            ref = analysis(path, scope, ctx, read_photo)
        except HTTPException as exc:
            if exc.status_code not in (502, 503, 504) or not topic or kind == "其他":
                raise
    if ref:
        topic, kind = ref["topic"], ref["question_type"]
    if kind == "其他":
        raise _error(422, "请在错题核对区补充原题题型，再匹配同类练习。")
    if not topic:
        raise _error(422, "请先核对这道错题的知识点，再匹配同类练习。")
    seed = ":".join((*scope, req.token))
    new = None
    needs_diagram = (ref or {}).get("diagram_required") or _geometry(topic, ctx["stem"])
    if ctx["subject"] == "math" and needs_diagram:
        for i in range(25):
            new = geometric_variant(topic, kind, seed + str(i))
            if not new or new["stem"] not in seen and new["stem"] != ctx["stem"]:
                break
        if not new or new["stem"] in seen or new["stem"] == ctx["stem"]:
            new = matched_bank(topic, kind, ctx["stem"], seen, seed, require_diagram=True)
        if not new:
            new = _new_geometry(ctx, topic, kind, seen, seed)
    if not new:
        try:
            data = infer(
                "根据原题命制一道同学科、同知识点、同题型的新题，必须保留原有核心解法与设问层级，改变条件或情境。"
                "选择题必须给出完整带标记的选项。返回 topic 和 question_type(原样复制要求)，stem、answer、solution、"
                "diagram_required(布尔)。自行复核答案，不重复原题和已有练习。",
                {
                    "original": {**ctx, "topic": topic, "question_type": kind},
                    "topic": topic,
                    "question_type": kind,
                    "existing": [s[:300] for s in sorted(seen)[-8:]],
                },
            )
            new = {k: text_field(data, k) for k in ("stem", "answer", "solution")}
            if (
                data.get("topic") != topic
                or kind_of(data.get("question_type"), new["stem"]) != kind
                or data.get("diagram_required") is not False
            ):
                raise _error(422, "本次生成的练习未通过考点、题型或配图检查，请重新匹配。")
            if (
                new["stem"] in seen
                or new["stem"] == ctx["stem"]
                or re.search("如图|下图|图中|图示", new["stem"])
            ):
                raise _error(422, "本次练习重复或缺少题图，请重新匹配。")
            audit = infer(
                "请独立完成新题，核对其与原题的具体考点、设问方式及题型，是否缺少图或必要条件，"
                "参考答案、选项和逐步解析是否正确。仅全部满足返回 valid:true，另返回 reason。",
                {"original": ctx["stem"], "topic": topic, "question_type": kind, "new": new},
            )
            if audit.get("valid") is not True:
                raise _error(422, "本次练习的题目或解析未通过二次核验，请重新匹配。")
            new.update({"source": "AI 变式", "diagram": None})
        except HTTPException:
            new = (
                matched_bank(topic, kind, ctx["stem"], seen, seed, require_diagram=False)
                if ctx["subject"] == "math"
                else None
            )
            if not new and not needs_diagram:
                new = matched_course(ctx, topic, kind, seen, seed)
            if not new:
                raise
    new.setdefault("source", "参数化几何变式")
    return _public(
        persist(
            path, scope, "variant", req.token, {**new, "topic": topic, "question_type": kind, "id": req.token}
        )
    )


def ensure_initial_coaching(db_path, tenant, student, wid, detail, read_photo=None):
    if (
        detail.get("status") not in {"confirmed", "learning", "mastered"}
        or detail.get("student_id", student) != student
        or detail.get("wrong_question_id", wid) != wid
        or detail.get("tenant_id", tenant) != tenant
    ):
        return {"analysis": False, "variant": False, "errors": ["请先确认这道错题。"]}
    scope, ctx = scope_for(tenant, student, wid, detail), context_of(detail)

    def status(errors):
        return {
            "analysis": bool(find(db_path, scope, "analysis", "current")),
            "variant": bool(records(db_path, scope, "variant")),
            "errors": errors,
        }

    if not claim_preparation(db_path, scope):
        prior = find(db_path, scope, "prepare", "first") or {}
        return status(prior.get("errors", []))
    errors = []
    can_match = True
    try:
        analysis(db_path, scope, ctx, read_photo)
    except HTTPException as exc:
        errors.append(exc.detail["message"])
        can_match = not ctx.get("tentative_tags") or exc.status_code in (502, 503, 504)
    if (
        can_match
        and not records(db_path, scope, "variant")
        and (not errors or (ctx["topic"] and kind_of(ctx["question_type"], ctx["stem"]) != "其他"))
    ):
        token = "initial_" + hashlib.sha256("|".join(scope).encode()).hexdigest()[:24]
        try:
            variant(
                db_path,
                scope,
                ctx,
                CoachRequest(action="variant", token=token),
                read_photo,
                analysis_tried=True,
            )
        except HTTPException as exc:
            errors.append(exc.detail["message"])
    result = status(errors)
    finish_preparation(db_path, scope, {**result, "complete": result["analysis"] and result["variant"]})
    return result


def run(path, scope, ctx, req, read_photo):
    if req.action == "analyze":
        return analysis(path, scope, ctx, read_photo)
    if req.action == "variant":
        return variant(path, scope, ctx, req, read_photo)
    is_original = not req.question_id or req.question_id == scope[2]
    question = None if is_original else find(path, scope, "variant", req.question_id)
    if not is_original and not question:
        raise _error(404, "未找到属于这道错题的练习。")
    digest = hashlib.sha256(
        json.dumps([req.action, req.question_id, req.message], ensure_ascii=False).encode()
    ).hexdigest()
    if req.action in {"ask", "answer", "photo_answer"}:
        old = find(path, scope, "chat" if req.action == "ask" else "attempt", req.token)
        if old:
            if old.get("request_hash") != digest:
                raise _error(409, "该请求已用于其他作答。")
            return old
    if not question:
        ref = analysis(path, scope, ctx, read_photo)
        question = {
            "id": scope[2],
            "stem": ctx["stem"],
            "answer": ref["answer"],
            "solution": "\n".join(ref["steps"]),
            "topic": ref["topic"],
            "question_type": ref["question_type"],
        }
    if req.action == "solution":
        return {"answer": question["answer"], "solution": question["solution"]}
    if req.action == "ask":
        if not req.message:
            raise _error(422, "请输入想问的问题。")
        prior = [m for m in records(path, scope, "chat") if m.get("question_id") == question["id"]][-5:]
        data = infer(
            "回答学生对这道题的具体追问。使用本题的数字、条件或原句说明，遵循上下文，给下一步提示。返回 reply。",
            {
                "question": {k: question.get(k) for k in ("stem", "topic", "answer", "solution")},
                "history": [[m["message"], m["reply"]] for m in prior],
                "ask": req.message,
            },
        )
        return persist(
            path,
            scope,
            "chat",
            req.token,
            {
                "message": req.message,
                "reply": text_field(data, "reply"),
                "question_id": question["id"],
                "request_hash": digest,
            },
        )
    work = req.message
    if req.action == "photo_answer":
        if not is_original:
            raise _error(422, "原图作答只适用于原题。")
        # OCR is accepted only when it explicitly identifies the student's own answer.
        marked = re.search(r"(?:我的作答|学生作答|我的答案|学生答案)\s*[：:]\s*([^\n]{1,2000})", ctx["stem"])
        if marked:
            work = marked[1].strip()
        else:
            try:
                seen = infer(
                    "只转录指定题干对应、能清晰辨认且确实是学生填写的作答。一张图可能含多题，不能采用其他题号的作答，"
                    "也不要把印刷参考答案、题干或解析当作作答。"
                    "若无法区分，返回 readable:false。否则返回 readable:true 和 student_work。",
                    {"stem": ctx["stem"]},
                    _photo(read_photo),
                )
            except HTTPException as exc:
                raise _error(422, "无法从原图可靠辨认学生作答，请输入你的答案或解题过程。") from exc
            if seen.get("readable") is not True:
                raise _error(422, "原图中未辨认出明确的学生作答，请手动输入。")
            work = text_field(seen, "student_work")
    if not work:
        raise _error(422, "请先填写作答。")
    kind, expected = question["question_type"], question["answer"]
    correct = compare_answer(kind, expected, work)
    if correct is not None:
        feedback = "你的答案与参考答案一致。" if correct else "请核对你的答案和参考解析中的计算步骤。"
    else:
        data = infer(
            "根据题干和参考解析核对学生实做的答案和过程。接受等价表达，证明题检查论证。"
            "返回 correct(true/false；确实无法判定时为 null)、feedback(指出对应步骤与理由及一项具体订正建议)。",
            {
                "stem": question["stem"],
                "solution": question["solution"],
                "answer": expected,
                "student_work": work,
            },
        )
        correct = data.get("correct")
        feedback = text_field(data, "feedback")
        if not isinstance(correct, bool):
            raise _error(422, feedback)
    return persist(
        path,
        scope,
        "attempt",
        req.token,
        {
            "request_hash": digest,
            "graded": True,
            "target": "original" if is_original else "variant",
            "wrong_question_id": scope[2],
            "question_id": question["id"],
            "bank_question_id": question["id"],
            "topic": question["topic"],
            "question_type": kind,
            "knowledge_point_ids": []
            if ctx.get("tentative_tags") and ctx["topic"] != question["topic"]
            else ctx["knowledge_point_ids"],
            "mastery_snapshot": [],
            "answer_record_id": "coach_" + uuid4().hex,
            "content_preview": question["stem"],
            "answer_text": work,
            "is_correct": correct,
            "used_seconds": req.used_seconds,
            "feedback": feedback,
            "answer": expected,
            "solution": question["solution"],
        },
    )

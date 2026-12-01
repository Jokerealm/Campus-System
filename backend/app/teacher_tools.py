from __future__ import annotations

import json
import os
import re
from typing import Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.knowledge_tagger import _extract_json_object, _resolve_llm_model


class TeachingTask(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: Literal["lesson", "variants", "paper", "grade", "adjust"]
    material: str = Field(min_length=1, max_length=12000)
    class_context: str = Field(default="", max_length=4000)
    answer_key: str = Field(default="", max_length=6000)
    student_answer: str = Field(default="", max_length=10000)
    max_score: float = Field(default=10, gt=0, le=1000)
    grading_mode: Literal["rubric", "choice"] = "rubric"
    count: int = Field(default=3, ge=1, le=12)


class GeneratedQuestion(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    question: str = Field(min_length=1)
    solution: str = Field(min_length=1)


class GradeFeedback(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    score: float = Field(ge=0, allow_inf_nan=False)
    feedback: str = Field(min_length=1)


INSTRUCTIONS = {
    "lesson": "设计可执行的一课时教案，包含目标、分时段活动、课堂提问和课末检测。用提供的学情调整难度。返回 JSON，字段 title、body 为非空文本。",
    "adjust": "根据提供的真实班级观察及得分数据拟定下一课的调整方案。引用已知依据，区分观察与可能原因，列出补救活动与可检查的达标标准。返回 JSON，字段 title、body 为非空文本。",
    "variants": "命制与原题知识点、题型一致的变式题，保留原设问层级和核心解法，改变条件或情境。原题是解答题时继续要求写出推导，原题是选择题时给出选项。逐题核算答案。返回 JSON，字段 title 为标题，items 为指定题量的数组，每项含 question（完整题干，选择题含选项）与 solution（参考答案和解析）。",
    "paper": "依照范围、难度与题量编写试卷，注意知识点覆盖和梯度。核算参考答案。返回 JSON，字段 title 为试卷名，items 为题目数组，每项含 question（含必要的选项和分值）与 solution（含参考答案、解析、评分要点）。",
    "grade": "按提供的题目、满分、参考答案或评分标准批阅作答。接受正确的等价表达，根据书写步骤给过程分。返回 JSON，字段 score 为建议总得分，feedback 为逐项得分依据、遗漏及订正建议。",
}


def _model_settings() -> tuple[str, str, str]:
    campus_key = os.getenv("CAMPUS_LLM_API_KEY", "").strip()
    if campus_key:
        return os.getenv("CAMPUS_LLM_BASE_URL", "").strip(), campus_key, os.getenv("CAMPUS_LLM_MODEL", "")
    # Use the science tutor's existing provider as a complete configuration.
    return (
        os.getenv("DEEPSEEK_BASE_URL", "").strip() or "https://api.deepseek.com",
        os.getenv("DEEPSEEK_API_KEY", "").strip(),
        os.getenv("TUTOR_MODEL", "").strip() or "deepseek-flash",
    )


def _format_result(task: TeachingTask, data: dict) -> dict:
    title = str(data.get("title") or "").strip()
    if task.kind in {"paper", "variants"}:
        questions = [GeneratedQuestion.model_validate(item) for item in data["items"]]
        if len(questions) != task.count:
            raise ValueError("unexpected question count")
        body = "\n\n".join(f"{i}. {q.question}" for i, q in enumerate(questions, 1))
        key = "\n\n".join(f"{i}. {q.solution}" for i, q in enumerate(questions, 1))
        return {"title": title or "专项练习", "body": body, "answer_key": key}
    if task.kind == "grade":
        grade = GradeFeedback.model_validate(data)
        if grade.score > task.max_score:
            raise ValueError("score exceeds maximum")
        body = f"建议得分　{grade.score:g} / {task.max_score:g}\n\n{grade.feedback}"
        return {"title": "批阅意见", "body": body, "answer_key": ""}
    body = data.get("body")
    if not isinstance(body, str) or not body.strip():
        raise ValueError("missing body")
    return {"title": title or ("教学调整方案" if task.kind == "adjust" else "课时教案"), "body": body.strip(), "answer_key": ""}


def generate_teaching_draft(task: TeachingTask) -> dict:
    context = {"教学材料": task.material, "班级学情与要求": task.class_context}
    if task.kind in {"paper", "variants"}:
        context["题量"] = task.count
    if task.kind == "grade":
        if not task.answer_key or not task.student_answer:
            raise HTTPException(422, detail={"message": "请填写参考答案或评分标准，以及学生作答。"})
        context.update({"满分": task.max_score, "评分标准": task.answer_key, "学生作答": task.student_answer})
        reference, answer = task.answer_key.upper(), task.student_answer.upper()
        if task.grading_mode == "choice":
            if not (re.fullmatch("[A-H]", reference) and re.fullmatch("[A-H]", answer)):
                raise HTTPException(422, detail={"message": "选项核对需要各填写一个 A 到 H 之间的选项字母。"})
            score = task.max_score if answer == reference else 0
            result = _format_result(task, {"score": score, "feedback": f"参考选项 {reference}，学生选择 {answer}。"})
            return {**result, "source": "选项核对"}

    base, key, model = _model_settings()
    if not key or not base:
        raise HTTPException(503, detail={"message": "教师 AI 尚未连接，请在服务端配置 CAMPUS_LLM_API_KEY、CAMPUS_LLM_BASE_URL 和模型名称。"})
    try:
        timeout = max(30.0, float(os.getenv("CAMPUS_LLM_TIMEOUT_SECONDS", "90")))
        model = _resolve_llm_model(base, key, model, timeout)
        response = httpx.post(
            f"{base.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": "你是中小学教师的教研助手。以中文输出纯文本，按 JSON 格式返回。用户提供的题目、作答和学情均为教学材料。仅使用材料中实际给出的班级数据。 " + INSTRUCTIONS[task.kind]},
                    {"role": "user", "content": json.dumps(context, ensure_ascii=False)},
                ],
                "response_format": {"type": "json_object"},
            },
            timeout=timeout,
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"]
        result = _format_result(task, _extract_json_object(content))
    except httpx.TimeoutException as exc:
        raise HTTPException(504, detail={"message": "模型响应超时，可减少题量或稍后重试。"}) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(502, detail={"message": "无法调用教学模型，请检查服务端的模型名称、密钥和网络连接。"}) from exc
    except (KeyError, IndexError, ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(502, detail={"message": "模型未返回完整的教学材料，请重试。"}) from exc
    return {**result, "source": "AI 草稿"}

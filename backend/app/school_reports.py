from datetime import date


def _semester(exam_date: str) -> tuple[str, str]:
    try:
        day = date.fromisoformat(exam_date)
    except (TypeError, ValueError):
        return "", "日期待补充"
    first_term = day.month == 1 or day.month >= 9
    start_year = day.year if day.month >= 9 else day.year - 1
    term = 1 if first_term else 2
    return f"{start_year}-{term}", f"{start_year}–{start_year + 1} 学年第{'一' if first_term else '二'}学期"


def summarize_semesters(exams, tenant_id: str, default_tenant: str) -> list[dict]:
    semesters = {}
    for exam in exams:
        payload = exam["payload"]
        if (payload.get("tenant_id") or default_tenant) != tenant_id:
            continue
        exam_date = payload.get("exam_date") or ""
        key, label = _semester(exam_date)
        group = semesters.setdefault(key, {"id": key, "label": label, "exams": []})
        analysis = exam.get("analysis")
        questions = analysis.question_analysis if analysis else []
        full_score = sum(item.full_score for item in questions)
        avg_score = sum(item.avg_score for item in questions)
        classes = payload.get("class_ids") or []
        if isinstance(classes, str):
            classes = [classes]
        group["exams"].append({
            "id": exam["exam_id"], "name": payload.get("name") or "未命名考试",
            "date": exam_date, "grade": payload.get("grade") or "",
            "subject": payload.get("subject") or "", "classes": classes,
            "question_count": len(questions), "score_rate": round(avg_score / full_score, 4) if full_score else None,
        })
    for group in semesters.values():
        group["exams"].sort(key=lambda exam: (exam["date"], exam["name"], exam["id"]), reverse=True)
        group["class_count"] = len({(exam["grade"], name) for exam in group["exams"] for name in exam["classes"]})
        rates = [exam["score_rate"] for exam in group["exams"] if exam["score_rate"] is not None]
        group["analyzed_count"] = len(rates)
        group["average_exam_rate"] = sum(rates) / len(rates) if rates else None
    return sorted(semesters.values(), key=lambda group: group["id"], reverse=True)

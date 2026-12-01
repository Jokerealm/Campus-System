import hashlib
from html import unescape
import json
import mimetypes
from pathlib import Path
from urllib.parse import quote

from django.conf import settings
from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.http import FileResponse, Http404
from django.utils import timezone
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiTypes,
    extend_schema,
    inline_serializer,
)
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.views import APIView

from core.authentication import MockHeaderAuthentication
from core.exceptions import (
    AIResultNeedsReviewError,
    AIServiceUnavailableError,
    ConflictError,
)
from core.permissions import IsStudent
from core.responses import api_response
from core.subjects import normalize_grade, normalize_subject
from resources.models import KnowledgePoint, QuestionBankItem
from resources.services import get_knowledge_points_by_public_ids

from .models import ExplanationInteraction, PracticeAnswer, StudentMastery, WrongQuestion
from .answer_review import compare_answer, reference_text
from .p1_client import get_p1_client
from .serializers import (
    ExplanationNextSerializer,
    PersonalReportQuerySerializer,
    PracticeAnswerRequestSerializer,
    PracticeHistoryQuerySerializer,
    PracticeProgressQuerySerializer,
    PracticeRecommendationQuerySerializer,
    WrongQuestionConfirmSerializer,
    WrongQuestionUploadSerializer,
)
from .services import (
    build_personal_report,
    generate_interaction_id,
    generate_wrong_question_id,
    get_owned_wrong_question,
    notebook_topic,
    recommend_questions,
    record_practice_answer,
    serialize_wrong_question,
)


WRONG_QUESTION_FILE_TOKEN_SALT = "students.wrong-question-file.v1"


def _stored_subject_codes(value):
    code = normalize_subject(value)
    return ("politics", "morality") if code == "politics" else (code,)


def _html_preview(value, limit=120):
    text = str(value or "")
    for old, new in (
        ("<br>", " "),
        ("<br/>", " "),
        ("<br />", " "),
        ("</p>", " "),
        ("</div>", " "),
    ):
        text = text.replace(old, new)
    while "<" in text and ">" in text:
        start = text.find("<")
        end = text.find(">", start)
        if end < start:
            break
        text = text[:start] + " " + text[end + 1 :]
    text = " ".join(text.split())
    return text[:limit]


class StudentAPIView(APIView):
    authentication_classes = [MockHeaderAuthentication]
    permission_classes = [IsStudent]

    @staticmethod
    def validate_student_id(request, student_id):
        if student_id != request.user.identifier:
            raise PermissionDenied("student_id must match X-Student-Id")

    @staticmethod
    def get_idempotency_key(request):
        value = request.headers.get("Idempotency-Key", "").strip()
        if len(value) > 128:
            raise ValidationError(
                {"Idempotency-Key": ["must contain at most 128 characters"]}
            )
        return value


class WrongQuestionFileView(APIView):
    """Serve a short-lived signed file URL to an asynchronous P1 worker."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(exclude=True)
    def get(self, request, token):
        del request
        try:
            payload = signing.loads(
                token,
                salt=WRONG_QUESTION_FILE_TOKEN_SALT,
                max_age=settings.P1_FILE_URL_TTL_SECONDS,
            )
        except signing.BadSignature as exc:
            raise Http404("wrong-question file not found") from exc
        if not isinstance(payload, dict):
            raise Http404("wrong-question file not found")
        try:
            wrong_question = WrongQuestion.objects.get(
                wrong_question_id=payload.get("wrong_question_id"),
                tenant_id=payload.get("tenant_id"),
            )
        except WrongQuestion.DoesNotExist as exc:
            raise Http404("wrong-question file not found") from exc
        try:
            file_handle = wrong_question.file.open("rb")
        except (FileNotFoundError, OSError, ValueError) as exc:
            raise Http404("wrong-question file not found") from exc

        content_type = (
            mimetypes.guess_type(wrong_question.file.name)[0]
            or "application/octet-stream"
        )
        return FileResponse(
            file_handle,
            content_type=content_type,
            filename=f"{wrong_question.wrong_question_id}{Path(wrong_question.file.name).suffix}",
        )


class WrongQuestionUploadView(StudentAPIView):
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        try:
            offset = max(0, int(request.query_params.get("offset", 0)))
            limit = min(50, max(1, int(request.query_params.get("limit", 12))))
        except ValueError as exc:
            raise ValidationError("Invalid notebook page") from exc
        questions = WrongQuestion.objects.filter(
            tenant_id=request.user.tenant_id, student_id=request.user.identifier,
        ).prefetch_related("confirmed_knowledge_points")
        subject = request.query_params.get("subject", "").strip()
        term = request.query_params.get("q", "").strip()
        if subject:
            questions = questions.filter(subject__in=_stored_subject_codes(subject))
        if term:
            questions = questions.filter(
                Q(question__stem_text__icontains=term) | Q(question__stem_html__icontains=term)
                | Q(question__topic__icontains=term) | Q(confirmed_knowledge_points__name__icontains=term)
                | Q(question__needs_review=True, question__solved_classification__topic__icontains=term)
            ).distinct()
        items = []
        for record in questions[offset:offset + limit]:
            question = record.question
            items.append({
                "wrong_question_id": record.wrong_question_id, "status": record.status,
                "stem": unescape(_html_preview(question.get("stem_html"))) or question.get("stem_text", "")[:120],
                "topic": (question.get("solved_classification", {}).get("topic") if question.get("needs_review") else None)
                         or notebook_topic(record), "subject": record.subject,
                "created_at": record.created_at,
            })
        return api_response(request, data={"items": items, "total": questions.count()})

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "Idempotency-Key",
                OpenApiTypes.STR,
                OpenApiParameter.HEADER,
                required=False,
                description="重复上传时返回同一错题，不重复创建识别任务。",
            )
        ],
        request=WrongQuestionUploadSerializer,
        responses=inline_serializer(
            name="WrongQuestionUploadResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="WrongQuestionUploadData",
                    fields={
                        "wrong_question_id": serializers.CharField(),
                        "recognition_job_id": serializers.CharField(allow_null=True),
                        "status": serializers.CharField(),
                    },
                ),
            },
        ),
    )
    def post(self, request):
        request_serializer = WrongQuestionUploadSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        payload = request_serializer.validated_data
        self.validate_student_id(request, payload["student_id"])
        idempotency_key = self.get_idempotency_key(request)

        uploaded_file = payload["image"]
        file_digest = self._hash_upload(uploaded_file)
        idempotency_fingerprint = self._upload_fingerprint(
            payload=payload,
            file_digest=file_digest,
        )

        wrong_question = None
        if idempotency_key:
            wrong_question = WrongQuestion.objects.filter(
                tenant_id=request.user.tenant_id,
                student_id=request.user.identifier,
                idempotency_key=idempotency_key,
            ).first()
            self._validate_idempotency_replay(
                wrong_question,
                idempotency_fingerprint,
                payload, file_digest,
            )

        created = False
        if wrong_question is None:
            candidate = WrongQuestion(
                wrong_question_id=generate_wrong_question_id(),
                tenant_id=request.user.tenant_id,
                student_id=request.user.identifier,
                subject=payload["subject"],
                grade=payload["grade"],
                file=uploaded_file,
                status=WrongQuestion.Status.UPLOADED,
                idempotency_key=idempotency_key,
                idempotency_fingerprint=idempotency_fingerprint,
            )
            try:
                with transaction.atomic():
                    candidate.save()
            except IntegrityError:
                # FileField writes before the database insert. Remove the losing
                # race's opaque file and return the row created by the winner.
                if candidate.file.name:
                    candidate.file.storage.delete(candidate.file.name)
                if not idempotency_key:
                    raise
                wrong_question = WrongQuestion.objects.filter(
                    tenant_id=request.user.tenant_id,
                    student_id=request.user.identifier,
                    idempotency_key=idempotency_key,
                ).first()
                if wrong_question is None:
                    raise
                self._validate_idempotency_replay(
                    wrong_question,
                    idempotency_fingerprint,
                    payload, file_digest,
                )
            else:
                wrong_question = candidate
                created = True

        if created or wrong_question.status == WrongQuestion.Status.RECOGNITION_FAILED:
            self._start_recognition(
                request=request,
                wrong_question=wrong_question,
                original_file=uploaded_file,
                file_digest=file_digest,
            )

        return api_response(
            request,
            data={
                "wrong_question_id": wrong_question.wrong_question_id,
                "recognition_job_id": wrong_question.recognition_job_id,
                "status": wrong_question.status,
                "archived_question_ids": list(WrongQuestion.objects.filter(
                    student_id=wrong_question.student_id, tenant_id=wrong_question.tenant_id,
                    file=wrong_question.file.name,
                ).order_by("created_at", "pk").values_list("wrong_question_id", flat=True)),
            },
        )

    @staticmethod
    def _hash_upload(uploaded_file):
        digest = hashlib.sha256()
        for chunk in uploaded_file.chunks():
            digest.update(chunk)
        uploaded_file.seek(0)
        return digest.hexdigest()

    @staticmethod
    def _upload_fingerprint(*, payload, file_digest):
        canonical_payload = {
            "subject": payload["subject"],
            "grade": payload["grade"],
            "file_name": Path(payload["image"].name).name,
            "mime_type": getattr(payload["image"], "content_type", ""),
            "size_bytes": payload["image"].size,
            "sha256": file_digest,
        }
        encoded = json.dumps(
            canonical_payload,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    @staticmethod
    def _validate_idempotency_replay(wrong_question, fingerprint, payload, file_digest):
        if (
            wrong_question is not None
            and wrong_question.idempotency_fingerprint
            and wrong_question.idempotency_fingerprint != fingerprint
        ):
            # Previous clients recorded the junior politics subject as "morality".
            if normalize_subject(wrong_question.subject) == payload["subject"] and normalize_grade(wrong_question.grade) == payload["grade"]:
                old_payload = {**payload, "subject": wrong_question.subject, "grade": wrong_question.grade}
                if wrong_question.idempotency_fingerprint == WrongQuestionUploadView._upload_fingerprint(payload=old_payload, file_digest=file_digest):
                    return
            raise ConflictError(
                "Idempotency-Key has already been used with a different upload"
            )

    @staticmethod
    def _start_recognition(
        *,
        request,
        wrong_question,
        original_file,
        file_digest,
    ):
        started_at = timezone.now()
        claimed = WrongQuestion.objects.filter(
            pk=wrong_question.pk,
            status__in=[
                WrongQuestion.Status.UPLOADED,
                WrongQuestion.Status.RECOGNITION_FAILED,
            ],
        ).update(
            status=WrongQuestion.Status.RECOGNIZING,
            recognition_job_id=None,
            recognition_error="",
            updated_at=started_at,
        )
        if not claimed:
            wrong_question.refresh_from_db()
            return

        file_object = {
            "file_id": f"file_{wrong_question.wrong_question_id}",
            "file_name": Path(original_file.name).name,
            "mime_type": getattr(original_file, "content_type", ""),
            "size_bytes": original_file.size,
            "storage_uri": WrongQuestionUploadView._signed_file_uri(
                request,
                wrong_question,
            ),
            "sha256": file_digest,
        }
        try:
            response = get_p1_client().recognize_wrong_question(
                student_id=wrong_question.student_id,
                file=file_object,
                options={
                    "subject": wrong_question.subject,
                    "grade": wrong_question.grade,
                    "detect_handwriting": True,
                    "return_result": True,
                },
                request_id=getattr(request, "request_id", None),
                tenant_id=wrong_question.tenant_id,
            )
        except (AIServiceUnavailableError, ValueError) as exc:
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id__isnull=True,
                updated_at=started_at,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error=str(exc),
                updated_at=timezone.now(),
            )
            wrong_question.refresh_from_db()
            return
        WrongQuestion.objects.filter(
            pk=wrong_question.pk,
            status=WrongQuestion.Status.RECOGNIZING,
            recognition_job_id__isnull=True,
            updated_at=started_at,
        ).update(
            recognition_job_id=response["job_id"],
            recognition_error="",
            updated_at=timezone.now(),
        )
        wrong_question.refresh_from_db()
        if response.get("status") in {"succeeded", "failed"}:
            try:
                WrongQuestionDetailView._finish_recognition(wrong_question, response)
            except AIServiceUnavailableError:
                # The malformed recognition result was recorded; the original remains archived.
                pass
            wrong_question.refresh_from_db()

    @staticmethod
    def _signed_file_uri(request, wrong_question):
        token = signing.dumps(
            {
                "wrong_question_id": wrong_question.wrong_question_id,
                "tenant_id": wrong_question.tenant_id,
            },
            salt=WRONG_QUESTION_FILE_TOKEN_SALT,
            compress=True,
        )
        path = f"/api/student/v1/wrong-question-files/{quote(token, safe='')}"
        if settings.P1_FILE_BASE_URL:
            return f"{settings.P1_FILE_BASE_URL}{path}"
        return request.build_absolute_uri(path)


class WrongQuestionDetailView(StudentAPIView):
    def patch(self, request, wrong_question_id):
        record = get_owned_wrong_question(wrong_question_id=wrong_question_id, tenant_id=request.user.tenant_id,
                                          student_id=request.user.identifier)
        revision = serializers.DateTimeField().run_validation(request.data.get("revision"))
        classification = {k: serializers.CharField(max_length=120).run_validation(request.data[k])
                          for k in ("topic", "question_type") if k in request.data}
        if classification and record.question.get("needs_review") and record.updated_at == revision:
            # A manual correction changes updated_at and clears needs_review. Never replace its classification.
            WrongQuestion.objects.filter(pk=record.pk, updated_at=revision, question__needs_review=True).update(
                question={**record.question, "solved_classification": classification})
        return api_response(request, data={})

    @extend_schema(
        responses=inline_serializer(
            name="WrongQuestionDetailResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": serializers.DictField(),
            },
        )
    )
    def get(self, request, wrong_question_id):
        wrong_question = get_owned_wrong_question(
            wrong_question_id=wrong_question_id,
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
        )
        if wrong_question.status == WrongQuestion.Status.RECOGNIZING:
            self._refresh_recognition(request, wrong_question)
            wrong_question = get_owned_wrong_question(
                wrong_question_id=wrong_question_id,
                tenant_id=request.user.tenant_id,
                student_id=request.user.identifier,
            )
        detail = serialize_wrong_question(wrong_question)
        # Candidates must be confirmable for this grade and catalog version.
        candidates = detail["knowledge_candidates"]
        known, _ = get_knowledge_points_by_public_ids(
            [item["knowledge_point_id"] for item in candidates if item.get("knowledge_point_id")],
            wrong_question.knowledge_point_version,
        )
        detail["knowledge_candidates"] = [
            item for item in candidates
            if (point := known.get(item.get("knowledge_point_id"))) and point.enabled
            and normalize_subject(point.subject) == normalize_subject(wrong_question.subject)
            and (not point.grade_range or str(wrong_question.grade) in map(str, point.grade_range))
        ]
        return api_response(request, data=detail)

    @staticmethod
    def _refresh_recognition(request, wrong_question):
        if not wrong_question.recognition_job_id:
            start_age_seconds = (
                timezone.now() - wrong_question.updated_at
            ).total_seconds()
            if start_age_seconds <= settings.P1_RECOGNITION_START_GRACE_SECONDS:
                return
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id__isnull=True,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error="recognition job ID is missing",
                updated_at=timezone.now(),
            )
            return
        client = get_p1_client()
        request_id = getattr(request, "request_id", None)
        recognition_job_id = wrong_question.recognition_job_id
        job = client.get_job(
            recognition_job_id,
            request_id=request_id,
            tenant_id=wrong_question.tenant_id,
        )
        job_status = job.get("status")
        if job_status in {"queued", "running"}:
            return
        if job_status != "succeeded":
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id=recognition_job_id,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error=f"recognition job ended with status {job_status}",
                updated_at=timezone.now(),
            )
            return

        response = client.get_wrong_question_result(
            recognition_job_id,
            request_id=request_id,
            tenant_id=wrong_question.tenant_id,
        )
        WrongQuestionDetailView._finish_recognition(wrong_question, response)

    @staticmethod
    def _finish_recognition(wrong_question, response):
        recognition_job_id = wrong_question.recognition_job_id
        status = response.get("status")
        if status in {"queued", "running"}:
            return
        if status != "succeeded":
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id=recognition_job_id,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error=f"recognition result ended with status {status}",
                updated_at=timezone.now(),
            )
            return

        result = response.get("result")
        if not isinstance(result, dict):
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id=recognition_job_id,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error="recognition result is invalid",
                updated_at=timezone.now(),
            )
            raise AIServiceUnavailableError("recognition result is invalid")
        question = result.get("question")
        candidates = result.get("knowledge_candidates")
        if not isinstance(question, dict) or not isinstance(candidates, list):
            WrongQuestion.objects.filter(
                pk=wrong_question.pk,
                status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id=recognition_job_id,
            ).update(
                status=WrongQuestion.Status.RECOGNITION_FAILED,
                recognition_error="recognition result is invalid",
                updated_at=timezone.now(),
            )
            raise AIServiceUnavailableError("recognition result is invalid")

        def archive_status(item):
            if not (item.get("stem_text") or _html_preview(item.get("stem_html"))):
                return WrongQuestion.Status.RECOGNITION_FAILED
            return WrongQuestion.Status.RECOGNIZED if item.get("check_split") else WrongQuestion.Status.CONFIRMED

        first_status = archive_status(question)
        with transaction.atomic():
            updated = WrongQuestion.objects.filter(
                pk=wrong_question.pk, status=WrongQuestion.Status.RECOGNIZING,
                recognition_job_id=recognition_job_id,
            ).update(
                question=question, knowledge_candidates=candidates, recognition_error="",
                status=first_status,
                updated_at=timezone.now(),
            )
            if not updated:
                return
            if first_status == WrongQuestion.Status.CONFIRMED:
                _save_photo_topic(wrong_question, candidates)
            # One immutable upload can contain several separately searchable questions.
            for part in result.get("additional_questions") or []:
                if not isinstance(part, dict) or not isinstance(part.get("question"), dict):
                    continue
                extra = WrongQuestion.objects.create(
                    wrong_question_id=generate_wrong_question_id(), tenant_id=wrong_question.tenant_id,
                    student_id=wrong_question.student_id, subject=wrong_question.subject, grade=wrong_question.grade,
                    file=wrong_question.file.name, knowledge_point_version=wrong_question.knowledge_point_version,
                    status=archive_status(part["question"]),
                    question=part["question"],
                    knowledge_candidates=part.get("knowledge_candidates") or [],
                )
                _save_photo_topic(extra, extra.knowledge_candidates)


def _save_photo_topic(row, candidates):
    points, _ = get_knowledge_points_by_public_ids(
        [c["knowledge_point_id"] for c in candidates if isinstance(c, dict) and c.get("knowledge_point_id")],
        row.knowledge_point_version,
    )
    for candidate in candidates:
        point = points.get(candidate.get("knowledge_point_id")) if isinstance(candidate, dict) else None
        if point and point.enabled and normalize_subject(point.subject) == normalize_subject(row.subject) and (
            not point.grade_range or str(row.grade) in map(str, point.grade_range)
        ):
            row.confirmed_knowledge_points.set([point])
            return


class NotebookEntriesView(StudentAPIView):
    def get(self, request):
        rows = WrongQuestion.objects.filter(
            tenant_id=request.user.tenant_id, student_id=request.user.identifier,
        ).prefetch_related("confirmed_knowledge_points").order_by("subject", "created_at", "pk")
        # Finishing an asynchronous recognition job can add siblings. Read the manifest after it settles.
        for row in rows.filter(status=WrongQuestion.Status.RECOGNIZING):
            try:
                WrongQuestionDetailView._refresh_recognition(request, row)
            except AIServiceUnavailableError:
                pass
        items = [{**serialize_wrong_question(row), "photo_group": hashlib.sha256(row.file.name.encode()).hexdigest()}
                 for row in rows.iterator(chunk_size=100)]
        return api_response(request, data={"items": items})


class WrongQuestionPhotoView(StudentAPIView):
    def get(self, request, wrong_question_id):
        record = get_owned_wrong_question(
            wrong_question_id=wrong_question_id,
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
        )
        try:
            image = record.file.open("rb")
        except (FileNotFoundError, ValueError) as exc:
            raise Http404("photo unavailable") from exc
        return FileResponse(image, content_type=mimetypes.guess_type(record.file.name)[0] or "application/octet-stream")


class WrongQuestionConfirmView(StudentAPIView):
    @extend_schema(
        request=WrongQuestionConfirmSerializer,
        responses=inline_serializer(
            name="WrongQuestionConfirmResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="WrongQuestionConfirmData",
                    fields={
                        "wrong_question_id": serializers.CharField(),
                        "status": serializers.CharField(),
                    },
                ),
            },
        ),
    )
    def put(self, request, wrong_question_id):
        request_serializer = WrongQuestionConfirmSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        payload = request_serializer.validated_data

        with transaction.atomic():
            try:
                wrong_question = WrongQuestion.objects.select_for_update().get(
                    wrong_question_id=wrong_question_id,
                    tenant_id=request.user.tenant_id,
                    student_id=request.user.identifier,
                )
            except WrongQuestion.DoesNotExist as exc:
                raise NotFound("wrong question not found") from exc
            if wrong_question.status not in {
                WrongQuestion.Status.RECOGNIZED,
                WrongQuestion.Status.CONFIRMED,
                WrongQuestion.Status.RECOGNITION_FAILED,
                WrongQuestion.Status.LEARNING,
                WrongQuestion.Status.MASTERED,
            }:
                raise ConflictError(
                    f"wrong question cannot be confirmed from status {wrong_question.status}"
                )

            point_ids = payload["knowledge_point_ids"]
            if "topic" in payload:
                # A reviewed label replaces previous IDs, including when a student clears it.
                point_ids = []
            if payload.get("topic"):
                points = KnowledgePoint.objects.filter(
                    name=payload["topic"], subject__in=_stored_subject_codes(wrong_question.subject),
                    version=wrong_question.knowledge_point_version, enabled=True,
                )
                matches = [point.knowledge_point_id for point in points if
                           not point.grade_range or str(wrong_question.grade) in map(str, point.grade_range)]
                if len(matches) == 1:
                    point_ids = matches
            knowledge_point_map, missing_ids = get_knowledge_points_by_public_ids(
                point_ids,
                wrong_question.knowledge_point_version,
            )
            disabled_ids = [
                item_id
                for item_id, item in knowledge_point_map.items()
                if not item.enabled
            ]
            incompatible_ids = [
                item_id
                for item_id, item in knowledge_point_map.items()
                if normalize_subject(item.subject) != normalize_subject(wrong_question.subject)
                or (
                    item.grade_range
                    and str(wrong_question.grade)
                    not in {str(grade) for grade in item.grade_range}
                )
            ]
            invalid_ids = list(
                dict.fromkeys([*missing_ids, *disabled_ids, *incompatible_ids])
            )
            if invalid_ids:
                raise ValidationError(
                    {
                        "knowledge_point_ids": [
                            "Unknown, disabled, or subject/grade-incompatible "
                            "knowledge points for version "
                            f"{wrong_question.knowledge_point_version}: "
                            f"{', '.join(invalid_ids)}"
                        ]
                    }
                )

            question = dict(wrong_question.question)
            question["stem_html"] = payload["stem_html"]
            if "stem_text" not in payload:
                question.pop("stem_text", None)
            question["needs_review"] = False
            question.pop("solved_classification", None)
            question["check_split"] = False
            question.pop("review_note", None)
            for key in ("stem_text", "topic", "error_type", "answer_text", "analysis_text"):
                if key in payload:
                    question[key] = payload[key]
            if "question_type" in payload:
                question["question_type"] = payload["question_type"]
            wrong_question.question = question
            if wrong_question.status not in {WrongQuestion.Status.LEARNING, WrongQuestion.Status.MASTERED}:
                wrong_question.status = WrongQuestion.Status.CONFIRMED
            wrong_question.save(update_fields=["question", "status", "updated_at"])
            unique_ids = list(dict.fromkeys(point_ids))
            wrong_question.confirmed_knowledge_points.set(
                [knowledge_point_map[item_id] for item_id in unique_ids]
            )

        return api_response(
            request,
            data={
                "wrong_question_id": wrong_question.wrong_question_id,
                "status": wrong_question.status,
                "confirmed_knowledge_point_ids": unique_ids,
            },
        )


class ExplanationNextView(StudentAPIView):
    @extend_schema(
        request=ExplanationNextSerializer,
        responses=inline_serializer(
            name="ExplanationNextResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": serializers.DictField(),
            },
        ),
    )
    def post(self, request, wrong_question_id):
        request_serializer = ExplanationNextSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        payload = request_serializer.validated_data
        wrong_question = get_owned_wrong_question(
            wrong_question_id=wrong_question_id,
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
        )
        if wrong_question.status not in {
            WrongQuestion.Status.CONFIRMED,
            WrongQuestion.Status.LEARNING,
        }:
            raise ConflictError(
                f"explanation cannot start from status {wrong_question.status}"
            )
        question_html = wrong_question.question.get("stem_html")
        if not question_html:
            raise AIResultNeedsReviewError("confirmed question has no usable stem")
        knowledge_point_ids = [
            item.knowledge_point_id
            for item in wrong_question.confirmed_knowledge_points.all()
        ]

        response = get_p1_client().guided_next(
            student_id=wrong_question.student_id,
            wrong_question_id=wrong_question.wrong_question_id,
            question_html=question_html,
            knowledge_point_ids=knowledge_point_ids,
            current_step_index=payload["current_step_index"],
            student_input=payload["student_input"],
            mode=payload["mode"],
            request_id=getattr(request, "request_id", None),
            tenant_id=wrong_question.tenant_id,
        )
        if not isinstance(response, dict):
            raise AIServiceUnavailableError("guided explanation response is invalid")
        response["can_show_full_answer"] = False

        with transaction.atomic():
            try:
                current_wrong_question = WrongQuestion.objects.select_for_update().get(
                    pk=wrong_question.pk,
                    tenant_id=request.user.tenant_id,
                    student_id=request.user.identifier,
                )
            except WrongQuestion.DoesNotExist as exc:
                raise NotFound("wrong question not found") from exc
            ExplanationInteraction.objects.create(
                interaction_id=generate_interaction_id(),
                tenant_id=current_wrong_question.tenant_id,
                student_id=current_wrong_question.student_id,
                wrong_question=current_wrong_question,
                current_step_index=payload["current_step_index"],
                student_input=payload["student_input"],
                mode=payload["mode"],
                response=response,
                request_id=getattr(request, "request_id", "") or "",
            )
            if current_wrong_question.status == WrongQuestion.Status.CONFIRMED:
                current_wrong_question.status = WrongQuestion.Status.LEARNING
                current_wrong_question.save(update_fields=["status", "updated_at"])

        return api_response(request, data=response)


class PracticeRecommendationView(StudentAPIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("student_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("limit", OpenApiTypes.INT, OpenApiParameter.QUERY),
            OpenApiParameter("knowledge_point_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
        ],
        responses=inline_serializer(
            name="PracticeRecommendationResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="PracticeRecommendationData",
                    fields={"items": serializers.ListField(child=serializers.DictField())},
                ),
            },
        ),
    )
    def get(self, request):
        query_serializer = PracticeRecommendationQuerySerializer(
            data=request.query_params
        )
        query_serializer.is_valid(raise_exception=True)
        filters = query_serializer.validated_data
        self.validate_student_id(request, filters["student_id"])
        items = recommend_questions(
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
            limit=filters["limit"],
            knowledge_point_id=filters.get("knowledge_point_id", ""),
        )
        return api_response(request, data={"items": items})


class PracticeProgressView(StudentAPIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("student_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("recent_limit", OpenApiTypes.INT, OpenApiParameter.QUERY),
        ],
        responses=inline_serializer(
            name="PracticeProgressResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="PracticeProgressData",
                    fields={
                        "student_id": serializers.CharField(),
                        "answer_count": serializers.IntegerField(),
                        "correct_count": serializers.IntegerField(),
                        "accuracy_rate": serializers.FloatField(),
                        "mastery_count": serializers.IntegerField(),
                        "mastery": serializers.ListField(child=serializers.DictField()),
                        "recent_answers": serializers.ListField(child=serializers.DictField()),
                    },
                ),
            },
        ),
    )
    def get(self, request):
        query_serializer = PracticeProgressQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        filters = query_serializer.validated_data
        self.validate_student_id(request, filters["student_id"])

        answers = PracticeAnswer.objects.filter(
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
        )
        answer_count = answers.count()
        correct_count = answers.filter(is_correct=True).count()
        recent_answers = (
            answers.select_related("question")
            .prefetch_related("question__knowledge_points")
            .order_by("-created_at", "answer_record_id")[: filters["recent_limit"]]
        )
        mastery_rows = (
            StudentMastery.objects.filter(
                tenant_id=request.user.tenant_id,
                student_id=request.user.identifier,
            )
            .select_related("knowledge_point")
            .order_by("mastery_rate", "knowledge_point__sort_order", "knowledge_point__code")
        )

        return api_response(
            request,
            data={
                "student_id": request.user.identifier,
                "answer_count": answer_count,
                "correct_count": correct_count,
                "accuracy_rate": round(correct_count / answer_count, 4) if answer_count else 0.0,
                "mastery_count": mastery_rows.count(),
                "mastery": [
                    {
                        "knowledge_point_id": row.knowledge_point.knowledge_point_id,
                        "knowledge_point_code": row.knowledge_point.code,
                        "knowledge_point_name": row.knowledge_point.name,
                        "knowledge_point_version": row.knowledge_point_version,
                        "mastery_rate": row.mastery_rate,
                        "updated_at": row.updated_at,
                    }
                    for row in mastery_rows
                ],
                "recent_answers": [
                    {
                        "answer_record_id": answer.answer_record_id,
                        "bank_question_id": answer.question.bank_question_id,
                        "question_type": answer.question.question_type,
                        "answer_text": answer.answer_text,
                        "is_correct": answer.is_correct,
                        "used_seconds": answer.used_seconds,
                        "knowledge_point_ids": [
                            point.knowledge_point_id
                            for point in answer.question.knowledge_points.all()
                        ],
                        "mastery_snapshot": answer.mastery_snapshot,
                        "created_at": answer.created_at,
                    }
                    for answer in recent_answers
                ],
            },
        )


class PersonalReportView(StudentAPIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("student_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("recent_limit", OpenApiTypes.INT, OpenApiParameter.QUERY),
        ],
        responses=inline_serializer(
            name="PersonalReportResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": serializers.DictField(),
            },
        ),
    )
    def get(self, request):
        query_serializer = PersonalReportQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        filters = query_serializer.validated_data
        self.validate_student_id(request, filters["student_id"])
        return api_response(
            request,
            data=build_personal_report(
                tenant_id=request.user.tenant_id,
                student_id=request.user.identifier,
                recent_limit=filters["recent_limit"],
            ),
        )


class PracticeAnswerHistoryView(StudentAPIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("student_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("limit", OpenApiTypes.INT, OpenApiParameter.QUERY),
            OpenApiParameter("offset", OpenApiTypes.INT, OpenApiParameter.QUERY),
            OpenApiParameter("knowledge_point_id", OpenApiTypes.STR, OpenApiParameter.QUERY),
            OpenApiParameter("is_correct", OpenApiTypes.BOOL, OpenApiParameter.QUERY),
        ],
        responses=inline_serializer(
            name="PracticeAnswerHistoryResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="PracticeAnswerHistoryData",
                    fields={
                        "student_id": serializers.CharField(),
                        "total_count": serializers.IntegerField(),
                        "limit": serializers.IntegerField(),
                        "offset": serializers.IntegerField(),
                        "items": serializers.ListField(child=serializers.DictField()),
                    },
                ),
            },
        ),
    )
    def get(self, request):
        query_serializer = PracticeHistoryQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        filters = query_serializer.validated_data
        self.validate_student_id(request, filters["student_id"])

        answers = PracticeAnswer.objects.filter(
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
        )
        knowledge_point_id = filters.get("knowledge_point_id", "").strip()
        if knowledge_point_id:
            answers = answers.filter(
                question__knowledge_points__knowledge_point_id=knowledge_point_id,
                question__knowledge_points__version=F("knowledge_point_version"),
            )
        if filters.get("is_correct") is not None:
            answers = answers.filter(is_correct=filters["is_correct"])

        answers = answers.select_related("question").prefetch_related(
            "question__knowledge_points"
        )
        total_count = answers.distinct().count()
        offset = filters["offset"]
        limit = filters["limit"]
        rows = answers.distinct().order_by("-created_at", "answer_record_id")[
            offset : offset + limit
        ]
        return api_response(
            request,
            data={
                "student_id": request.user.identifier,
                "total_count": total_count,
                "limit": limit,
                "offset": offset,
                "items": [self._serialize_answer(answer) for answer in rows],
            },
        )

    @staticmethod
    def _serialize_answer(answer):
        return {
            "answer_record_id": answer.answer_record_id,
            "bank_question_id": answer.question.bank_question_id,
            "question_type": answer.question.question_type,
            "content_preview": _html_preview(answer.question.content_html),
            "content_html": answer.question.content_html,
            "answer_text": answer.answer_text,
            "is_correct": answer.is_correct,
            "used_seconds": answer.used_seconds,
            "knowledge_point_ids": [
                point.knowledge_point_id for point in answer.question.knowledge_points.all()
            ],
            "mastery_snapshot": answer.mastery_snapshot,
            "created_at": answer.created_at,
        }


class PracticeAnswerView(StudentAPIView):
    @extend_schema(
        parameters=[
            OpenApiParameter(
                "Idempotency-Key",
                OpenApiTypes.STR,
                OpenApiParameter.HEADER,
                required=False,
                description="重复提交时返回原答题记录，不重复更新掌握度。",
            )
        ],
        request=PracticeAnswerRequestSerializer,
        responses=inline_serializer(
            name="PracticeAnswerResponse",
            fields={
                "request_id": serializers.CharField(),
                "code": serializers.CharField(),
                "message": serializers.CharField(),
                "data": inline_serializer(
                    name="PracticeAnswerData",
                    fields={
                        "status": serializers.ChoiceField(choices=["saved", "needs_self_assessment"]),
                        "reference_answer": serializers.CharField(allow_blank=True),
                        "explanation": serializers.CharField(allow_blank=True),
                        "grading_method": serializers.CharField(required=False),
                        "is_correct": serializers.BooleanField(required=False),
                        "answer_record_id": serializers.CharField(required=False),
                        "updated_mastery": serializers.ListField(
                            child=serializers.DictField(), required=False
                        ),
                    },
                ),
            },
        ),
    )
    def post(self, request):
        request_serializer = PracticeAnswerRequestSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        payload = request_serializer.validated_data
        self.validate_student_id(request, payload["student_id"])
        try:
            question = QuestionBankItem.objects.prefetch_related(
                "knowledge_points"
            ).get(
                bank_question_id=payload["bank_question_id"],
                audit_status=QuestionBankItem.AuditStatus.APPROVED,
            )
        except QuestionBankItem.DoesNotExist as exc:
            raise NotFound("approved question not found") from exc

        reference = reference_text(question.answer_html)
        feedback = {"reference_answer": reference, "explanation": reference_text(question.analysis_html)}
        correctness = payload.get("is_correct")
        method = "self" if correctness is not None else "reference"
        if correctness is None:
            correctness = compare_answer(question.question_type, reference, payload["answer_text"])
        if correctness is None:
            return api_response(request, data={"status": "needs_self_assessment", **feedback})
        answer, updated_mastery, _ = record_practice_answer(
            tenant_id=request.user.tenant_id,
            student_id=request.user.identifier,
            question=question,
            answer_text=payload["answer_text"],
            is_correct=correctness,
            used_seconds=payload["used_seconds"],
            idempotency_key=self.get_idempotency_key(request),
        )
        return api_response(
            request,
            data={
                "answer_record_id": answer.answer_record_id,
                "updated_mastery": updated_mastery,
                "status": "saved",
                "is_correct": answer.is_correct,
                "grading_method": method,
                **feedback,
            },
        )

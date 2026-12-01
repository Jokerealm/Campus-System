from pathlib import Path

from django.conf import settings
from rest_framework import serializers

from core.subjects import SUBJECT_NAMES, normalize_grade, normalize_subject
from core.exceptions import FileTooLargeError, UnsupportedFileTypeError


IMAGE_SIGNATURES = {
    "image/png": lambda header: header.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": lambda header: header.startswith(b"\xff\xd8\xff"),
    "image/webp": lambda header: (
        len(header) >= 12
        and header.startswith(b"RIFF")
        and header[8:12] == b"WEBP"
    ),
}
IMAGE_EXTENSIONS = {
    "image/png": {".png"},
    "image/jpeg": {".jpg", ".jpeg", ".jfif", ".jpe"},
    "image/webp": {".webp"},
}


class WrongQuestionUploadSerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    subject = serializers.CharField(max_length=32)
    grade = serializers.CharField(allow_blank=False, max_length=16)
    image = serializers.FileField(allow_empty_file=False)

    def validate_subject(self, value):
        code = normalize_subject(value)
        if code not in SUBJECT_NAMES:
            raise serializers.ValidationError("请选择支持的学科。")
        return code

    def validate_grade(self, value):
        code = normalize_grade(value)
        if not code:
            raise serializers.ValidationError("请选择初一至高三的年级。")
        return code

    def validate_image(self, uploaded_file):
        max_size = getattr(settings, "WRONG_QUESTION_MAX_FILE_SIZE", 10 * 1024 * 1024)
        if uploaded_file.size > max_size:
            raise FileTooLargeError(
                f"wrong-question image exceeds the {max_size}-byte limit"
            )

        allowed_types = set(
            getattr(
                settings,
                "WRONG_QUESTION_ALLOWED_CONTENT_TYPES",
                ["image/jpeg", "image/png", "image/webp"],
            )
        )
        content_type = (getattr(uploaded_file, "content_type", "") or "").partition(";")[0].strip().lower()
        content_type = {"image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/x-png": "image/png"}.get(content_type, content_type)
        try:
            header = uploaded_file.read(16)
            uploaded_file.seek(0)
        except (AttributeError, OSError) as exc:
            raise UnsupportedFileTypeError(
                "wrong-question image could not be inspected"
            ) from exc
        detected = next((mime for mime, valid in IMAGE_SIGNATURES.items() if valid(header)), None)
        if detected not in allowed_types or content_type not in {detected, "", "application/octet-stream"}:
            raise UnsupportedFileTypeError(
                "wrong-question file content does not match its declared image type"
            )
        uploaded_file.content_type = detected
        suffix = Path(uploaded_file.name).suffix.lower()
        if not suffix:
            uploaded_file.name += {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[detected]
        elif suffix not in IMAGE_EXTENSIONS[detected]:
            raise UnsupportedFileTypeError("wrong-question filename does not match the image format")
        return uploaded_file


class WrongQuestionConfirmSerializer(serializers.Serializer):
    stem_html = serializers.CharField(allow_blank=False)
    stem_text = serializers.CharField(required=False, allow_blank=False, max_length=30000)
    topic = serializers.CharField(required=False, allow_blank=True, max_length=120)
    error_type = serializers.CharField(required=False, allow_blank=True, max_length=64)
    answer_text = serializers.CharField(required=False, allow_blank=True, max_length=30000)
    analysis_text = serializers.CharField(required=False, allow_blank=True, max_length=30000)
    question_type = serializers.CharField(
        required=False,
        allow_blank=False,
        max_length=64,
    )
    knowledge_point_ids = serializers.ListField(
        child=serializers.CharField(allow_blank=False, max_length=64),
        allow_empty=True,
    )


class ExplanationNextSerializer(serializers.Serializer):
    current_step_index = serializers.IntegerField(min_value=0)
    student_input = serializers.CharField(required=False, allow_blank=True, default="")
    mode = serializers.ChoiceField(choices=["hint", "check", "explain", "summary"])


class PracticeRecommendationQuerySerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    knowledge_point_id = serializers.CharField(required=False, allow_blank=True, max_length=64)
    limit = serializers.IntegerField(required=False, min_value=1, max_value=50, default=5)


class PracticeProgressQuerySerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    recent_limit = serializers.IntegerField(required=False, min_value=1, max_value=50, default=8)


class PracticeHistoryQuerySerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    limit = serializers.IntegerField(required=False, min_value=1, max_value=100, default=20)
    offset = serializers.IntegerField(required=False, min_value=0, default=0)
    knowledge_point_id = serializers.CharField(required=False, allow_blank=True, max_length=64)
    is_correct = serializers.BooleanField(required=False, allow_null=True, default=None)


class PersonalReportQuerySerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    recent_limit = serializers.IntegerField(required=False, min_value=1, max_value=50, default=8)


class PracticeAnswerRequestSerializer(serializers.Serializer):
    student_id = serializers.CharField(allow_blank=False, max_length=64)
    bank_question_id = serializers.CharField(allow_blank=False, max_length=64)
    answer_text = serializers.CharField(allow_blank=False, max_length=10000)
    is_correct = serializers.BooleanField(required=False)
    used_seconds = serializers.IntegerField(min_value=0, max_value=86_400)

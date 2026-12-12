from __future__ import annotations

import json
import secrets
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from campus_p2.contracts.p2 import P2ExamAnalysis


class P2SQLiteStore:
    """Small durable store for the local P2 demo service."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init()

    def init(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS exams (
                    exam_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    files_json TEXT NOT NULL,
                    structure_json TEXT,
                    analysis_json TEXT,
                    warnings_json TEXT NOT NULL,
                    jobs_json TEXT,
                    p1_parse_json TEXT,
                    lesson_plans_json TEXT,
                    practice_packs_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS exam_files (
                    file_id TEXT PRIMARY KEY,
                    exam_id TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    content BLOB NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS diagnostics (
                    diagnostic_id TEXT PRIMARY KEY,
                    exam_id TEXT NOT NULL,
                    request_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event TEXT NOT NULL,
                    resource_type TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS teacher_papers (
                    paper_id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    teacher_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    request_hash TEXT NOT NULL,
                    summary_json TEXT NOT NULL,
                    contents_json TEXT NOT NULL,
                    UNIQUE (tenant_id, teacher_id, request_id)
                );
                CREATE INDEX IF NOT EXISTS teacher_papers_by_owner
                    ON teacher_papers (tenant_id, teacher_id, created_at DESC);
                CREATE TABLE IF NOT EXISTS paper_student_barcodes (
                    paper_id TEXT NOT NULL REFERENCES teacher_papers(paper_id),
                    class_id TEXT NOT NULL,
                    student_id TEXT NOT NULL,
                    code TEXT NOT NULL UNIQUE,
                    PRIMARY KEY (paper_id, class_id, student_id)
                );
                CREATE TABLE IF NOT EXISTS teacher_paper_files (
                    paper_id TEXT NOT NULL REFERENCES teacher_papers(paper_id),
                    slot TEXT NOT NULL,
                    content BLOB NOT NULL,
                    PRIMARY KEY (paper_id, slot)
                );
                CREATE TABLE IF NOT EXISTS paper_sheet_editions (
                    version TEXT PRIMARY KEY,
                    paper_id TEXT NOT NULL REFERENCES teacher_papers(paper_id),
                    layout_json TEXT NOT NULL,
                    pages_json TEXT NOT NULL,
                    current INTEGER NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS current_sheet_by_paper
                    ON paper_sheet_editions(paper_id) WHERE current=1;
                """
            )
            self._ensure_column(conn, "exams", "practice_packs_json", "TEXT")

    def load_all(self) -> tuple[dict[str, dict], dict[str, dict], dict[str, dict]]:
        exams: dict[str, dict] = {}
        files: dict[str, dict] = {}
        diagnostics: dict[str, dict] = {}
        with self._connect() as conn:
            for row in conn.execute("SELECT * FROM exams"):
                analysis_payload = _loads(row["analysis_json"], None)
                exam = {
                    "exam_id": row["exam_id"],
                    "status": row["status"],
                    "payload": _loads(row["payload_json"], {}),
                    "files": _loads(row["files_json"], {}),
                    "analysis": P2ExamAnalysis.model_validate(analysis_payload) if analysis_payload else None,
                    "structure": _loads(row["structure_json"], None),
                    "warnings": _loads(row["warnings_json"], []),
                    "jobs": _loads(row["jobs_json"], []),
                    "p1_parse": _loads(row["p1_parse_json"], None),
                    "lesson_plans": _loads(row["lesson_plans_json"], {}),
                    "practice_packs": _loads(row["practice_packs_json"], []),
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                }
                exams[row["exam_id"]] = exam

            for row in conn.execute("SELECT * FROM exam_files"):
                files[row["file_id"]] = {
                    "exam_id": row["exam_id"],
                    "file_type": row["file_type"],
                    "metadata": _loads(row["metadata_json"], {}),
                    "content": bytes(row["content"]),
                    "created_at": row["created_at"],
                }

            for row in conn.execute("SELECT * FROM diagnostics"):
                diagnostics[row["diagnostic_id"]] = {
                    "exam_id": row["exam_id"],
                    "request": _loads(row["request_json"], {}),
                    "created_at": row["created_at"],
                }
        return exams, files, diagnostics

    def save_exam(self, exam: dict) -> None:
        now = _now()
        created_at = exam.get("created_at") or now
        exam["created_at"] = created_at
        exam["updated_at"] = now
        analysis = exam.get("analysis")
        analysis_payload = analysis.model_dump(mode="json") if isinstance(analysis, P2ExamAnalysis) else analysis
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO exams (
                    exam_id, status, payload_json, files_json, structure_json, analysis_json,
                    warnings_json, jobs_json, p1_parse_json, lesson_plans_json,
                    practice_packs_json, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(exam_id) DO UPDATE SET
                    status=excluded.status,
                    payload_json=excluded.payload_json,
                    files_json=excluded.files_json,
                    structure_json=excluded.structure_json,
                    analysis_json=excluded.analysis_json,
                    warnings_json=excluded.warnings_json,
                    jobs_json=excluded.jobs_json,
                    p1_parse_json=excluded.p1_parse_json,
                    lesson_plans_json=excluded.lesson_plans_json,
                    practice_packs_json=excluded.practice_packs_json,
                    updated_at=excluded.updated_at
                """,
                (
                    exam["exam_id"],
                    exam.get("status", "draft"),
                    _dumps(exam.get("payload", {})),
                    _dumps(exam.get("files", {})),
                    _dumps(exam.get("structure")),
                    _dumps(analysis_payload),
                    _dumps(exam.get("warnings", [])),
                    _dumps(exam.get("jobs", [])),
                    _dumps(exam.get("p1_parse")),
                    _dumps(exam.get("lesson_plans", {})),
                    _dumps(exam.get("practice_packs", [])),
                    created_at,
                    now,
                ),
            )
        self.record_event("exam_saved", "exam", exam["exam_id"], {"status": exam.get("status", "draft")})

    def save_file(self, file_record: dict) -> None:
        metadata = file_record["metadata"]
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO exam_files (file_id, exam_id, file_type, metadata_json, content, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(file_id) DO UPDATE SET
                    metadata_json=excluded.metadata_json,
                    content=excluded.content
                """,
                (
                    metadata["file_id"],
                    file_record["exam_id"],
                    file_record["file_type"],
                    _dumps(metadata),
                    file_record["content"],
                    file_record.get("created_at") or _now(),
                ),
            )
        self.record_event(
            "file_saved",
            "file",
            metadata["file_id"],
            {"exam_id": file_record["exam_id"], "file_type": file_record["file_type"]},
        )

    def save_diagnostic(self, diagnostic_id: str, diagnostic: dict) -> None:
        created_at = diagnostic.get("created_at") or _now()
        diagnostic["created_at"] = created_at
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO diagnostics (diagnostic_id, exam_id, request_json, created_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(diagnostic_id) DO UPDATE SET request_json=excluded.request_json
                """,
                (
                    diagnostic_id,
                    diagnostic["exam_id"],
                    _dumps(diagnostic.get("request", {})),
                    created_at,
                ),
            )
        self.record_event("diagnostic_saved", "diagnostic", diagnostic_id, {"exam_id": diagnostic["exam_id"]})

    def delete_exam(self, exam_id: str, *, file_ids: list[str] | None = None, diagnostic_ids: list[str] | None = None) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM exams WHERE exam_id = ?", (exam_id,))
            if file_ids:
                placeholders = ",".join("?" for _ in file_ids)
                conn.execute(f"DELETE FROM exam_files WHERE file_id IN ({placeholders})", tuple(file_ids))
            conn.execute("DELETE FROM diagnostics WHERE exam_id = ?", (exam_id,))

    def record_event(self, event: str, resource_type: str, resource_id: str, payload: dict | None = None) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (event, resource_type, resource_id, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (event, resource_type, resource_id, _dumps(payload or {}), _now()),
            )

    def list_events(
        self,
        *,
        limit: int = 50,
        event: str = "",
        resource_type: str = "",
        resource_id: str = "",
        tenant_id: str = "",
        actor_id: str = "",
        actor_role: str = "",
    ) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 200))
        clauses = []
        params: list[Any] = []
        for key, value in (("tenant_id", tenant_id), ("actor_id", actor_id), ("actor_role", actor_role)):
            if value:
                clauses.append(f"json_extract(payload_json, '$.{key}') = ?")
                params.append(value)
        if event:
            clauses.append("event = ?")
            params.append(event)
        if resource_type:
            clauses.append("resource_type = ?")
            params.append(resource_type)
        if resource_id:
            clauses.append("resource_id = ?")
            params.append(resource_id)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT id, event, resource_type, resource_id, payload_json, created_at
                FROM audit_logs
                {where_sql}
                ORDER BY id DESC
                LIMIT ?
                """,
                (*params, limit),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "event": row["event"],
                "resource_type": row["resource_type"],
                "resource_id": row["resource_id"],
                "payload": _loads(row["payload_json"], {}),
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    def now(self) -> str:
        return _now()

    def list_teacher_papers(self, tenant: str, teacher: str) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                """SELECT summary_json FROM teacher_papers WHERE tenant_id=? AND teacher_id=?
                   ORDER BY created_at DESC, paper_id DESC""", (tenant, teacher),
            )
            return [json.loads(row["summary_json"]) for row in rows]

    def get_teacher_paper(self, tenant: str, teacher: str, paper_id: str) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                """SELECT summary_json, contents_json FROM teacher_papers
                   WHERE tenant_id=? AND teacher_id=? AND paper_id=?""", (tenant, teacher, paper_id),
            ).fetchone()
        return _paper_snapshot(row) if row else None

    def teacher_paper_request(self, tenant: str, teacher: str, request_id: str) -> tuple[str, dict] | None:
        with self._connect() as conn:
            row = conn.execute(
                """SELECT request_hash, summary_json, contents_json FROM teacher_papers
                   WHERE tenant_id=? AND teacher_id=? AND request_id=?""", (tenant, teacher, request_id),
            ).fetchone()
        return (row["request_hash"], _paper_snapshot(row)) if row else None

    def save_teacher_paper(self, tenant: str, teacher: str, request_id: str, request_hash: str,
                           summary: dict, contents: dict, *, originals: dict[str, bytes] | None = None) -> tuple[str, dict]:
        with self._connect() as conn:
            inserted = conn.execute(
                """INSERT INTO teacher_papers
                   (paper_id, tenant_id, teacher_id, created_at, request_id, request_hash, summary_json, contents_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id, teacher_id, request_id) DO NOTHING""",
                (summary["id"], tenant, teacher, summary["created_at"], request_id, request_hash,
                 _dumps(summary), _dumps(contents)),
            )
            if inserted.rowcount and originals:
                conn.executemany(
                    "INSERT INTO teacher_paper_files (paper_id, slot, content) VALUES (?, ?, ?)",
                    [(summary["id"], slot, data) for slot, data in originals.items()],
                )
            row = conn.execute(
                """SELECT request_hash, summary_json, contents_json FROM teacher_papers
                   WHERE tenant_id=? AND teacher_id=? AND request_id=?""", (tenant, teacher, request_id),
            ).fetchone()
            return row["request_hash"], _paper_snapshot(row)

    def paper_barcodes(self, tenant: str, teacher: str, paper_id: str, class_id: str,
                       *, issue_for: tuple[str, ...] = ()) -> dict[str, str]:
        """Return student -> code for one owned paper and class. Reprints never change codes."""
        with self._connect() as conn:
            if issue_for:
                conn.execute("BEGIN IMMEDIATE")
            if not conn.execute(
                "SELECT 1 FROM teacher_papers WHERE paper_id=? AND tenant_id=? AND teacher_id=?",
                (paper_id, tenant, teacher),
            ).fetchone():
                return {}
            codes = dict(conn.execute(
                "SELECT student_id,code FROM paper_student_barcodes WHERE paper_id=? AND class_id=?",
                (paper_id, class_id),
            ))
            for student_id in issue_for:
                if student_id in codes:
                    continue
                # Code 128 subset C packs two digits per symbol. The random
                # payload never contains the student's account ID or name.
                while True:
                    code = f"71{secrets.randbelow(10**16):016d}"
                    saved = conn.execute(
                        """INSERT INTO paper_student_barcodes(paper_id,class_id,student_id,code)
                           VALUES(?,?,?,?) ON CONFLICT(code) DO NOTHING""",
                        (paper_id, class_id, student_id, code),
                    )
                    if saved.rowcount:
                        codes[student_id] = code
                        break
        return codes

    def paper_file(self, tenant: str, teacher: str, paper_id: str, slot: str) -> bytes | None:
        with self._connect() as conn:
            row = conn.execute(
                """SELECT f.content FROM teacher_paper_files f JOIN teacher_papers p ON p.paper_id=f.paper_id
                   WHERE p.tenant_id=? AND p.teacher_id=? AND p.paper_id=? AND f.slot=?""",
                (tenant, teacher, paper_id, slot),
            ).fetchone()
            return row["content"] if row else None

    def paper_sheet(self, tenant: str, teacher: str, *, paper_id: str = "", version: str = "") -> dict | None:
        """A printed version is an identifier, never a credential."""
        with self._connect() as conn:
            row = conn.execute("""
                SELECT s.* FROM paper_sheet_editions s JOIN teacher_papers p ON p.paper_id=s.paper_id
                WHERE p.tenant_id=? AND p.teacher_id=? AND (?='' OR s.paper_id=?)
                  AND ((?='' AND s.current=1) OR s.version=?)
            """, (tenant, teacher, paper_id, paper_id, version, version)).fetchone()
        return _sheet_snapshot(row) if row else None

    def save_paper_sheet(self, edition: dict, expected: str | None) -> dict | None:
        """Make a version current atomically. Keep earlier geometries for already printed sheets."""
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            current = conn.execute(
                "SELECT * FROM paper_sheet_editions WHERE paper_id=? AND current=1",
                (edition["paper_id"],),
            ).fetchone()
            if current and (expected is None or current["version"] == edition["version"]):
                return _sheet_snapshot(current)
            if (current["version"] if current else None) != expected:
                return None
            if current:
                conn.execute("UPDATE paper_sheet_editions SET current=0 WHERE version=?", (expected,))
            conn.execute("""
                INSERT INTO paper_sheet_editions(version,paper_id,layout_json,pages_json,current)
                VALUES(?,?,?,?,1) ON CONFLICT(version) DO UPDATE SET current=1
            """, (edition["version"], edition["paper_id"], _dumps(edition["layout"]), _dumps(edition["pages"])))
            return edition

    @staticmethod
    def _ensure_column(conn: sqlite3.Connection, table: str, column: str, column_type: str) -> None:
        columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
        if column not in columns:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {column_type}")

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.row_factory = sqlite3.Row
            yield conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _paper_snapshot(row: sqlite3.Row) -> dict:
    return {**json.loads(row["summary_json"]), **json.loads(row["contents_json"])}


def _sheet_snapshot(row: sqlite3.Row) -> dict:
    return {"paper_id": row["paper_id"], "version": row["version"],
            "layout": json.loads(row["layout_json"]), "pages": json.loads(row["pages_json"])}


def _loads(value: str | None, default: Any) -> Any:
    if value in (None, ""):
        return default
    return json.loads(value)


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

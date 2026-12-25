"""Database tables. audit_events, feedback, status_changes and priority_records are append-only
(database triggers in the first migration refuse UPDATE and DELETE)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, utcnow

ROLES = ("analyst", "lead", "admin")
REVIEW_STATUSES = ("Unreviewed", "In Review", "Reviewed")


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(16))
    password_hash: Mapped[str] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(16), default="Active")  # Active | Deactivated (never deleted)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_sign_in_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    preferences: Mapped[str] = mapped_column(Text, default="{}", server_default="{}")  # JSON: display options
    # C-AV-06: the scoring this user's queue is ordered by; a later re-score waits until they press Refresh.
    queue_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class UserSession(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    csrf_token: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_activity_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    end_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    user: Mapped[User] = relationship()


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    time: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    category: Mapped[str] = mapped_column(String(16), index=True)  # review | system
    event: Mapped[str] = mapped_column(String(48), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    username: Mapped[str] = mapped_column(String(64))  # snapshot; "System" or the typed name for failed sign-ins
    target: Mapped[str | None] = mapped_column(String(120), nullable=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    round_id: Mapped[int | None] = mapped_column(ForeignKey("review_rounds.id"), nullable=True)
    before: Mapped[str | None] = mapped_column(String(120), nullable=True)  # value before the change (PUM 4.12.2)
    after: Mapped[str | None] = mapped_column(String(120), nullable=True)


class ImportBatch(Base):
    __tablename__ = "imports"
    id: Mapped[int] = mapped_column(primary_key=True)
    file_name: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(255))
    # Provenance copied from the approved import source at upload time (A01-FR08, NFR-INT-06).
    source_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    security_onion_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    suricata_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ruleset: Mapped[str | None] = mapped_column(String(200), nullable=True)
    replay_procedure: Mapped[str | None] = mapped_column(String(500), nullable=True)
    batch_label: Mapped[str | None] = mapped_column(String(8), nullable=True)
    zone_map_version: Mapped[str] = mapped_column(String(32))
    weights_version: Mapped[str] = mapped_column(String(32))
    imported_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    imported_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    imported: Mapped[int] = mapped_column(Integer, default=0)
    rejected: Mapped[int] = mapped_column(Integer, default=0)
    duplicates: Mapped[int] = mapped_column(Integer, default=0)
    non_alert: Mapped[int] = mapped_column(Integer, default=0)
    unknown_zone: Mapped[int] = mapped_column(Integer, default=0)
    importer: Mapped[User] = relationship()
    issues: Mapped[list[ImportIssue]] = relationship(back_populates="batch", order_by="ImportIssue.line")


class ImportIssue(Base):
    __tablename__ = "import_issues"
    id: Mapped[int] = mapped_column(primary_key=True)
    import_id: Mapped[int] = mapped_column(ForeignKey("imports.id"), index=True)
    line: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(16))  # rejected | unknown_zone
    reason: Mapped[str] = mapped_column(String(255))
    content: Mapped[str] = mapped_column(Text)  # original line, truncated to 2,000 characters
    batch: Mapped[ImportBatch] = relationship(back_populates="issues")


class Alert(Base):
    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    dedup_key: Mapped[str] = mapped_column(String(160), unique=True)  # flow_id | signature_id | timestamp
    event_time: Mapped[datetime] = mapped_column(DateTime, index=True)
    flow_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    signature_id: Mapped[int] = mapped_column(BigInteger, index=True)
    signature: Mapped[str] = mapped_column(String(512))
    category: Mapped[str] = mapped_column(String(255), index=True)
    severity: Mapped[int] = mapped_column(Integer, index=True)
    protocol: Mapped[str] = mapped_column(String(16))
    app_proto: Mapped[str | None] = mapped_column(String(32), nullable=True)
    src_ip: Mapped[str] = mapped_column(String(64))
    src_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dest_ip: Mapped[str] = mapped_column(String(64))
    dest_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    src_zone: Mapped[str] = mapped_column(String(64))
    dest_zone: Mapped[str] = mapped_column(String(64))
    raw_eve: Mapped[str] = mapped_column(Text)  # the line exactly as received (A-IN-05)
    import_id: Mapped[int] = mapped_column(ForeignKey("imports.id"), index=True)
    batch_label: Mapped[str | None] = mapped_column(String(8), nullable=True, index=True)
    review_status: Mapped[str] = mapped_column(String(16), default="Unreviewed", index=True)
    s_base: Mapped[float] = mapped_column(Float, index=True)
    severity_factor: Mapped[float] = mapped_column(Float)
    category_factor: Mapped[float] = mapped_column(Float)
    recurrence_factor: Mapped[float] = mapped_column(Float)
    recurrence_count: Mapped[int] = mapped_column(Integer)
    weights_version: Mapped[str] = mapped_column(String(32))
    # Calculated priority (C-RP-01). Without an active model S_final = S_base.
    s_final: Mapped[float | None] = mapped_column(Float, index=True, nullable=True)  # always written by the app
    s_final_raw: Mapped[float | None] = mapped_column(Float, nullable=True)
    prev_s_final: Mapped[float | None] = mapped_column(Float, nullable=True)
    a_learned: Mapped[float | None] = mapped_column(Float, nullable=True)
    a_raw: Mapped[float | None] = mapped_column(Float, nullable=True)
    p_threat: Mapped[float | None] = mapped_column(Float, nullable=True)
    leaf_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    leaf_support: Mapped[int | None] = mapped_column(Integer, nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # Manual priority override by a Senior Analyst (C-RP-04): the queue uses it, S_final is kept for evaluation.
    override_priority: Mapped[float | None] = mapped_column(Float, nullable=True)
    override_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    override_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    override_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    import_batch: Mapped[ImportBatch] = relationship()

    @property
    def effective_priority(self) -> float | None:
        return self.override_priority if self.override_priority is not None else self.s_final

    __table_args__ = (
        Index("ix_alerts_similar", "signature_id", "src_zone", "protocol", "event_time"),
    )

    @property
    def ref(self) -> str:
        return f"#{self.id}"


class StatusChange(Base):
    __tablename__ = "status_changes"
    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    previous: Mapped[str | None] = mapped_column(String(16), nullable=True)
    new: Mapped[str] = mapped_column(String(16))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    username: Mapped[str] = mapped_column(String(64))
    time: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PriorityRecord(Base):
    __tablename__ = "priority_records"
    __table_args__ = (Index("ix_priority_records_event_time", "event", "time"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    time: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    event: Mapped[str] = mapped_column(String(32))  # imported | model activated | ... (C-RP-03)
    s_base: Mapped[float] = mapped_column(Float)
    a_learned: Mapped[float | None] = mapped_column(Float, nullable=True)
    s_final: Mapped[float] = mapped_column(Float)
    model_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    weights_version: Mapped[str] = mapped_column(String(32))
    override: Mapped[float | None] = mapped_column(Float, nullable=True)  # manual override in force after this record
    reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    username: Mapped[str | None] = mapped_column(String(64), nullable=True)


class ReviewRound(Base):
    __tablename__ = "review_rounds"
    id: Mapped[int] = mapped_column(primary_key=True)
    label: Mapped[str] = mapped_column(String(16), unique=True)
    batch_label: Mapped[str] = mapped_column(String(8), unique=True)
    status: Mapped[str] = mapped_column(String(8), default="Open")  # Open | Closed (never reopened)
    opened_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    opened_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    closed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    sample_seed: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    sample_share: Mapped[float | None] = mapped_column(Float, nullable=True)


class RoundSample(Base):
    """Alerts picked at random for independent double review (B-SF-03). Append-only."""
    __tablename__ = "round_samples"
    id: Mapped[int] = mapped_column(primary_key=True)
    round_id: Mapped[int] = mapped_column(ForeignKey("review_rounds.id"), index=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)


class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    analyst_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    analyst_username: Mapped[str] = mapped_column(String(64))
    classification: Mapped[str] = mapped_column(String(32))
    reason_code: Mapped[str] = mapped_column(String(64))
    notes: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[str | None] = mapped_column(String(8), nullable=True)
    record_type: Mapped[str] = mapped_column(String(24))  # Original | Revision | Independent review | Adjudication
    revision_of: Mapped[int | None] = mapped_column(ForeignKey("feedback.id"), nullable=True)
    round_id: Mapped[int | None] = mapped_column(ForeignKey("review_rounds.id"), nullable=True, index=True)
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    source: Mapped[str] = mapped_column(String(8), default="ui", server_default="ui")  # ui | csv
    review_round: Mapped[ReviewRound | None] = relationship()


class Checkpoint(Base):
    """Snapshot of eligible feedback at a cutoff (B-RP-03). Append-only."""
    __tablename__ = "checkpoints"
    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[str] = mapped_column(String(16), unique=True)
    cutoff: Mapped[datetime] = mapped_column(DateTime)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    labels: Mapped[int] = mapped_column(Integer)
    confirmed_threat: Mapped[int] = mapped_column(Integer)
    false_positive: Mapped[int] = mapped_column(Integer)
    excluded: Mapped[str] = mapped_column(Text)  # JSON counts by reason


class CheckpointLabel(Base):
    __tablename__ = "checkpoint_labels"
    id: Mapped[int] = mapped_column(primary_key=True)
    checkpoint_id: Mapped[int] = mapped_column(ForeignKey("checkpoints.id"), index=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"))
    label: Mapped[str] = mapped_column(String(32))
    feedback_id: Mapped[int] = mapped_column(ForeignKey("feedback.id"))


class ModelVersion(Base):
    """One training run (C-LN-01/02). Runs that could not train keep their reason and no version."""
    __tablename__ = "model_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[str | None] = mapped_column(String(16), unique=True, nullable=True)
    checkpoint_id: Mapped[int] = mapped_column(ForeignKey("checkpoints.id"))
    status: Mapped[str] = mapped_column(String(48))
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    train_labels: Mapped[int] = mapped_column(Integer, default=0)
    validation_labels: Mapped[int] = mapped_column(Integer, default=0)
    metrics: Mapped[str] = mapped_column(Text, default="{}")      # JSON
    parameters: Mapped[str] = mapped_column(Text, default="{}")   # JSON
    artifact_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    active: Mapped[bool] = mapped_column(Boolean, default=False)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkpoint: Mapped[Checkpoint] = relationship()
    artifact: Mapped["ModelArtifact | None"] = relationship(back_populates="model", uselist=False)


class ModelArtifact(Base):
    """The trained tree as JSON, kept in the database so hosted instances (no lasting disk) can load it.
    Append-only: a database trigger refuses UPDATE and DELETE (NFR-SEC-14, C-LN-02)."""
    __tablename__ = "model_artifacts"
    id: Mapped[int] = mapped_column(primary_key=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_versions.id"), unique=True)
    data: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    model: Mapped[ModelVersion] = relationship(back_populates="artifact")


class BatchRanking(Base):
    """A batch ranked by the active model (or the baseline) before it is reviewed (WBS 8.8)."""
    __tablename__ = "batch_rankings"
    id: Mapped[int] = mapped_column(primary_key=True)
    batch_label: Mapped[str] = mapped_column(String(8), index=True)
    model_version: Mapped[str] = mapped_column(String(16))  # "baseline" when no model is active
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    alerts: Mapped[int] = mapped_column(Integer)


class RankingEntry(Base):
    __tablename__ = "ranking_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    ranking_id: Mapped[int] = mapped_column(ForeignKey("batch_rankings.id"), index=True)
    rank: Mapped[int] = mapped_column(Integer)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"))
    severity: Mapped[int] = mapped_column(Integer)
    s_base: Mapped[float] = mapped_column(Float)
    s_final: Mapped[float] = mapped_column(Float)


class SystemState(Base):
    __tablename__ = "system_state"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class Assignment(Base):
    """A Needs Investigation alert assigned to a Security Analyst (B-FH-03). Append-only; the latest row is current."""
    __tablename__ = "assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    analyst_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    analyst_username: Mapped[str] = mapped_column(String(64))
    assigned_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GroupDecision(Base):
    """Approve or reject a candidate recurring group (C-AV-08). Append-only; the latest decision per pattern counts."""
    __tablename__ = "group_decisions"
    id: Mapped[int] = mapped_column(primary_key=True)
    pattern: Mapped[str] = mapped_column(String(300), index=True)
    signature_id: Mapped[int] = mapped_column(BigInteger)
    src_zone: Mapped[str] = mapped_column(String(64))
    protocol: Mapped[str] = mapped_column(String(16))
    decision: Mapped[str] = mapped_column(String(16))  # Approved | Rejected
    reason: Mapped[str] = mapped_column(String(500))
    alerts: Mapped[int] = mapped_column(Integer)
    fp_labels: Mapped[int] = mapped_column(Integer)
    decided_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class FeedbackFlag(Base):
    """Feedback a rule flagged as suspicious (NFR-SEC-13). Its records stay out of learning until cleared."""
    __tablename__ = "feedback_flags"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    rule: Mapped[str] = mapped_column(String(32))
    reviewer: Mapped[str] = mapped_column(String(64), index=True)
    pattern: Mapped[str] = mapped_column(String(300))
    records: Mapped[str] = mapped_column(Text)  # JSON list of feedback ids
    raised_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class FlagDecision(Base):
    __tablename__ = "flag_decisions"
    id: Mapped[int] = mapped_column(primary_key=True)
    flag_id: Mapped[int] = mapped_column(ForeignKey("feedback_flags.id"), index=True)
    decision: Mapped[str] = mapped_column(String(16))  # Cleared | Excluded
    reason: Mapped[str] = mapped_column(String(500))
    decided_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GroundTruthFile(Base):
    """An uploaded ground-truth label file (LYCOS-IDS2017). Used only by Evaluation, never for training (B-RP-02)."""
    __tablename__ = "ground_truth_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    file_name: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64))
    rows: Mapped[int] = mapped_column(Integer)
    matched: Mapped[int] = mapped_column(Integer)
    ambiguous: Mapped[int] = mapped_column(Integer)
    uploaded_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class GroundTruth(Base):
    __tablename__ = "ground_truth"
    id: Mapped[int] = mapped_column(primary_key=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("ground_truth_files.id"))
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    label: Mapped[str] = mapped_column(String(16))  # malicious | benign
    matched_by: Mapped[str] = mapped_column(String(16))  # flow_id | five_tuple


class EvaluationRun(Base):
    __tablename__ = "evaluation_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    batch: Mapped[str] = mapped_column(String(8))
    model_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    weights_version: Mapped[str] = mapped_column(String(32))
    ground_truth_file: Mapped[int] = mapped_column(ForeignKey("ground_truth_files.id"))
    results: Mapped[str] = mapped_column(Text)
    created_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class WeightVersion(Base):
    """One saved set of baseline weights (C-SC-02, P-10). Each save adds a version (w1, w2, …) that applies only to
    alerts imported afterwards; earlier alerts keep their S_base and weights version. Append-only (database trigger)."""
    __tablename__ = "weight_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[str] = mapped_column(String(16), unique=True)
    severity: Mapped[float] = mapped_column(Float)
    category: Mapped[float] = mapped_column(Float)
    recurrence: Mapped[float] = mapped_column(Float)
    created_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    @property
    def weights(self) -> dict:
        return {"severity": self.severity, "category": self.category, "recurrence": self.recurrence}


class ZoneMapVersion(Base):
    """One saved version of the subnet → zone map (A-IN-06). Each save adds a version (z1, z2, …); a version is
    never changed, so every import can point at the exact map it used. Append-only (database trigger)."""
    __tablename__ = "zone_maps"
    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[str] = mapped_column(String(16), unique=True)
    ranges: Mapped[str] = mapped_column(Text)   # JSON list of {"cidr", "zone"}
    changes: Mapped[str] = mapped_column(Text)  # JSON list of change descriptions
    created_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ImportSource(Base):
    """One saved description of the approved alert source (A01-FR07, A01-FR08, NFR-INT-06). Each save adds a version
    (s1, s2, …); an import copies the current version onto its own record. Append-only (database trigger)."""
    __tablename__ = "import_sources"
    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[str] = mapped_column(String(16), unique=True)
    source: Mapped[str] = mapped_column(String(255))
    security_onion_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    suricata_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ruleset: Mapped[str | None] = mapped_column(String(200), nullable=True)
    replay_procedure: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

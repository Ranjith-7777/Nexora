from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Literal
from uuid import UUID

Status = Literal["compatible", "incompatible", "unknown"]


@dataclass(frozen=True)
class Component:
    id: UUID
    name: str
    category: str
    attributes: dict[str, str]
    product_id: UUID | None = None
    placement: dict = field(default_factory=dict)


@dataclass(frozen=True)
class Finding:
    rule: str
    status: Status
    explanation: str
    items: tuple[UUID, ...]
    attributes: dict
    missing: tuple[str, ...] = ()


def outcome(rule, passed, items, message, attributes=None, missing=()):
    status = "unknown" if passed is None else "compatible" if passed else "incompatible"
    return Finding(
        rule,
        status,
        message,
        tuple(item.id for item in items),
        attributes or {},
        tuple(missing),
    )


def summary(findings: list[Finding]) -> Status:
    statuses = {finding.status for finding in findings}
    if "incompatible" in statuses:
        return "incompatible"
    if "unknown" in statuses or not statuses:
        return "unknown"
    return "compatible"


def text(value: str | None) -> str | None:
    return " ".join(value.casefold().split()) or None if value else None


def tokens(value: str | None) -> set[str] | None:
    return (
        {token for item in value.split(",") if (token := text(item))} or None
        if value is not None
        else None
    )


def number(value, *, minimum=0) -> Decimal | None:
    try:
        parsed = Decimal(str(value))
        if parsed.is_finite() and minimum <= parsed <= 1_000_000:
            return parsed
    except (InvalidOperation, TypeError):
        pass
    return None


def whole(value, *, minimum=0) -> int | None:
    parsed = number(value, minimum=minimum)
    return int(parsed) if parsed is not None and parsed == int(parsed) else None

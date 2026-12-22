from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import Field, StrictInt

from .auth import Email
from .core import (
    Form,
    admin,
    audit,
    database,
    lane,
    limit,
    one,
    require,
    roles,
    rows,
    supervisor,
)

router = APIRouter()
record_staff = roles("admin", "manager", "records")
help_staff = roles("admin", "operator", "manager")


class Search(Form):
    lot: str = Field(default="", max_length=120)
    kind: Literal["", "Compact", "Auto", "Motorcycle", "Large"] = ""
    pageSize: Literal[10, 25, 50] = 25
    sort: Literal["recent", "oldest", "plate", "amount"] = "recent"
    term: str = Field(max_length=40)
    state: Literal["all", "active", "paid"]
    offset: StrictInt = Field(ge=0, le=100000)
    day: date | Literal[""]


class Contact(Email):
    body: str = Field(min_length=5, max_length=1000)


class Assistance(Form):
    gate: Literal["entry", "exit"]
    reason: Literal[
        "Ticket or scanner problem",
        "Lost ticket",
        "Payment problem",
        "Other gate problem",
    ]


class Reference(Form):
    id: UUID


@router.post("/records")
def records(data: Search, user=record_staff, db=database):
    order = {
        "recent": "entered DESC",
        "oldest": "entered ASC",
        "plate": "plate ASC",
        "amount": "received DESC NULLS LAST",
    }[data.sort]
    term = data.term.strip()
    found = db.execute(
        f"""SELECT s.id,s.ticket_number AS "ticketNumber",legacy_id,plate,bay,entered,exited,received,demo,b.lot,t.kind,EXISTS(SELECT FROM parkify.upi u WHERE u.stay=s.id AND u.payment IS NOT NULL) AS upi FROM parkify.stays s JOIN parkify.bays b ON b.code=s.bay JOIN parkify.tariffs t ON t.id=s.tariff_id
 WHERE (%(plate)s='' OR position(%(plate)s in plate)>0 OR s.id::text=%(term)s OR legacy_id::text=%(term)s OR s.ticket_number::text=%(term)s OR bay=%(plate)s)
 AND (%(state)s='all' OR (exited IS NULL)=(%(state)s='active'))
 AND (%(day)s='' OR (entered AT TIME ZONE 'Asia/Kolkata')::date=nullif(%(day)s,'')::date)
 AND (%(lot)s='' OR b.lot=%(lot)s) AND (%(kind)s='' OR t.kind=%(kind)s)
 ORDER BY {order},s.id LIMIT %(size)s OFFSET %(offset)s""",
        dict(
            data.model_dump(),
            plate=term.upper().replace(" ", "").replace("-", ""),
            term=term.lower(),
            day=str(data.day),
            size=data.pageSize + 1,
        ),
    ).fetchall()
    return {"items": found[: data.pageSize], "more": len(found) > data.pageSize}


@router.get("/activity")
def activity(user=supervisor, db=database):
    return rows(
        db,
        """SELECT a.action,a.created_at,s.bay FROM parkify.audit a
 LEFT JOIN parkify.stays s ON s.id::text=a.subject
 WHERE a.action IN ('enter','express','demo-exit','demo-card-exit','exit','lost-ticket','release-request')
 ORDER BY a.created_at DESC LIMIT 10""",
    )


@router.get("/report")
def report(end: date | None = None, user=supervisor, db=database):
    return rows(
        db,
        """WITH days AS (
 SELECT least(%s::date,(now() AT TIME ZONE 'Asia/Kolkata')::date) - n AS d FROM generate_series(0,6) AS n
 ), bounds AS (SELECT d, d::timestamp AT TIME ZONE 'Asia/Kolkata' AS start_at,
 (d+1)::timestamp AT TIME ZONE 'Asia/Kolkata' AS end_at FROM days)
 SELECT to_char(d,'YYYY-MM-DD') AS day,
 (SELECT count(*)::int FROM parkify.stays WHERE entered>=start_at AND entered<end_at) entries,
 (SELECT count(*)::int FROM parkify.stays WHERE exited>=start_at AND exited<end_at) exits,
 (SELECT count(*)::int FROM parkify.stays WHERE entered<least(end_at,now()) AND (exited IS NULL OR exited>=least(end_at,now()))) occupied,
 (SELECT coalesce(sum(received),0)::float8 FROM parkify.stays WHERE exited>=start_at AND exited<end_at) cash
 FROM bounds ORDER BY d DESC""",
        end,
    )


@router.post("/release")
def release(data: Reference, user=admin, db=database):
    with db.transaction():
        require(
            one(
                db,
                "SELECT id FROM parkify.stays WHERE id=%s AND exited>=now()-interval '5 minutes' FOR UPDATE",
                data.id,
            ),
            409,
            "Only recent receipts are eligible.",
        )
        if not one(
            db,
            "SELECT 1 FROM parkify.audit WHERE action='release-request' AND subject=%s",
            str(data.id),
        ):
            audit(db, user, "release-request", data.id)
    return {"simulated": True}


@router.post("/contact", status_code=201)
def contact(data: Contact, request: Request, db=database):
    limit(db, "contact:" + request.client.host, 4)
    require(len(data.body.strip()) >= 5, 400, "Please enter a longer message.")
    db.execute(
        "INSERT INTO parkify.messages(email,body) VALUES(%s,%s)",
        (data.email, data.body.strip()),
    )
    return {"ok": True}


@router.post("/assistance", status_code=201)
def assistance(data: Assistance, user=lane, db=database):
    limit(db, "help:" + str(user["id"]), 3)
    db.execute(
        "INSERT INTO parkify.messages(email,body,gate,requested_by) VALUES(%s,%s,%s,%s)",
        (user["username"] + "@parkify.invalid", data.reason, data.gate, user["id"]),
    )
    return {"ok": True}


@router.get("/assistance")
def requests(user=help_staff, db=database):
    return rows(
        db,
        "SELECT id,gate,body,created_at FROM parkify.messages WHERE gate IS NOT NULL AND NOT resolved ORDER BY created_at LIMIT 50",
    )


@router.get("/messages")
def messages(user=admin, db=database):
    return rows(
        db,
        "SELECT id,email,body,resolved FROM parkify.messages WHERE gate IS NULL AND NOT resolved ORDER BY created_at LIMIT 50",
    )


def close(db, user, id, gate):
    with db.transaction():
        result = db.execute(
            "UPDATE parkify.messages SET resolved=true WHERE id=%s AND (gate IS NOT NULL)=%s AND NOT resolved",
            (id, gate),
        )
        require(
            result.rowcount,
            409 if gate else 404,
            "Request already resolved or unavailable.",
        )
        audit(db, user, "resolve", id)
    return {"ok": True}


@router.post("/resolve")
def resolve(data: Reference, user=admin, db=database):
    return close(db, user, data.id, False)


@router.post("/assistance/resolve")
def resolve_gate(data: Reference, user=help_staff, db=database):
    return close(db, user, data.id, True)

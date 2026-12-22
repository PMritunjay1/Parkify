import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import Field, StrictBool, StrictInt

from .core import (
    Form,
    admin,
    audit,
    database,
    lane,
    limit,
    one,
    require,
    rows,
    supervisor,
)
from .plates import aliases, lookup_numbers, plate

router = APIRouter()
kinds = ("Compact", "Motorcycle", "Auto", "Large")


class Vehicle(Form):
    plate: str = Field(max_length=24)
    kind: Literal["Compact", "Motorcycle", "Auto", "Large"]


class Entry(Vehicle):
    key: UUID


class Express(Form):
    pass_id: UUID = Field(alias="pass")


class Lookup(Form):
    query: str = Field(max_length=40)


class Exit(Form):
    id: UUID
    key: UUID
    amount: StrictInt = Field(ge=0)
    lost: StrictBool


class Bay(Form):
    code: str = Field(min_length=1, max_length=40)
    closed: StrictBool


class PlateCheck(Form):
    plate: str = Field(max_length=24)


def active(db, number):
    return one(
        db,
        "SELECT 1 FROM parkify.stays WHERE plate=ANY(%s) AND exited IS NULL",
        aliases(number),
    )


def lock_plate(db, number):
    # Coordinate public pass preparation and admission, including different vehicle classes.
    db.execute("SELECT pg_advisory_xact_lock(4183,hashtext(%s))", (number,))


@router.post("/entry/check")
def check(data: PlateCheck, user=lane, db=database):
    return {"parked": bool(active(db, plate(data.plate)))}


# Reuse the public inventory for both totals and the map. A single SELECT
# sees one PostgreSQL snapshot, including when a gate is admitting a car.
PUBLIC_BAYS = """
    SELECT b.code, b.kind, b.lot, b.closed, s.id IS NOT NULL AS busy
    FROM parkify.bays b
    LEFT JOIN parkify.stays s ON s.bay=b.code AND s.exited IS NULL
"""
LOT_COUNTS = """
    SELECT c.*, json_build_object(
        'policy', t.policy, 'first', t.first_paise, 'next', t.next_paise,
        'lost', t.lost_paise, 'graceMinutes', t.grace_minutes,
        'dailyCap', t.daily_cap_paise, 'weeklyCap', t.weekly_cap_paise
    ) AS rate
    FROM (
        SELECT lot, kind, count(*) FILTER (WHERE NOT closed)::int AS total,
               count(*) FILTER (WHERE NOT closed AND NOT busy)::int AS free
        FROM inventory GROUP BY lot, kind
    ) c
    JOIN LATERAL (
        SELECT * FROM parkify.tariffs
        WHERE kind=c.kind AND starts_at<=now()
        ORDER BY starts_at DESC LIMIT 1
    ) t ON true
"""


def availability(db):
    return rows(
        db,
        f"WITH inventory AS ({PUBLIC_BAYS}) {LOT_COUNTS} ORDER BY c.lot, c.kind",
    )


def inventory(db, staff=False):
    private = ",s.plate,s.entered" if staff else ""
    return rows(
        db,
        f"""SELECT code,kind,lot,closed,s.id IS NOT NULL busy{private} FROM parkify.bays b
        LEFT JOIN parkify.stays s ON s.bay=b.code AND exited IS NULL ORDER BY lot,length(code),code""",
    )


@router.get("/lots")
def lots(db=database):
    return availability(db)


@router.get("/map")
def public_map(db=database):
    return inventory(db)


@router.get("/overview")
def overview(db=database):
    return one(
        db,
        f"""WITH inventory AS ({PUBLIC_BAYS}), totals AS ({LOT_COUNTS})
        SELECT
          (SELECT COALESCE(json_agg(t ORDER BY lot,kind), '[]') FROM totals t) AS lots,
          (SELECT COALESCE(json_agg(b ORDER BY lot,length(code),code), '[]')
           FROM inventory b) AS bays,
          statement_timestamp() AS updated""",
    )


@router.get("/bays")
def bays(user=supervisor, db=database):
    return inventory(db, True)


@router.post("/bays")
def change(data: Bay, user=admin, db=database):
    with db.transaction():
        require(
            one(db, "SELECT 1 FROM parkify.bays WHERE code=%s FOR UPDATE", data.code),
            404,
            "Bay not found.",
        )
        require(
            not one(
                db,
                "SELECT 1 FROM parkify.stays WHERE bay=%s AND exited IS NULL",
                data.code,
            ),
            409,
            "Cannot close an occupied bay.",
        )
        db.execute(
            "UPDATE parkify.bays SET closed=%s WHERE code=%s", (data.closed, data.code)
        )
        audit(db, user, "close-bay" if data.closed else "open-bay", data.code)
    return {"ok": True}


stay_query = """SELECT s.id,s.ticket_number AS "ticketNumber",plate,bay,lot,t.kind,entered,exited,received,penalty,demo,
 EXISTS(SELECT FROM parkify.upi WHERE stay=s.id AND payment IS NOT NULL) AS upi,
 json_build_object('policy',t.policy,'first',t.first_paise,'next',t.next_paise,'lost',t.lost_paise,
 'graceMinutes',t.grace_minutes,'dailyCap',t.daily_cap_paise,'weeklyCap',t.weekly_cap_paise) AS rate,
 coalesce(exited,statement_timestamp())::text AS "pricedAt",
 extract(epoch FROM (coalesce(exited,statement_timestamp())-entered))*1000000 AS micros
 FROM parkify.stays s JOIN parkify.bays b ON b.code=s.bay JOIN parkify.tariffs t ON t.id=s.tariff_id"""


def price(row):
    require(row, 404, "Ticket not found.")
    rate = row["rate"]
    legacy = rate["policy"] == "hourly_v1"
    elapsed = (int(row.pop("micros")) + (0 if legacy else 999)) // 1000
    free = elapsed < 60000 if legacy else elapsed <= rate["graceMinutes"] * 60000
    hours = 0 if free else (elapsed + 3599999) // 3600000
    base = 0 if free else rate["first"]
    extra = max(0, hours - 1)
    step = rate["next"]
    total = base + extra * step
    parking = total
    if not legacy and hours:
        window, cap = (
            (168, rate["weeklyCap"])
            if rate["policy"] == "weekly"
            else (24, rate["dailyCap"])
        )
        full, partial = divmod(max(0, hours - window), window)
        parking = (
            min(cap, base + min(extra, window - 1) * step)
            + full * min(cap, window * step)
            + min(cap, partial * step)
        )
    bill = {
        "elapsed": elapsed,
        "free": free,
        "base": base,
        "extraHours": extra,
        "discount": total - parking,
        "parking": parking,
    }
    return dict(
        row,
        breakdown=bill,
        lostFee=rate["lost"],
        due=parking if row["received"] is None else row["received"],
    )


def ticket(db, id):
    return price(one(db, stay_query + " WHERE s.id=%s", id))


@router.post("/prepare", status_code=201)
def prepare(data: Vehicle, request: Request, db=database):
    limit(db, "prepare:" + request.client.host, 12)
    number = plate(data.plate)
    with db.transaction():
        lock_plate(db, number)
        db.execute("DELETE FROM parkify.passes WHERE expires<=now()")
        require(
            not active(db, number),
            409,
            "This vehicle already has an active ticket. Complete checkout before registering again.",
        )
        return one(
            db,
            "INSERT INTO parkify.passes(plate,kind) VALUES(%s,%s) RETURNING id,expires",
            number,
            data.kind,
        )


@router.post("/entry", status_code=201)
def admit(data: Entry | Express, user=lane, db=database):
    with db.transaction():
        scan = isinstance(data, Express)
        if scan:
            record = one(
                db,
                "SELECT plate,kind,id AS key FROM parkify.passes WHERE id=%s AND expires>clock_timestamp()",
                data.pass_id,
            )
            require(
                record,
                410,
                "Pass expired or invalid. Prepare a new one or type the registration.",
            )
            data = Entry(**record)
        number = plate(data.plate)
        lock_plate(db, number)
        # A fresh statement after the class lock sees the previous committed allocation.
        db.execute(
            "SELECT pg_advisory_xact_lock(4182,%s::integer)", (kinds.index(data.kind),)
        )
        prior = one(
            db,
            "SELECT id,plate,admitted_by FROM parkify.stays WHERE entry_key=%s",
            data.key,
        )
        if prior:
            existing = ticket(db, prior["id"])
            require(
                prior["plate"] in aliases(number)
                and prior["admitted_by"] == user["id"]
                and existing["kind"] == data.kind,
                409,
                "Request key already used.",
            )
            require(
                not (scan and existing["exited"]),
                409,
                "Pass already used. Prepare a new pass.",
            )
            return {**existing, "replayed": True}
        require(
            not active(db, number),
            409,
            "This vehicle is already parked. Use Search & exit to find the active ticket.",
        )
        if scan:
            require(
                one(
                    db,
                    "SELECT 1 FROM parkify.passes WHERE id=%s AND expires>clock_timestamp()",
                    data.key,
                ),
                410,
                "Pass expired. Prepare a new pass.",
            )
        options = [l for l in availability(db) if l["kind"] == data.kind and l["free"]]
        require(options, 409, "No compatible bays available.")
        lot = min(
            options, key=lambda l: ((l["total"] - l["free"] + 1) / l["total"], l["lot"])
        )
        bay = one(
            db,
            """SELECT code FROM parkify.bays b WHERE lot=%s AND kind=%s AND NOT closed
            AND NOT EXISTS(SELECT 1 FROM parkify.stays WHERE bay=b.code AND exited IS NULL)
            ORDER BY length(code),code LIMIT 1 FOR UPDATE""",
            lot["lot"],
            data.kind,
        )
        require(bay, 409, "Capacity changed. Please retry.")
        id = one(
            db,
            "INSERT INTO parkify.stays(plate,bay,admitted_by,entry_key) VALUES(%s,%s,%s,%s) RETURNING id",
            number,
            bay["code"],
            user["id"],
            data.key,
        )["id"]
        audit(db, user, "express" if scan else "enter", id)
        return ticket(db, id)


@router.post("/lookup")
def lookup(data: Lookup, user=lane, db=database):
    q = data.query.strip()
    try:
        return [ticket(db, UUID(q))]
    except ValueError:
        pass
    require(user["role"] != "kiosk", 400, "Scan the ticket QR.")
    if re.fullmatch("[1-9][0-9]{7}", q):
        found = rows(db, stay_query + " WHERE s.ticket_number=%s", int(q))
    elif re.fullmatch("[0-9]{1,10}", q) and int(q) <= 2147483647:
        found = rows(db, stay_query + " WHERE legacy_id=%s", int(q))
    else:
        found = rows(
            db,
            stay_query + " WHERE plate=ANY(%s) ORDER BY entered DESC LIMIT 10",
            lookup_numbers(q),
        )
    require(found, 404, "No tickets found.")
    return [price(row) for row in found]


@router.post("/exit")
def settle(data: Exit, user=lane, db=database):
    require(
        user["role"] != "kiosk" or not (data.amount or data.lost),
        400,
        "Use a staffed lane.",
    )
    require(
        not data.lost or user["role"] == "admin", 403, "Administrator access required."
    )
    with db.transaction():
        row = one(
            db,
            "SELECT exited,exit_key,received,penalty,collected_by FROM parkify.stays WHERE id=%s FOR UPDATE",
            data.id,
        )
        require(row, 404, "Ticket not found.")
        if row["exited"]:
            require(
                row["exit_key"] == data.key
                and row["received"] == data.amount
                and bool(row["penalty"]) == data.lost
                and row["collected_by"] == user["id"],
                409,
                "Already settled. Check the receipt.",
            )
            return ticket(db, data.id)
        require(
            not one(
                db, "SELECT 1 FROM parkify.upi WHERE stay=%s AND NOT cancelled", data.id
            ),
            409,
            "UPI already requested. Check UPI status before taking cash.",
        )
        stay = ticket(db, data.id)
        penalty = stay["lostFee"] if data.lost else 0
        require(
            stay["due"] + penalty == data.amount,
            409,
            "Price changed. Look up this ticket again.",
        )
        db.execute(
            "UPDATE parkify.stays SET exited=%s::timestamptz,received=%s,penalty=%s,collected_by=%s,exit_key=%s WHERE id=%s",
            (stay["pricedAt"], data.amount, penalty, user["id"], data.key, data.id),
        )
        audit(db, user, "lost-ticket" if data.lost else "exit", data.id)
        return ticket(db, data.id)

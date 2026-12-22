import os
import re
import time
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter
from pydantic import Field, StrictBool, StrictInt

from .core import Form, audit, database, lane, one, require
from .gates import ticket

router = APIRouter()


class Payment(Form):
    id: UUID
    amount: StrictInt = Field(gt=0)
    check: StrictBool
    simulate: StrictBool = False
    channel: Literal["upi", "card"] = "upi"


def razor(path, body=None):
    key = os.getenv("RAZORPAY_KEY_ID", "")
    secret = os.getenv("RAZORPAY_KEY_SECRET")
    require(key.startswith("rzp_live_") and secret, 503, "UPI is not activated here.")
    r = httpx.request(
        "POST" if body else "GET",
        "https://api.razorpay.com/v1/payments/qr_codes" + path,
        auth=(key, secret),
        json=body,
        timeout=5,
    )
    require(
        r.is_success,
        502,
        "Razorpay unavailable. Verify payment status before collecting cash.",
    )
    return r.json()


def finish(db, user, data, amount, action, demo=False):
    db.execute(
        "UPDATE parkify.stays SET received=%s,exited=clock_timestamp(),exit_key=gen_random_uuid(),collected_by=%s,demo=%s WHERE id=%s",
        (amount, user["id"], demo, data.id),
    )
    audit(db, user, action, data.id)
    return {"receipt": ticket(db, data.id)}


@router.post("/upi")
def checkout(data: Payment, user=lane, db=database):
    demo = not (os.getenv("RAZORPAY_KEY_ID") or os.getenv("RAZORPAY_KEY_SECRET"))
    if data.simulate or data.channel == "card":
        require(
            demo and user["role"] != "kiosk",
            403,
            "Demo confirmation requires a staffed demo lane.",
        )
    with db.transaction():
        row = one(
            db, "SELECT exited FROM parkify.stays WHERE id=%s FOR UPDATE", data.id
        )
        require(
            row and not row["exited"],
            409,
            "Ticket closed or missing. Check the receipt.",
        )
        prior = one(
            db,
            "SELECT qr,image,amount,expires FROM parkify.upi WHERE stay=%s AND NOT cancelled",
            data.id,
        )
        if not prior:
            require(
                ticket(db, data.id)["due"] == data.amount,
                409,
                "Price changed. Scan the ticket again.",
            )
            if demo:
                if not data.simulate:
                    return {
                        "demo": True,
                        "amount": data.amount,
                        "channel": data.channel,
                    }
                return finish(
                    db,
                    user,
                    data,
                    0,
                    "demo-card-exit" if data.channel == "card" else "demo-exit",
                    True,
                )
            require(
                not data.check, 409, "No pending UPI request. Scan the ticket again."
            )
            ends = int(time.time()) + 300
            qr = razor(
                "",
                {
                    "type": "upi_qr",
                    "name": "Parkify",
                    "usage": "single_use",
                    "fixed_amount": True,
                    "payment_amount": data.amount,
                    "close_by": ends,
                    "notes": {"ticket": str(data.id)},
                },
            )
            require(
                re.fullmatch("qr_[a-zA-Z0-9]+", qr.get("id", ""))
                and qr.get("image_url", "").startswith("https://rzp.io/")
                and qr.get("payment_amount") == data.amount
                and qr.get("status") == "active",
                502,
                "Invalid provider response.",
            )
            db.execute(
                "INSERT INTO parkify.upi(qr,stay,amount,image,expires) VALUES(%s,%s,%s,%s,to_timestamp(%s))",
                (qr["id"], data.id, data.amount, qr["image_url"], ends),
            )
            return {
                "image": qr["image_url"],
                "amount": data.amount,
                "expires": datetime.fromtimestamp(ends, UTC),
            }
        require(data.channel == "upi", 409, "Check UPI status first.")
        path = "/" + prior["qr"]
        payments = razor(path + "/payments?count=100")["items"]
        for p in payments:
            if (
                p.get("status") == "captured"
                and p.get("captured") is True
                and p.get("method") == "upi"
                and p.get("currency") == "INR"
                and p.get("amount") == prior["amount"]
                and p.get("amount_refunded") == 0
                and p.get("id")
            ):
                db.execute(
                    "UPDATE parkify.upi SET payment=%s WHERE qr=%s",
                    (p["id"], prior["qr"]),
                )
                return finish(db, user, data, prior["amount"], "exit")
        if time.time() >= prior["expires"].timestamp():
            status = razor(path)
            require(
                status.get("id") == prior["qr"]
                and status.get("status") == "closed"
                and status.get("payments_amount_received") == 0
                and all(p.get("status") == "failed" for p in payments),
                409,
                "Payment pending reconciliation. Do not collect again.",
            )
            db.execute(
                "UPDATE parkify.upi SET cancelled=true WHERE qr=%s", (prior["qr"],)
            )
            return {"expired": True}
        return {k: prior[k] for k in ("amount", "expires", "image")}

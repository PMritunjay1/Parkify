"""External service doubles for the loopback integration suite only."""

import os
from unittest.mock import patch

from fastapi import HTTPException

from backend import auth, payments
from backend.main import app

if (
    os.environ["APP_ORIGIN"] != "https://example.test"
    or "@127.0.0.1:56432/" not in os.environ["DATABASE_URL"]
):
    raise RuntimeError("Disposable test database required")

mail = {}


def identity(path, body=None, token=None):
    if path == "signup":
        mail.update(email=body["email"], user_metadata=body["data"], confirmed_at=True)
        return {}
    if path == "verify":
        if body["token"] != "verified":
            raise HTTPException(400, "Invalid link")
        return {"access_token": "token"}
    return mail


amounts = iter((1499, 1500))


def razor(path, body=None):
    if not path:
        return {
            "id": "qr_Test",
            "status": "active",
            "payment_amount": 1500,
            "image_url": "https://rzp.io/i/test",
        }
    return {
        "items": [
            {
                "id": "pay_mock",
                "status": "captured",
                "captured": True,
                "amount": next(amounts),
                "amount_refunded": 0,
                "method": "upi",
                "currency": "INR",
            }
        ]
    }


auth.identity = identity
payments.razor = razor


@app.middleware("http")
async def provider_mode(request, call_next):
    if request.headers.get("x-test-razor"):
        with patch.dict(
            os.environ, RAZORPAY_KEY_ID="rzp_live_mock", RAZORPAY_KEY_SECRET="test"
        ):
            return await call_next(request)
    return await call_next(request)

import hashlib
import re
import secrets
from threading import BoundedSemaphore
from typing import Literal
from uuid import UUID

import httpx
import psycopg
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field, StrictBool

from .core import (
    Form,
    audit,
    cookie_name,
    current_user,
    database,
    digest,
    limit,
    one,
    origin,
    registration_name,
    require,
    rows,
    secure,
    supervisor,
)

router = APIRouter()
capacity = "Two managers are already active. A super admin must suspend one before another can join."
password_slots = BoundedSemaphore(1)


class Login(Form):
    username: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    remember: StrictBool = False


class Email(Form):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)


class Signup(Email):
    role: Literal["operator", "manager"]
    password: str = Field(min_length=12, max_length=128)


class Verification(Form):
    token: str = Field(min_length=8, max_length=2048)


class Proof(Form):
    proof: str = Field(pattern="^[a-f0-9]{64}$")


class Preference(Form):
    remember: StrictBool


class Decision(Form):
    id: UUID
    decision: Literal["approve", "reject", "restore", "suspend"]


def derive(password, salt):
    with password_slots:
        return hashlib.scrypt(
            password.encode(),
            salt=salt.encode(),
            n=131072,
            r=8,
            p=1,
            dklen=64,
            maxmem=160 * 1024**2,
        ).hex()


def cookie(response, name, value, age=None):
    response.set_cookie(
        name,
        value,
        max_age=age if value else 0,
        secure=secure,
        httponly=True,
        samesite="strict",
    )


def revoke(db, request):
    db.execute(
        "DELETE FROM parkify.sessions WHERE digest=%s",
        (digest(request.cookies.get(cookie_name, "")),),
    )


def public_user(user):
    return {"username": user["username"], "role": user["role"]} if user else None


def start(db, user, remember, request, response):
    token = secrets.token_hex(32)
    revoke(db, request)
    db.execute(
        "INSERT INTO parkify.sessions(digest,staff_id,remembered) VALUES(%s,%s,%s)",
        (digest(token), user["id"], remember),
    )
    db.execute(
        """DELETE FROM parkify.sessions WHERE staff_id=%s AND digest NOT IN
        (SELECT digest FROM parkify.sessions WHERE staff_id=%s ORDER BY created_at DESC,digest LIMIT 5)""",
        (user["id"], user["id"]),
    )
    audit(db, user, "login", user["id"])
    cookie(response, cookie_name, token, 604800 if remember else None)
    return public_user(user)


@router.post("/login")
def login(data: Login, request: Request, response: Response, db=database):
    name = data.username.strip().lower()
    limit(db, "login:" + request.client.host, 12)
    limit(db, "account:" + name, 8)
    user = one(
        db, "SELECT * FROM parkify.staff WHERE username=%s OR email=%s", name, name
    )
    stored = user["password_hash"] if user and user["enabled"] else ""
    salt, key = (
        stored.split(":")
        if re.fullmatch("[a-f0-9]{32}:[a-f0-9]{128}", stored)
        else ("missing", "0" * 128)
    )
    require(
        secrets.compare_digest(derive(data.password, salt), key)
        and user
        and user["enabled"],
        401,
        "Incorrect username or password.",
    )
    with db.transaction():
        current = one(
            db,
            "SELECT id,username,role FROM parkify.staff WHERE enabled AND id=%s AND password_hash=%s FOR UPDATE",
            user["id"],
            stored,
        )
        require(current, 401, "Sign in again.")
        return start(db, current, data.remember, request, response)


@router.get("/session")
def get_session(request: Request, response: Response, user=current_user):
    if not user and cookie_name in request.cookies:
        cookie(response, cookie_name, "")
    return public_user(user)


@router.post("/logout")
def logout(request: Request, response: Response, db=database):
    revoke(db, request)
    cookie(response, cookie_name, "")
    return {"ok": True}


def identity(path, body=None, token=None):
    require(secure, 503, "Identity requires the hosted Parkify site.")
    headers = {"Authorization": "Bearer " + token} if token else {}
    result = httpx.request(
        "POST" if body else "GET",
        origin + "/.netlify/identity/" + path,
        json=body,
        headers=headers,
        timeout=9,
    )
    require(
        result.is_success,
        400,
        "Unable to register. Check for an existing account."
        if path == "signup"
        else "Confirmation link is invalid or expired.",
    )
    return result.json()


@router.post("/signup")
def signup(data: Signup, request: Request, db=database):
    email = data.email.lower()
    limit(db, "signup:" + request.client.host, 5)
    limit(db, "signup:" + email, 1)
    if data.role == "manager":
        require(
            one(
                db,
                "SELECT count(*) n FROM parkify.staff WHERE manager_seat IS NOT NULL",
            )["n"]
            < 2,
            409,
            capacity,
        )
    proof, binding, salt = (
        secrets.token_hex(32),
        secrets.token_hex(32),
        secrets.token_hex(16),
    )
    result = one(
        db,
        """INSERT INTO parkify.applications(email,role,password_hash,proof,binding)
    SELECT %s,%s,%s,%s,%s WHERE NOT EXISTS(SELECT FROM parkify.staff WHERE email=%s)
    ON CONFLICT(email) DO NOTHING RETURNING id""",
        email,
        data.role,
        salt + ":" + derive(data.password, salt),
        digest(proof),
        digest(binding),
        email,
    )
    require(
        result,
        409,
        "Account exists or awaits confirmation. Check your inbox or contact your supervisor.",
    )
    try:
        identity(
            "signup",
            {
                "email": email,
                "password": secrets.token_hex(32),
                "data": {"binding": binding},
            },
        )
    except Exception:
        db.execute("DELETE FROM parkify.applications WHERE proof=%s", (digest(proof),))
        raise
    return {"proof": proof}


@router.post("/verify")
def verify(data: Verification, request: Request, response: Response, db=database):
    limit(db, "verify:" + request.client.host, 12)
    auth = identity("verify", {"type": "signup", "token": data.token})
    require(auth.get("access_token"), 400, "Confirmation failed.")
    profile = identity("user", token=auth["access_token"])
    binding = (profile.get("user_metadata") or {}).get("binding")
    require(profile.get("confirmed_at") and binding, 403, "Email not confirmed.")
    token = secrets.token_hex(32)
    with db.transaction():
        row = one(
            db,
            """UPDATE parkify.applications SET verified=true,binding=NULL
        WHERE email=%s AND binding=%s AND NOT verified RETURNING id,email,role""",
            profile["email"].lower(),
            digest(binding),
        )
        require(row, 409, "No matching application.")
        db.execute("DELETE FROM parkify.registration_sessions WHERE expires<=now()")
        db.execute(
            "INSERT INTO parkify.registration_sessions(digest,application_id,email,role) VALUES(%s,%s,%s,%s)",
            (digest(token), row["id"], row["email"], row["role"]),
        )
    cookie(response, registration_name, token, 86400)
    return {"verified": True}


@router.post("/status")
def status(data: Proof, request: Request, db=database):
    limit(db, "status:" + request.client.host, 30)
    row = one(
        db,
        "SELECT verified FROM parkify.applications WHERE proof=%s",
        digest(data.proof),
    )
    return {"pending": bool(row), "verified": bool(row and row["verified"])}


@router.get("/registration")
def registration_status(request: Request, response: Response, db=database):
    return registration(request, response, None, db)


@router.post("/registration")
def registration(request: Request, response: Response, data: Preference, db=database):
    limit(db, "registration:" + request.client.host, 30)
    key = digest(request.cookies.get(registration_name, ""))
    with db.transaction():
        row = one(
            db,
            """SELECT r.*,a.id IS NOT NULL AS pending FROM parkify.registration_sessions r
        LEFT JOIN parkify.applications a ON a.id=r.application_id
        WHERE r.digest=%s AND r.expires>now() FOR UPDATE OF r""",
            key,
        )
        if not row:
            return None
        user = one(
            db,
            "SELECT id,username,role FROM parkify.staff WHERE enabled AND email=%s AND username=%s AND role=%s FOR UPDATE",
            row["email"],
            "pf-" + str(row["application_id"])[:8],
            row["role"],
        )
        if not data or not user or row["pending"]:
            return {
                "email": row["email"],
                "role": row["role"],
                "state": "pending"
                if row["pending"]
                else "approved"
                if user
                else "closed",
            }
        db.execute("DELETE FROM parkify.registration_sessions WHERE digest=%s", (key,))
        user = start(db, user, data.remember, request, response)
        cookie(response, registration_name, "")
        return {"state": "signed-in", "user": user}


@router.get("/team")
def team(user=supervisor, db=database):
    scope = "manager" if user["role"] == "admin" else "operator"
    return rows(
        db,
        """SELECT id,email,username,enabled FROM parkify.staff WHERE role=%s AND username<>'legacy-import'
        UNION ALL SELECT id,email,NULL,NULL FROM parkify.applications WHERE role=%s AND verified ORDER BY enabled NULLS FIRST,email""",
        scope,
        scope,
    )


@router.post("/team")
def decide(data: Decision, user=supervisor, db=database):
    try:
        with db.transaction():
            db.execute("SELECT pg_advisory_xact_lock(4182,-7)")
            db.execute(
                "SELECT parkify.team_action(%s,%s,%s)",
                (user["id"], data.id, data.decision),
            )
    except psycopg.errors.RaiseException:
        raise HTTPException(409, capacity)
    except (psycopg.errors.NoDataFound, psycopg.errors.InsufficientPrivilege):
        raise HTTPException(403, "Request unavailable or outside your team.")
    return team(user, db)

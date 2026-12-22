import hashlib
import os
from functools import lru_cache
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, ConfigDict

origin = os.environ["APP_ORIGIN"]
secure = origin.startswith("https://")
if not secure and origin != "http://127.0.0.1:5173":
    raise RuntimeError("Invalid site origin")
cookie_name = "__Host-parkify" if secure else "parkify-dev"
registration_name = (
    "__Host-parkify-registration" if secure else "parkify-registration-dev"
)


class Form(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=False, allow_inf_nan=False
    )


def require(condition, status, message):
    if not condition:
        raise HTTPException(status, message)


@lru_cache
def pool():
    url = os.environ["DATABASE_URL"]
    config = {
        "autocommit": True,
        "row_factory": dict_row,
        "prepare_threshold": None,
        "connect_timeout": 5,
    }
    if urlsplit(url).hostname not in ("localhost", "127.0.0.1", "::1"):
        config.update(
            sslmode="verify-full", sslrootcert=os.environ.get("PGSSLROOTCERT", "system")
        )
    return ConnectionPool(
        url,
        kwargs=config,
        min_size=0,
        max_size=3,
        timeout=6,
        check=ConnectionPool.check_connection,
        open=True,
    )


def connection():
    with pool().connection() as db:
        yield db


database = Depends(connection)


def one(db, sql, *args):
    return db.execute(sql, args).fetchone()


def rows(db, sql, *args):
    return db.execute(sql, args).fetchall()


def audit(db, user, action, subject):
    db.execute(
        "INSERT INTO parkify.audit(actor,action,subject) VALUES (%s,%s,%s)",
        (user["id"], action, str(subject)),
    )


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def limit(db, key, maximum):
    result = one(
        db,
        """INSERT INTO parkify.limits(bucket,expires_at) VALUES (%s,now()+interval '1 minute')
    ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN limits.expires_at<=now() THEN 1 ELSE limits.hits+1 END,
    expires_at=CASE WHEN limits.expires_at<=now() THEN excluded.expires_at ELSE limits.expires_at END RETURNING hits""",
        digest(key),
    )
    require(
        result["hits"] <= maximum, 429, "Too many attempts. Try again in one minute."
    )


def session(request: Request, db=database):
    token = request.cookies.get(cookie_name, "")
    if len(token) != 64:
        return None
    return one(
        db,
        """SELECT u.id,u.username,u.role FROM parkify.sessions s JOIN parkify.staff u ON s.staff_id=u.id
    WHERE u.enabled AND s.digest=%s
    AND s.touched_at>now()-(CASE WHEN remembered THEN interval '12 hours' ELSE interval '30 minutes' END)
    AND s.created_at>now()-(CASE WHEN remembered THEN interval '7 days' ELSE interval '8 hours' END)""",
        digest(token),
    )


current_user = Depends(session)


def roles(*allowed):
    def authorize(request: Request, user=current_user, db=database):
        require(user, 401, "Please sign in to continue.")
        require(user["role"] in allowed, 403, "Access restricted.")
        limit(db, "staff:" + str(user["id"]), 90)
        if request.method != "GET" or request.url.path not in (
            "/api/activity",
            "/api/bays",
            "/api/assistance",
        ):
            db.execute(
                "UPDATE parkify.sessions SET touched_at=now() WHERE digest=%s AND touched_at<now()-interval '1 minute'",
                (digest(request.cookies[cookie_name]),),
            )
        return user

    return Depends(authorize)


admin = roles("admin")
supervisor = roles("admin", "manager")
lane = roles("admin", "operator", "kiosk")

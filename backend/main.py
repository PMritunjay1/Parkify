import logging
from uuid import uuid4

import psycopg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from . import auth, gates, operations, payments
from .core import origin

app = FastAPI(
    title="Parkify REST API",
    openapi_url=None,
    docs_url=None,
    redoc_url=None,
    redirect_slashes=False,
)
for module in (auth, gates, operations, payments):
    app.include_router(module.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


def error(status, message):
    return JSONResponse({"error": message}, status_code=status)


@app.exception_handler(HTTPException)
async def problem(request, exc):
    return error(exc.status_code, exc.detail)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return error(400, "Check the submitted details and try again.")


@app.middleware("http")
async def protect(request: Request, call_next):
    ref = str(uuid4())
    h = request.headers
    try:
        if request.method not in ("GET", "POST"):
            response = error(405, "Unsupported method.")
        elif request.method == "POST" and (
            h.get("origin") != origin or h.get("x-parkify") != "1"
        ):
            response = error(403, "Invalid request origin.")
        elif (
            request.method == "POST"
            and h.get("content-type", "").split(";")[0] != "application/json"
        ):
            response = error(415, "JSON required.")
        elif request.method == "POST" and (
            int(h.get("content-length", 0)) > 8192 or len(await request.body()) > 8192
        ):
            response = error(413, "Request too large.")
        else:
            response = await call_next(request)
    except psycopg.errors.UniqueViolation:
        response = error(409, "Conflicting ticket. Check the existing record.")
    except Exception as exc:  # noqa: BLE001 - isolate failures at the request boundary
        logging.getLogger(__name__).error(
            "Request %s failed: %s %s",
            ref,
            type(exc).__name__,
            getattr(exc, "sqlstate", ""),
        )
        response = error(503, "Service unavailable. Check the record before retrying.")
    response.headers.update(
        {
            "Cache-Control": "private, no-store",
            "X-Request-Id": ref,
            "X-Content-Type-Options": "nosniff",
        }
    )
    return response

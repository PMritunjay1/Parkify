"""ASGI adapter for a warm Netlify function. One isolated HTTP request per line."""

import asyncio
import json
import sys

import httpx

from .core import origin
from .main import app


async def dispatch(event):
    transport = httpx.ASGITransport(app=app, client=(event["ip"], 0))
    # Never share a cookie jar across visitors.
    async with httpx.AsyncClient(transport=transport, base_url=origin) as client:
        result = await client.request(
            event["method"],
            origin + event["path"],
            headers=event["headers"],
            content=event["body"].encode(),
        )
        return {
            "status": result.status_code,
            "headers": result.headers.multi_items(),
            "body": result.text,
        }


async def run():
    for line in sys.stdin:
        try:
            response = await dispatch(json.loads(line))
        except Exception as exc:  # noqa: BLE001 - isolate failures at the request boundary
            print(type(exc).__name__, file=sys.stderr, flush=True)
            response = {
                "status": 503,
                "headers": [],
                "body": '{"error":"Request failed. Check before retrying."}',
            }
        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    asyncio.run(run())

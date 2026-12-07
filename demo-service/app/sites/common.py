"""Shared pieces of the demo websites: request context, session handling and the synthetic load generator."""
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

import httpx
from fastapi import Request


@dataclass
class SiteContext:
    apply: Callable[..., Awaitable[None]]  # async (what, scope) -> raises HTTPException when a fault hits this workflow
    faults: Any
    synthetic: Callable[[Request], bool]


class Sessions:
    """Bounded per-visitor state, so a long-running pod never grows without limit."""

    def __init__(self, factory: Callable[[], Any], limit: int = 200):
        self.factory, self.limit, self.items = factory, limit, OrderedDict()

    def get(self, request: Request):
        key = (request.headers.get("x-session") or "anonymous")[:64]
        if key not in self.items:
            self.items[key] = self.factory()
            while len(self.items) > self.limit:
                self.items.popitem(last=False)
        self.items.move_to_end(key)
        return self.items[key]


Step = Callable[[httpx.AsyncClient], Awaitable[None]]


async def hit(client: httpx.AsyncClient, method: str, path: str, **kwargs) -> httpx.Response:
    """One synthetic request. The id prefix marks it, so sites never store what it creates."""
    headers = {"X-Request-ID": f"synthetic-{uuid.uuid4().hex[:8]}", "X-Session": "synthetic"}
    return await client.request(method, path, headers=headers, **kwargs)

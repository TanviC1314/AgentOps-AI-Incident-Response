"""The demo websites. Each module exposes build(ctx) -> APIRouter and the synthetic JOURNEY the load generator runs."""
from dataclasses import dataclass
from typing import Callable

from app.sites import bookease, payflow, shopflow


@dataclass(frozen=True)
class Site:
    title: str
    build: Callable
    journey: list


SITES = {
    "shopflow": Site("ShopFlow", shopflow.build, shopflow.JOURNEY),
    "payflow": Site("PayFlow", payflow.build, payflow.JOURNEY),
    "bookease": Site("BookEase", bookease.build, bookease.JOURNEY),
}

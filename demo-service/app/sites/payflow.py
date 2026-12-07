"""PayFlow: a payments dashboard. Transactions are static sample data; requests, errors and timings are real."""
import itertools
import random
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.sites.common import SiteContext, Step, hit

OPENING_BALANCE = 8420.35
MAX_KEPT = 200

# (payee, category, typical amount, direction)
MERCHANTS = [
    ("Tesco Metro", "Groceries", 38.40, -1), ("Netflix", "Subscriptions", 15.99, -1), ("Uber", "Transport", 14.20, -1),
    ("Spotify", "Subscriptions", 10.99, -1), ("Electric Ireland", "Utilities", 96.30, -1), ("Deliveroo", "Food & drink", 27.80, -1),
    ("Airbnb", "Travel", 212.00, -1), ("Amazon Marketplace", "Shopping", 61.45, -1), ("Northwind Ltd", "Salary", 3150.00, 1),
    ("Vodafone", "Utilities", 45.00, -1), ("Lidl", "Groceries", 52.10, -1), ("Revenue Commissioners", "Taxes", 340.00, -1),
    ("Freelance invoice #214", "Income", 780.00, 1), ("Penneys", "Shopping", 33.00, -1), ("Luas", "Transport", 7.60, -1),
]


def _seed() -> list[dict]:
    rng = random.Random(11)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    rows = []
    for n in range(1, 43):
        payee, category, typical, direction = rng.choice(MERCHANTS)
        when = now - timedelta(days=rng.random() * 29, hours=rng.random() * 6)
        amount = round(typical * rng.uniform(0.7, 1.3), 2) * direction
        status = "successful"
        if when > now - timedelta(hours=30) and rng.random() < 0.5:
            status = "pending"
        rows.append({"payee": payee, "category": category, "amount": amount, "created_at": when, "status": status,
                     "method": rng.choice(["Visa •••• 4242", "Mastercard •••• 8210", "Bank transfer"])})
    for row in rng.sample(rows, 3):  # a few declined payments, as a real account has
        if row["amount"] < 0:
            row["status"], row["failure"] = "failed", rng.choice(["Card declined by issuer", "Insufficient funds", "Payment limit exceeded"])
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    for i, row in enumerate(rows):
        row["id"] = f"txn_{100400 + len(rows) - i}"
    return rows


class Payment(BaseModel):
    payee: str = Field(min_length=2, max_length=60)
    amount: float = Field(gt=0, le=5000)
    reference: str = Field(default="", max_length=60)
    method: str = Field(default="Visa •••• 4242", max_length=30)


def _out(t: dict) -> dict:
    return {**t, "created_at": t["created_at"].isoformat(), "fee": round(abs(t["amount"]) * 0.0125, 2) if t["amount"] < 0 else 0.0}


def build(ctx: SiteContext) -> APIRouter:
    router = APIRouter()
    transactions = _seed()
    ids = itertools.count(200001)

    def balance() -> float:
        return round(OPENING_BALANCE + sum(t["amount"] for t in transactions if t["status"] == "successful"), 2)

    @router.get("/api/summary")
    async def summary():
        await ctx.apply("account summary", "summary")
        now = datetime.now(timezone.utc)
        recent = [t for t in transactions if t["created_at"] > now - timedelta(days=30) and t["status"] == "successful"]
        days = [(now - timedelta(days=d)).date() for d in range(13, -1, -1)]
        spend = {d: 0.0 for d in days}
        for t in transactions:
            if t["status"] == "successful" and t["amount"] < 0 and t["created_at"].date() in spend:
                spend[t["created_at"].date()] += -t["amount"]
        by_category: dict[str, float] = {}
        for t in recent:
            if t["amount"] < 0:
                by_category[t["category"]] = by_category.get(t["category"], 0) + -t["amount"]
        return {
            "balance": balance(), "currency": "EUR", "income_30d": round(sum(t["amount"] for t in recent if t["amount"] > 0), 2),
            "spending_30d": round(-sum(t["amount"] for t in recent if t["amount"] < 0), 2),
            "pending": sum(1 for t in transactions if t["status"] == "pending"), "failed": sum(1 for t in transactions if t["status"] == "failed"),
            "daily_spend": [{"date": str(d), "amount": round(v, 2)} for d, v in spend.items()],
            "categories": sorted(({"name": k, "amount": round(v, 2)} for k, v in by_category.items()), key=lambda c: -c["amount"])[:5],
        }

    @router.get("/api/transactions")
    async def list_transactions(q: str = Query("", max_length=60), status: str = "", direction: str = "", page: int = Query(1, ge=1), page_size: int = Query(12, ge=1, le=50)):
        await ctx.apply("transaction history", "transactions")
        rows = transactions
        if q:
            needle = q.lower()
            rows = [t for t in rows if needle in t["payee"].lower() or needle in t["id"] or needle in t["category"].lower()]
        if status:
            rows = [t for t in rows if t["status"] == status]
        if direction == "in":
            rows = [t for t in rows if t["amount"] > 0]
        elif direction == "out":
            rows = [t for t in rows if t["amount"] < 0]
        return {"items": [_out(t) for t in rows[(page - 1) * page_size: page * page_size]], "total": len(rows), "page": page, "page_size": page_size}

    @router.get("/api/transactions/{txn_id}")
    async def transaction(txn_id: str):
        await ctx.apply("transaction details", "transactions")
        t = next((t for t in transactions if t["id"] == txn_id), None)
        if t is None:
            raise HTTPException(404, "transaction not found")
        out = _out(t)
        created = t["created_at"]
        events = [{"label": "Payment created", "at": created.isoformat()}]
        if t["status"] == "successful":
            events += [{"label": "Authorised by issuer", "at": (created + timedelta(seconds=2)).isoformat()}, {"label": "Settled", "at": (created + timedelta(hours=3)).isoformat()}]
        elif t["status"] == "pending":
            events.append({"label": "Awaiting settlement", "at": (created + timedelta(seconds=2)).isoformat()})
        else:
            events.append({"label": t.get("failure", "Payment failed"), "at": (created + timedelta(seconds=2)).isoformat()})
        return {**out, "events": events}

    @router.post("/api/payments", status_code=201)
    async def pay(payment: Payment, request: Request):
        await ctx.apply("payment processing", "payment")
        if payment.amount > max(balance(), 0):
            raise HTTPException(422, "insufficient funds for this payment")
        entry = {"id": f"txn_{next(ids)}", "payee": payment.payee, "category": "Payments", "amount": -round(payment.amount, 2),
                 "created_at": datetime.now(timezone.utc).replace(microsecond=0), "status": "successful", "method": payment.method,
                 "reference": payment.reference}
        if not ctx.synthetic(request):  # monitoring probes must not change the account
            transactions.insert(0, entry)
            del transactions[MAX_KEPT:]
        return {**_out(entry), "balance": balance()}

    return router


async def _summary(client):
    await hit(client, "GET", "/api/summary")


async def _history(client):
    await hit(client, "GET", "/api/transactions", params={"status": random.choice(["", "successful", "pending"])})


async def _detail(client):
    await hit(client, "GET", "/api/transactions/txn_100410")


async def _pay(client):
    await hit(client, "POST", "/api/payments", json={"payee": "Monitoring probe", "amount": 1.0, "reference": "synthetic"})


JOURNEY: list[tuple[int, Step]] = [(18, _summary), (22, _history), (12, _detail), (48, _pay)]

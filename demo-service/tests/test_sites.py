import os
import subprocess
import sys
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT)

from app.sites import SITES  # noqa: E402
from app.sites.common import SiteContext  # noqa: E402


def site(name, failing=(), drift=False):
    """One website on its own app. `failing` lists the workflow scopes whose faults are active, as the real fault state would."""
    async def apply(what, scope="all"):
        if "*" in failing or scope in failing:
            raise HTTPException(500, f"{what} failed")

    ctx = SiteContext(apply=apply, faults=SimpleNamespace(inventory_drift=drift), synthetic=lambda r: r.headers.get("x-request-id", "").startswith("synthetic-"))
    app = FastAPI()
    app.include_router(SITES[name].build(ctx))
    return TestClient(app)


CHECKOUT = {"name": "Alex Murphy", "email": "alex@example.com", "address": "12 Harbour Road", "city": "Dublin", "postcode": "D02 X285", "card_last4": "4242"}


# ---------------------------------------------------------------- ShopFlow
def test_shopflow_browse_search_and_filter():
    c = site("shopflow")
    everything = c.get("/api/products").json()
    assert everything["total"] >= 12 and {"Electronics", "Fashion", "Home", "Accessories"} <= set(everything["categories"])
    assert {p["category"] for p in c.get("/api/products", params={"category": "Fashion"}).json()["items"]} == {"Fashion"}
    assert all("lamp" in p["name"].lower() for p in c.get("/api/products", params={"q": "lamp"}).json()["items"])
    prices = [p["price"] for p in c.get("/api/products", params={"sort": "price_asc"}).json()["items"]]
    assert prices == sorted(prices)
    detail = c.get("/api/products/1").json()
    assert detail["name"] and detail["related"] and c.get("/api/products/999").status_code == 404


def test_shopflow_cart_totals_quantities_and_shipping():
    c = site("shopflow")
    assert c.get("/api/cart").json()["count"] == 0
    cart = c.post("/api/cart/items", json={"product_id": 6, "quantity": 2}).json()  # 2 x 9.50
    assert cart["subtotal"] == 19.0 and cart["shipping"] == 4.99 and cart["total"] == 23.99
    cart = c.put("/api/cart/items/6", json={"quantity": 6}).json()  # 57.00 qualifies for free delivery
    assert cart["subtotal"] == 57.0 and cart["shipping"] == 0 and cart["total"] == 57.0
    assert c.delete("/api/cart/items/6").json()["count"] == 0
    assert c.post("/api/cart/items", json={"product_id": 99}).status_code == 404
    assert c.put("/api/cart/items/6", json={"quantity": 2}).status_code == 404


def test_shopflow_carts_are_per_visitor():
    c = site("shopflow")
    c.post("/api/cart/items", json={"product_id": 1}, headers={"X-Session": "a"})
    assert c.get("/api/cart", headers={"X-Session": "a"}).json()["count"] == 1
    assert c.get("/api/cart", headers={"X-Session": "b"}).json()["count"] == 0


def test_shopflow_checkout_validates_then_confirms_and_empties_the_cart():
    c = site("shopflow")
    assert c.post("/api/checkout", json=CHECKOUT).status_code == 409  # empty cart
    c.post("/api/cart/items", json={"product_id": 1})
    assert c.post("/api/checkout", json={**CHECKOUT, "email": "nope"}).status_code == 422
    order = c.post("/api/checkout", json=CHECKOUT).json()
    assert order["order_id"].startswith("SF-") and order["total"] == 64.0 and order["lines"][0]["quantity"] == 1
    assert c.get("/api/cart").json()["count"] == 0


def test_shopflow_inventory_fault_reports_wrong_availability_and_blocks_adds():
    c = site("shopflow", drift=True)
    unavailable = [p["id"] for p in c.get("/api/products").json()["items"] if not p["in_stock"]]
    assert unavailable and all(i % 3 == 0 for i in unavailable)
    assert c.post("/api/cart/items", json={"product_id": unavailable[0]}).status_code == 409


# ---------------------------------------------------------------- PayFlow
def test_payflow_summary_history_search_filter_and_detail():
    c = site("payflow")
    summary = c.get("/api/summary").json()
    assert summary["balance"] > 0 and len(summary["daily_spend"]) == 14 and summary["categories"]
    page = c.get("/api/transactions").json()
    assert page["items"] and page["total"] >= 12 and {t["status"] for t in page["items"]} <= {"successful", "pending", "failed"}
    assert {t["status"] for t in c.get("/api/transactions", params={"status": "failed", "page_size": 50}).json()["items"]} <= {"failed"}
    first = page["items"][0]
    assert all(first["payee"].lower() in t["payee"].lower() for t in c.get("/api/transactions", params={"q": first["payee"]}).json()["items"])
    one = c.get(f"/api/transactions/{first['id']}").json()
    assert one["id"] == first["id"] and one["events"] and c.get("/api/transactions/txn_0").status_code == 404


def test_payflow_payment_updates_balance_and_history_and_rejects_bad_input():
    c = site("payflow")
    before = c.get("/api/summary").json()["balance"]
    paid = c.post("/api/payments", json={"payee": "Acme Supplies", "amount": 120.5, "reference": "Invoice 1"}).json()
    assert paid["status"] == "successful" and paid["balance"] == round(before - 120.5, 2)
    assert c.get("/api/transactions").json()["items"][0]["id"] == paid["id"]
    assert c.post("/api/payments", json={"payee": "Acme", "amount": -1}).status_code == 422
    assert c.post("/api/payments", json={"payee": "Acme", "amount": 5000.01}).status_code == 422


def test_payflow_declines_payments_the_account_cannot_cover():
    c = site("payflow")
    while c.get("/api/summary").json()["balance"] > 4000:
        assert c.post("/api/payments", json={"payee": "Big Supplier", "amount": 4000}).status_code == 201
    assert c.post("/api/payments", json={"payee": "Big Supplier", "amount": 5000}).status_code == 422


def test_payflow_synthetic_payments_do_not_touch_the_account():
    c = site("payflow")
    before = c.get("/api/summary").json()["balance"]
    assert c.post("/api/payments", json={"payee": "Monitoring probe", "amount": 1}, headers={"X-Request-ID": "synthetic-1"}).status_code == 201
    assert c.get("/api/summary").json()["balance"] == before


# ---------------------------------------------------------------- BookEase
DATES = {"check_in": "2030-05-10", "check_out": "2030-05-13"}


def rooms(c, venue=1, **extra):
    return {r["id"]: r for r in c.get(f"/api/venues/{venue}/availability", params={**DATES, "guests": 2, **extra}).json()["rooms"]}


def test_bookease_browse_search_and_dated_availability():
    c = site("bookease")
    all_venues = c.get("/api/venues").json()
    assert all_venues["total"] >= 6 and "Lisbon" in all_venues["destinations"]
    assert {v["city"] for v in c.get("/api/venues", params={"destination": "lisbon"}).json()["items"]} == {"Lisbon"}
    dated = c.get("/api/venues", params={**DATES, "guests": 2}).json()["items"]
    assert all(v["nights"] == 3 and "available" in v for v in dated)
    assert c.get("/api/venues/1").json()["amenities"] and c.get("/api/venues/99").status_code == 404
    assert c.get("/api/venues/1/availability", params={"check_in": "2030-05-13", "check_out": "2030-05-10"}).status_code == 422


def test_bookease_total_scales_with_nights_and_room_capacity_is_respected():
    c = site("bookease")
    r = rooms(c)
    assert r["standard"]["total"] == r["standard"]["price_per_night"] * 3
    big = rooms(c, guests=4)
    assert big["standard"]["fits"] is False and big["standard"]["available"] is False


def first_available(c):
    for venue in range(1, 9):
        for room_id, room in rooms(c, venue).items():
            if room["available"]:
                return venue, room_id
    pytest.skip("no room available for the test dates")


def test_bookease_reservation_takes_a_room_and_cancelling_gives_it_back():
    c = site("bookease")
    venue, room_id = first_available(c)
    left = rooms(c, venue)[room_id]["rooms_left"]
    body = {"venue_id": venue, "room_id": room_id, **DATES, "guests": 2, "name": "Sam Carter", "email": "sam@example.com"}
    booking = c.post("/api/reservations", json=body).json()
    assert booking["code"].startswith("BE-") and booking["status"] == "confirmed" and booking["nights"] == 3
    assert rooms(c, venue)[room_id]["rooms_left"] == left - 1
    assert [b["code"] for b in c.get("/api/reservations").json()["items"]] == [booking["code"]]
    assert c.delete(f"/api/reservations/{booking['code']}").json() == {"cancelled": booking["code"]}
    assert rooms(c, venue)[room_id]["rooms_left"] == left
    assert c.delete(f"/api/reservations/{booking['code']}").status_code == 404


def test_bookease_rejects_invalid_and_sold_out_reservations():
    c = site("bookease")
    venue, room_id = first_available(c)
    body = {"venue_id": venue, "room_id": room_id, **DATES, "guests": 2, "name": "Sam Carter", "email": "sam@example.com"}
    assert c.post("/api/reservations", json={**body, "email": "nope"}).status_code == 422
    assert c.post("/api/reservations", json={**body, "room_id": "penthouse"}).status_code == 422
    assert c.post("/api/reservations", json={**body, "check_out": body["check_in"]}).status_code == 422
    while rooms(c, venue)[room_id]["available"]:
        assert c.post("/api/reservations", json=body).status_code == 201
    assert c.post("/api/reservations", json=body).status_code == 409


def test_bookease_synthetic_reservations_do_not_take_rooms():
    c = site("bookease")
    venue, room_id = first_available(c)
    before = rooms(c, venue)[room_id]["rooms_left"]
    body = {"venue_id": venue, "room_id": room_id, **DATES, "guests": 2, "name": "Synthetic Guest", "email": "monitor@bookease.test"}
    assert c.post("/api/reservations", json=body, headers={"X-Request-ID": "synthetic-1"}).status_code == 201
    assert rooms(c, venue)[room_id]["rooms_left"] == before


# ---------------------------------------------------------------- failures hit the right workflow only
AVAIL = "/api/venues/1/availability?" + "&".join(f"{k}={v}" for k, v in DATES.items())
BOOKING = {"venue_id": 1, "room_id": "standard", **DATES, "guests": 2, "name": "Sam Carter", "email": "s@example.com"}
SCOPED = {
    "shopflow": [("checkout", "POST", "/api/checkout", CHECKOUT, "/api/products"), ("search", "GET", "/api/products?q=lamp", None, "/api/cart")],
    "payflow": [("payment", "POST", "/api/payments", {"payee": "Acme", "amount": 5}, "/api/transactions"), ("transactions", "GET", "/api/transactions", None, "/api/summary")],
    "bookease": [("reservation", "POST", "/api/reservations", BOOKING, "/api/venues"), ("availability", "GET", AVAIL, None, "/api/reservations")],
}


@pytest.mark.parametrize("name", list(SCOPED))
def test_a_scoped_failure_breaks_its_own_workflow_and_nothing_else(name):
    for scope, method, path, body, unaffected in SCOPED[name]:
        c = site(name, failing=(scope,))
        assert c.request(method, path, json=body).status_code == 500, (scope, path)
        assert c.get(unaffected).status_code == 200, (scope, unaffected)


@pytest.mark.parametrize("name", list(SITES))
def test_a_global_failure_breaks_every_workflow(name):
    c = site(name, failing=("*",))
    first_get = {"shopflow": "/api/products", "payflow": "/api/summary", "bookease": "/api/venues"}[name]
    assert c.get(first_get).status_code == 500


@pytest.mark.parametrize("name", list(SITES))
def test_container_serves_its_own_site(name):
    # SERVICE_NAME is read at import time, so each site is checked in its own interpreter.
    code = (
        "from fastapi.testclient import TestClient; from app import main; c = TestClient(main.app); home = c.get('/');"
        "print(c.get('/api/app').json()['name'], home.status_code, main.SITES[main.SERVICE].title in home.text, c.get('/site/app.js').status_code, c.get('/shared/ui.js').status_code, main.log.name)"
    )
    env = {**os.environ, "SERVICE_NAME": name, "SELF_TRAFFIC_RPS": "0"}
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True, check=True).stdout
    assert out.strip().splitlines()[-1] == f"{name} 200 True 200 200 {name}"

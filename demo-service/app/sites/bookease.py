"""BookEase: a stay-booking site. Venues are static sample data; availability, requests and errors are real."""
import hashlib
import itertools
import random
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.sites.common import Sessions, SiteContext, Step, hit

MAX_KEPT = 200

# (id, name, city, country, kind, rating, reviews, from price, art, blurb, amenities)
RAW = [
    (1, "Alfama Terrace Hotel", "Lisbon", "Portugal", "Hotel", 9.1, 2140, 128, "terrace", "Whitewashed boutique hotel above the old town with a rooftop bar and river views.", ["Rooftop terrace", "Breakfast included", "Free Wi-Fi", "Air conditioning"]),
    (2, "Casa Mirador", "Barcelona", "Spain", "Apartment", 8.7, 1387, 142, "mirador", "Bright apartments five minutes from the beach, each with a balcony and kitchenette.", ["Kitchenette", "Balcony", "Free Wi-Fi", "Washing machine"]),
    (3, "The Liffey Inn", "Dublin", "Ireland", "Hotel", 8.5, 3022, 119, "inn", "Warm, traditional rooms in the centre of Dublin, a short walk from Temple Bar.", ["Restaurant", "Free Wi-Fi", "24 hour reception", "Family rooms"]),
    (4, "Villa Trastevere", "Rome", "Italy", "Guesthouse", 9.3, 876, 156, "villa", "Family-run guesthouse on a quiet cobbled street with a shaded courtyard garden.", ["Garden courtyard", "Breakfast included", "Free Wi-Fi", "Bike hire"]),
    (5, "Canal House Jordaan", "Amsterdam", "Netherlands", "Hotel", 8.9, 1654, 184, "canal", "A 17th-century canal house with six rooms, each one different.", ["Canal views", "Breakfast included", "Free Wi-Fi", "Pets allowed"]),
    (6, "Old Town Lodge", "Edinburgh", "Scotland", "Hotel", 8.6, 2511, 109, "lodge", "Stone-built lodge on the Royal Mile with an open fire and a whisky bar.", ["Bar", "Free Wi-Fi", "Open fire lounge", "Luggage storage"]),
    (7, "Seaview Retreat", "Lisbon", "Portugal", "Resort", 9.0, 1902, 176, "seaview", "Clifftop resort with an infinity pool, spa and a private path to the beach.", ["Infinity pool", "Spa", "Free parking", "Breakfast included"]),
    (8, "Gràcia Courtyard Rooms", "Barcelona", "Spain", "Guesthouse", 8.4, 742, 98, "courtyard", "Simple, quiet rooms around a leafy courtyard in the Gràcia district.", ["Courtyard", "Free Wi-Fi", "Air conditioning", "Self check-in"]),
]
FIELDS = ("id", "name", "city", "country", "kind", "rating", "reviews", "from_price", "art", "description", "amenities")
VENUES = [dict(zip(FIELDS, row)) for row in RAW]
BY_ID = {v["id"]: v for v in VENUES}
ROOMS = [("standard", "Standard double", 2, 1.0, 6), ("superior", "Superior double with view", 2, 1.25, 4), ("family", "Family room", 4, 1.55, 3)]


class Reservation(BaseModel):
    venue_id: int
    room_id: str = Field(pattern=r"^(standard|superior|family)$")
    check_in: date
    check_out: date
    guests: int = Field(ge=1, le=6)
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=120)
    requests: str = Field(default="", max_length=200)


def _nights(check_in: date, check_out: date) -> int:
    return (check_out - check_in).days


def _base_taken(venue_id: int, room_id: str, day: date) -> int:
    """Rooms already taken that night by other guests: stable per venue, room and date."""
    digest = hashlib.sha256(f"{venue_id}:{room_id}:{day}".encode()).digest()[0]
    return digest % 3 if digest % 9 else 99  # most nights have rooms; roughly one in nine is fully booked


def build(ctx: SiteContext) -> APIRouter:
    router = APIRouter()
    booked: dict[tuple[int, str, date], int] = {}
    mine = Sessions(dict)
    codes = itertools.count(40210)

    def check_dates(check_in: date, check_out: date):
        if check_out <= check_in:
            raise HTTPException(422, "check-out must be after check-in")
        if _nights(check_in, check_out) > 30:
            raise HTTPException(422, "stays are limited to 30 nights")

    def room_options(venue: dict, check_in: date, check_out: date, guests: int) -> list[dict]:
        nights, out = _nights(check_in, check_out), []
        for room_id, label, capacity, factor, inventory in ROOMS:
            days = [check_in + timedelta(days=i) for i in range(nights)]
            left = min(inventory - min(inventory, _base_taken(venue["id"], room_id, d)) - booked.get((venue["id"], room_id, d), 0) for d in days)
            price = round(venue["from_price"] * factor)
            out.append({"id": room_id, "name": label, "capacity": capacity, "price_per_night": price, "total": price * nights,
                        "rooms_left": max(left, 0), "fits": capacity >= guests, "available": left > 0 and capacity >= guests})
        return out

    @router.get("/api/venues")
    async def list_venues(destination: str = "", guests: int = Query(2, ge=1, le=6), check_in: date | None = None, check_out: date | None = None,
                          sort: str = "recommended", max_price: int | None = None):
        dated = check_in is not None and check_out is not None
        await ctx.apply("availability search" if dated else "venue list", "availability" if dated else "venues")
        items = VENUES
        if destination:
            needle = destination.lower()
            items = [v for v in items if needle in v["city"].lower() or needle in v["country"].lower() or needle in v["name"].lower()]
        out = []
        for v in items:
            row = dict(v)
            if dated:
                check_dates(check_in, check_out)
                options = room_options(v, check_in, check_out, guests)
                open_rooms = [o for o in options if o["available"]]
                row.update(available=bool(open_rooms), nights=_nights(check_in, check_out),
                           price_from=min((o["price_per_night"] for o in open_rooms), default=None),
                           rooms_left=min((o["rooms_left"] for o in open_rooms), default=0))
            else:
                row.update(available=None, price_from=v["from_price"])
            if max_price is None or (row["price_from"] or 0) <= max_price:
                out.append(row)
        key = {"price_asc": lambda v: v["price_from"] or 9999, "rating": lambda v: -v["rating"]}.get(sort)
        if key:
            out.sort(key=key)
        return {"items": out, "total": len(out), "destinations": sorted({v["city"] for v in VENUES})}

    @router.get("/api/venues/{venue_id}")
    async def venue(venue_id: int):
        await ctx.apply("venue details", "venues")
        if venue_id not in BY_ID:
            raise HTTPException(404, "venue not found")
        return BY_ID[venue_id]

    @router.get("/api/venues/{venue_id}/availability")
    async def availability(venue_id: int, check_in: date, check_out: date, guests: int = Query(2, ge=1, le=6)):
        await ctx.apply("availability", "availability")
        if venue_id not in BY_ID:
            raise HTTPException(404, "venue not found")
        check_dates(check_in, check_out)
        return {"venue_id": venue_id, "check_in": str(check_in), "check_out": str(check_out), "nights": _nights(check_in, check_out), "rooms": room_options(BY_ID[venue_id], check_in, check_out, guests)}

    @router.post("/api/reservations", status_code=201)
    async def reserve(body: Reservation, request: Request):
        await ctx.apply("reservation", "reservation")
        if body.venue_id not in BY_ID:
            raise HTTPException(404, "venue not found")
        check_dates(body.check_in, body.check_out)
        option = next(o for o in room_options(BY_ID[body.venue_id], body.check_in, body.check_out, body.guests) if o["id"] == body.room_id)
        if not option["available"]:
            raise HTTPException(409, "this room is no longer available for your dates")
        code = f"BE-{next(codes)}"
        entry = {"code": code, "venue": BY_ID[body.venue_id]["name"], "city": BY_ID[body.venue_id]["city"], "venue_id": body.venue_id, "room": option["name"],
                 "check_in": str(body.check_in), "check_out": str(body.check_out), "nights": _nights(body.check_in, body.check_out), "guests": body.guests,
                 "total": option["total"], "name": body.name, "email": body.email, "status": "confirmed"}
        if not ctx.synthetic(request):  # monitoring probes must not take rooms
            mine.get(request)[code] = entry
            for i in range(entry["nights"]):
                key = (body.venue_id, body.room_id, body.check_in + timedelta(days=i))
                booked[key] = booked.get(key, 0) + 1
            if len(booked) > 2000:
                booked.pop(next(iter(booked)))
        return entry

    @router.get("/api/reservations")
    async def my_reservations(request: Request):
        await ctx.apply("booking list", "reservation")
        return {"items": list(mine.get(request).values())[::-1]}

    @router.delete("/api/reservations/{code}")
    async def cancel(code: str, request: Request):
        await ctx.apply("cancellation", "reservation")
        entry = mine.get(request).pop(code, None)
        if entry is None:
            raise HTTPException(404, "reservation not found")
        for i in range(entry["nights"]):
            key = (entry["venue_id"], next(r[0] for r in ROOMS if r[1] == entry["room"]), date.fromisoformat(entry["check_in"]) + timedelta(days=i))
            booked[key] = max(0, booked.get(key, 1) - 1)
        return {"cancelled": code}

    return router


def _dates() -> dict:
    start = date.today() + timedelta(days=random.randint(10, 40))
    return {"check_in": str(start), "check_out": str(start + timedelta(days=random.randint(2, 4)))}


async def _venues(client):
    await hit(client, "GET", "/api/venues", params={"destination": random.choice(["", "Lisbon", "Barcelona"])})


async def _check(client):
    await hit(client, "GET", f"/api/venues/{random.randint(1, 8)}/availability", params={**_dates(), "guests": 2})


async def _detail(client):
    await hit(client, "GET", f"/api/venues/{random.randint(1, 8)}")


async def _book(client):
    await hit(client, "POST", "/api/reservations", json={"venue_id": random.randint(1, 8), "room_id": "standard", **_dates(), "guests": 2,
                                                         "name": "Synthetic Guest", "email": "monitor@bookease.test"})


JOURNEY: list[tuple[int, Step]] = [(22, _venues), (30, _check), (10, _detail), (38, _book)]

"""ShopFlow: an online shop. Catalogue data is static sample data; requests, errors and timings are real."""
import itertools
import random

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.sites.common import Sessions, SiteContext, Step, hit

# (id, name, brand, category, price, list price, rating, reviews, stock, art, blurb, highlights)
RAW = [
    (1, "Trailhead 28L Backpack", "Northpeak", "Accessories", 64.00, 79.00, 4.7, 1284, 42, "backpack", "Weatherproof daypack with a padded laptop sleeve and ventilated back panel.", ["28 litre capacity", "Fits a 15-inch laptop", "Water-resistant fabric"]),
    (2, "Insulated Steel Bottle 750ml", "Kelda", "Home", 18.50, 24.00, 4.8, 3120, 120, "bottle", "Keeps drinks cold for 24 hours or hot for 12. Leak-proof lid, fits most cup holders.", ["Double-wall vacuum insulation", "BPA free", "Dishwasher safe lid"]),
    (3, "Arc Desk Lamp", "Lumen & Co", "Home", 39.00, 39.00, 4.5, 876, 18, "lamp", "Dimmable LED lamp with three colour temperatures and a USB charging port.", ["Touch dimmer, 5 levels", "Warm to cool white", "USB-A charging port"]),
    (4, "Wireless Mouse M2", "Logix", "Electronics", 24.90, 29.90, 4.4, 5402, 88, "mouse", "Quiet-click ergonomic mouse with 18 months of battery life from a single AA.", ["Silent switches", "2.4 GHz and Bluetooth", "Three-device pairing"]),
    (5, "Pulse Over-Ear Headphones", "Sonique", "Electronics", 89.00, 129.00, 4.6, 2210, 31, "headphones", "Active noise cancelling with 38 hours of playback and a foldable travel case.", ["Active noise cancelling", "38 hour battery", "USB-C fast charge"]),
    (6, "Linen Notebook Set (3)", "Paperwork", "Home", 9.50, 9.50, 4.3, 412, 200, "notebook", "Three A5 notebooks with linen covers and 120 pages of 100gsm dotted paper.", ["A5, 120 pages each", "Lay-flat binding", "Acid-free paper"]),
    (7, "Court Classic Sneakers", "Stride", "Fashion", 72.00, 90.00, 4.6, 1950, 54, "sneaker", "Low-profile leather sneakers with a cushioned insole and recycled rubber outsole.", ["Full-grain leather", "Cushioned insole", "Sizes 36 to 47"]),
    (8, "Heritage Automatic Watch", "Meridian", "Accessories", 149.00, 199.00, 4.8, 640, 12, "watch", "Stainless steel automatic movement with sapphire glass and a 40mm case.", ["Automatic movement", "Sapphire crystal", "5 ATM water resistance"]),
    (9, "Everyday Cotton T-Shirt", "Basic Goods", "Fashion", 15.00, 15.00, 4.2, 7421, 300, "tshirt", "Heavyweight organic cotton tee with a relaxed fit. Pre-washed, so it will not shrink.", ["240gsm organic cotton", "Pre-washed", "Unisex fit"]),
    (10, "Cube Bluetooth Speaker", "Sonique", "Electronics", 49.00, 59.00, 4.5, 1733, 64, "speaker", "Pocket-sized speaker with 360 degree sound and 12 hours of playback.", ["IP67 waterproof", "12 hour battery", "Stereo pairing"]),
    (11, "Merino Crew Sweater", "Harbour", "Fashion", 85.00, 110.00, 4.7, 598, 27, "sweater", "Fine-gauge merino wool crew neck that is warm without the bulk.", ["100% merino wool", "Machine washable", "Regular fit"]),
    (12, "Ceramic Pour-Over Set", "Kelda", "Home", 34.00, 34.00, 4.6, 905, 40, "coffee", "Hand-glazed dripper with a matching carafe and 100 paper filters.", ["Holds 600ml", "Hand glazed", "Includes 100 filters"]),
    (13, "Leather Card Wallet", "Northpeak", "Accessories", 29.00, 35.00, 4.5, 2388, 75, "wallet", "Slim vegetable-tanned leather wallet with six card slots and a cash pocket.", ["Vegetable-tanned leather", "RFID blocking", "Six card slots"]),
    (14, "Polarised Aviator Sunglasses", "Meridian", "Accessories", 55.00, 75.00, 4.4, 1120, 49, "sunglasses", "Lightweight metal frame with polarised lenses and 100% UV protection.", ["Polarised lenses", "UV400 protection", "Hard case included"]),
    (15, "Mechanical Keyboard K75", "Logix", "Electronics", 99.00, 119.00, 4.7, 3015, 22, "keyboard", "Compact 75% layout with hot-swappable switches and a gasket-mounted plate.", ["Hot-swappable switches", "Wired and Bluetooth", "PBT keycaps"]),
    (16, "Waxed Canvas Jacket", "Harbour", "Fashion", 118.00, 150.00, 4.6, 374, 15, "jacket", "Water-repellent waxed cotton with a corduroy collar and four pockets.", ["Waxed cotton shell", "Corduroy collar", "Four pockets"]),
]
FIELDS = ("id", "name", "brand", "category", "price", "list_price", "rating", "reviews", "stock", "art", "description", "highlights")
PRODUCTS = [dict(zip(FIELDS, row)) for row in RAW]
BY_ID = {p["id"]: p for p in PRODUCTS}
MAX_LINES = 20


class CartLine(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1, le=10)


class Quantity(BaseModel):
    quantity: int = Field(ge=1, le=10)


class Checkout(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=120)
    address: str = Field(min_length=3, max_length=120)
    city: str = Field(min_length=2, max_length=60)
    postcode: str = Field(min_length=3, max_length=12)
    card_last4: str = Field(pattern=r"^\d{4}$")


def build(ctx: SiteContext) -> APIRouter:
    router = APIRouter()
    carts = Sessions(dict)  # product_id -> quantity
    order_ids = itertools.count(48210)

    def shown(p: dict) -> dict:
        out = {**p, "in_stock": p["stock"] > 0, "discount": round(100 * (1 - p["price"] / p["list_price"])) if p["list_price"] > p["price"] else 0}
        if ctx.faults.inventory_drift and p["id"] % 3 == 0:
            out["in_stock"] = False  # the inventory service reports stale availability
        return out

    def view(cart: dict) -> dict:
        lines = [{"product": shown(BY_ID[i]), "quantity": q, "line_total": round(BY_ID[i]["price"] * q, 2)} for i, q in cart.items()]
        subtotal = round(sum(line["line_total"] for line in lines), 2)
        shipping = 0.0 if subtotal >= 50 or not lines else 4.99
        return {"lines": lines, "count": sum(cart.values()), "subtotal": subtotal, "shipping": shipping, "total": round(subtotal + shipping, 2)}

    @router.get("/api/products")
    async def list_products(q: str = Query("", max_length=60), category: str = "", sort: str = "featured", max_price: float | None = None, in_stock: bool = False):
        await ctx.apply("product search" if q else "product list", "search" if q else "catalog")
        items = [shown(p) for p in PRODUCTS]
        if q:
            needle = q.lower()
            items = [p for p in items if needle in p["name"].lower() or needle in p["brand"].lower() or needle in p["category"].lower()]
        if category:
            items = [p for p in items if p["category"].lower() == category.lower()]
        if max_price is not None:
            items = [p for p in items if p["price"] <= max_price]
        if in_stock:
            items = [p for p in items if p["in_stock"]]
        key = {"price_asc": lambda p: p["price"], "price_desc": lambda p: -p["price"], "rating": lambda p: -p["rating"], "discount": lambda p: -p["discount"]}.get(sort)
        if key:
            items.sort(key=key)
        return {"items": items, "total": len(items), "categories": sorted({p["category"] for p in PRODUCTS})}

    @router.get("/api/products/{product_id}")
    async def product(product_id: int):
        await ctx.apply("product details", "catalog")
        if product_id not in BY_ID:
            raise HTTPException(404, "product not found")
        related = [shown(p) for p in PRODUCTS if p["category"] == BY_ID[product_id]["category"] and p["id"] != product_id][:4]
        return {**shown(BY_ID[product_id]), "related": related}

    @router.get("/api/cart")
    async def get_cart(request: Request):
        await ctx.apply("cart", "cart")
        return view(carts.get(request))

    @router.post("/api/cart/items", status_code=201)
    async def add_item(item: CartLine, request: Request):
        await ctx.apply("cart update", "cart")
        cart = carts.get(request)
        if item.product_id not in BY_ID:
            raise HTTPException(404, "product not found")
        if not shown(BY_ID[item.product_id])["in_stock"]:
            raise HTTPException(409, "this item is out of stock")
        if item.product_id not in cart and len(cart) >= MAX_LINES:
            raise HTTPException(409, "cart is full")
        cart[item.product_id] = min(10, cart.get(item.product_id, 0) + item.quantity)
        return view(cart)

    @router.put("/api/cart/items/{product_id}")
    async def set_quantity(product_id: int, body: Quantity, request: Request):
        await ctx.apply("cart update", "cart")
        cart = carts.get(request)
        if product_id not in cart:
            raise HTTPException(404, "item is not in the cart")
        cart[product_id] = body.quantity
        return view(cart)

    @router.delete("/api/cart/items/{product_id}")
    async def remove_item(product_id: int, request: Request):
        await ctx.apply("cart update", "cart")
        cart = carts.get(request)
        cart.pop(product_id, None)
        return view(cart)

    @router.post("/api/checkout")
    async def checkout(body: Checkout, request: Request):
        await ctx.apply("checkout", "checkout")
        cart = carts.get(request)
        if not cart:
            raise HTTPException(409, "your cart is empty")
        summary = view(cart)
        cart.clear()
        return {"order_id": f"SF-{next(order_ids)}", "email": body.email, "total": summary["total"], "lines": summary["lines"],
                "shipping": summary["shipping"], "subtotal": summary["subtotal"], "eta_days": 3 if summary["shipping"] == 0 else 5}

    return router


# One synthetic shopper per tick: browse, search, look at a product, or buy something.
async def _browse(client):
    await hit(client, "GET", "/api/products", params={"category": random.choice(["", "Fashion", "Electronics", "Home"])})


async def _search(client):
    await hit(client, "GET", "/api/products", params={"q": random.choice(["lamp", "bag", "speaker", "leather", "watch"])})


async def _detail(client):
    await hit(client, "GET", f"/api/products/{random.randint(1, 16)}")


async def _cart(client):
    await hit(client, "GET", "/api/cart")


async def _buy(client):
    await hit(client, "POST", "/api/cart/items", json={"product_id": random.choice([1, 2, 4, 6, 7, 9]), "quantity": 1})
    await hit(client, "POST", "/api/checkout", json={"name": "Synthetic Shopper", "email": "monitor@shopflow.test", "address": "1 Test Street",
                                                      "city": "Dublin", "postcode": "D01 TEST", "card_last4": "4242"})


JOURNEY: list[tuple[int, Step]] = [(20, _browse), (14, _search), (14, _detail), (5, _cart), (40, _buy)]

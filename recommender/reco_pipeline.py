"""Score each customer's eligible hotels with the served two-sided formula, and evaluate that same formula.

`Scorer` holds the three components fitted on one set of ratings (SVD++, TF-IDF content, demographic) and blends them
with `weights.weights`. `recommend` uses it on every rating to publish the lists; `evaluate` fits it on the paper's
cold-start split and measures it, against single-component baselines, with the paper's own protocol code
(stayreco-experiment/data/preprocessor.py and evaluation/ranking.py, imported rather than copied). What is measured is
exactly what is served.
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

import longtail
from components import CollaborativeFilter, ContentBasedFilter, DemographicFilter
from reco_db import fold
from styles import PARTY_ROOMS, STYLE_AMENITIES, hotel_styles, party_price
from weights import K_USER, weights

HERE = Path(__file__).resolve().parent
# The paper's protocol: next to this file in the Docker image, a sibling folder in the repository.
for _paper in (HERE / "paper", HERE.parent / "stayreco-experiment"):
    if _paper.exists():
        sys.path.append(str(_paper))
        break

MIN_RATINGS = 50
DEMO_COLS = ["gender", "age_group", "country"]
SVDPP = dict(n_factors=50, n_epochs=30, lr=0.005, reg=0.02)
# Hotels stored per customer. Search orders by this list; hotels past it fall back to the default order.
TOP_K = 100
# A hotel whose cheapest room is more than this over the top of the price range, or under its bottom by as much, is
# ranked after the others.
BUDGET_SLACK = 1.2
# The paper's split: 20% of hotels lose every rating, 30% of guests keep only their first 0-19 stays.
SPLIT = dict(test_ratio=0.2, cold_user_ratio=0.3, max_cold_n=19, cold_item_ratio=0.2)
K = 10
# How much the stated preferences still count for a guest with stays: PREF_GAIN * PREF_K / (n + PREF_K) after n rated
# stays (a guest with none gets them in full). The tuned pipeline of 2026-11-23 picked gain 0.5 with K = 3.
PREF_GAIN = 0.5
PREF_K = 3
# A hotel the guest stayed at and rated at least LIKED_AGAIN is suggested again ("Bạn đã ở đây…"); one rated below
# DISLIKED is never suggested to them.
# The random baseline of the evaluation is the mean of this many draws.
RANDOM_DRAWS = 30
LIKED_AGAIN = 4.0
DISLIKED = 3.0
# At most this many hotels the guest already stayed at in the top K of their list: a regular who liked many places
# would otherwise see little but them, and the list is there to find the next one. The others move just below the top
# K, in their order. Not tuned on the evaluation: it scores (guest, hotel) pairs, which this order does not change.
MAX_REVISITS = 3
# Order of the "Gợi ý cho bạn" list once a guest has stays: their predicted rating, nudged by what they chose, the
# nudge (in stars) shrinking as the history grows, by (1 - n/(n + K_USER)), the history's own weight. A new guest's
# list is ordered by what they chose (style, then city, then price range), since that is all there is to go on; a regular's
# by what their stays say, as feeds of the large platforms do. Search filters are where a guest asks for something
# else. Not tuned on the evaluation: it scores (guest, hotel) pairs, which this order does not change.
NUDGE_STYLE = 0.5
NUDGE_CITY = 0.25
NUDGE_OVER_BUDGET = 0.5
NUDGE_NO_ROOM = 0.5
# How the reason names the room that suits each party (`travelParty`).
PARTY_ROOM_WORDS = {"solo": "phòng cho 1 người", "couple": "phòng cho 2 người",
                    "family": "phòng cho gia đình", "group": "phòng cho nhóm"}
assert set(PARTY_ROOM_WORDS) == set(PARTY_ROOMS)
# How many of a demographic group's reviews of a hotel it takes to quote the group's own mean: fewer, and the line
# falls back to every guest's.
MIN_GROUP_REVIEWS = 3
# The signed-out list names a hotel's place among those of its city by mean rating, counting only hotels with at least
# this many reviews (fewer, and one 5★ review would top a city), and only the first CITY_TOP places.
MIN_CITY_REVIEWS = 20
CITY_TOP = 10

AMENITY_WORDS = {
    "pool": "hồ bơi", "view": "view biển view sông ban công", "breakfast": "bữa sáng",
    "spa": "spa massage", "quiet": "yên tĩnh", "tub": "bồn tắm",
    "shuttle": "đưa đón sân bay", "parking": "chỗ đậu xe",
}
# Travel style ids older answers of the preferences screen hold (onboarding no longer asks for one), in words the hotel
# text uses: they still steer the content model's query for the customers who gave them.
STYLE_WORDS = {
    "resort": "khu nghỉ dưỡng ven biển hồ bơi spa villa thư giãn bãi biển riêng",
    "nature": "nhà gỗ rừng thông sinh thái thiên nhiên yên tĩnh trekking vườn núi",
    "foodie": "phố cổ ẩm thực quán ăn chợ đêm văn hoá di sản nấu ăn",
    "business": "trung tâm công tác phòng họp bàn làm việc wifi tốc độ cao doanh nhân",
    "family": "gia đình trẻ em khu vui chơi phòng gia đình rộng hồ bơi trẻ em",
    "chill": "homestay cà phê chụp ảnh thiết kế đẹp decor vintage góc check-in",
}
# Who the guest usually travels with (`travelParty`, asked at onboarding as large booking sites do instead of a purpose):
# the words of the hotels that suit that party, for the content model's query.
PARTY_WORDS = {
    "family": "gia đình trẻ em khu vui chơi phòng gia đình",
    "group": "phòng gia đình rộng nhiều giường",
}
# A hotel style (styles.py) as the reason says it: the amenities that make it, which the guest can check on the hotel's
# page, never the style's name ("công tác" is a guess about a trip, a desk is a fact about a room).
STYLE_PHRASES = {style: ", ".join(name.lower().replace("wi-fi", "Wi-Fi") for name in names)
                 for style, names in STYLE_AMENITIES.items()}
PREFERENCE_KEYS = ("likedHotels", "favouriteCity", "roomAmenities", "preferredViews", "travelStyles", "travelParty")


def _amenity_names(row):
    """The amenity names of one row of reco_db.load_hotels: hotel and room amenities, each a ", "-joined list."""
    return {name.strip() for column in ("amenities", "room_amenities")
            for name in str(row.get(column) or "").split(",") if name.strip()}


def _room_offers(row):
    """(guests a room type holds, its cheapest base price) of one row of reco_db.load_hotels (`room_offers`)."""
    offers = []
    for part in str(row.get("room_offers") or "").split(";"):
        guests, _, price = part.partition(":")
        try:
            offers.append((int(guests), float(price)))
        except ValueError:
            continue
    return offers


def money(amount):
    """Whole dong as the screens write it: 120.000 đ."""
    return f"{int(round(amount)):,}".replace(",", ".") + " đ"


def _split(value):
    return [part.strip() for part in (value or "").split(",") if part.strip()]


def wanted_styles(prefs):
    """The hotel styles the guest's answers ask for: a family party wants family hotels, and an older answer's style
    counts when it is still a hotel style (styles.py)."""
    wanted = {s for s in _split(prefs.get("travelStyles")) if s in STYLE_AMENITIES}
    if prefs.get("travelParty") == "family":
        wanted.add("family")
    return wanted


def cities_of(prefs):
    """The cities the customer picked (onboarding keeps them all; the preferences page keeps one), folded."""
    picked = _split(prefs.get("preferredCities")) or _split(prefs.get("favouriteCity"))
    return {fold(city) for city in picked}


def budget_of(prefs, key="budgetPerNight"):
    """The top of the price range per night (or, with key="budgetMin", its bottom); None when not given."""
    try:
        value = float(prefs.get(key) or "")
        return value if value > 0 else None
    except ValueError:
        return None


class Scorer:
    """The served formula fitted on one set of ratings."""

    def __init__(self, ratings, hotels, customers, amenities, seed=42):
        self.hotels = hotels
        self.amenities = amenities
        self.user_n = ratings.groupby("user_id").size()
        self.item_n = ratings.groupby("item_id").size()
        self.cf = None
        if len(ratings) >= MIN_RATINGS:
            from surprise import Dataset, Reader

            self.cf = CollaborativeFilter(**SVDPP, seed=seed)
            self.cf.model.verbose = False
            self.cf.fit(Dataset.load_from_df(
                ratings[["user_id", "item_id", "rating"]], Reader(rating_scale=(1, 5))
            ).build_full_trainset())
        self.content = ContentBasedFilter(hotels, ratings[ratings["item_id"].isin(hotels["item_id"])])
        self.demographic = DemographicFilter(group_cols=DEMO_COLS, shrinkage=5)
        self.demographic.fit(ratings, customers[["user_id", *DEMO_COLS]])
        # Each group's own reviews of each hotel, unshrunk (mean, count), and the words for each group: what the reason
        # and the "Vì sao?" view quote when the group part carried a hotel.
        demo = customers[["user_id", *DEMO_COLS]].dropna()
        stats = ratings.merge(demo, on="user_id").groupby([*DEMO_COLS, "item_id"])["rating"].agg(["mean", "count"])
        self.group_stats = {key: (float(m), int(n)) for key, m, n in stats.itertuples(name=None)}
        self.country_labels = {}
        if "country_label" in customers:
            for country, label in zip(customers["country"], customers["country_label"]):
                if isinstance(country, str) and isinstance(label, str):
                    self.country_labels.setdefault(country, label)
        self.texts = hotels.set_index("item_id")["text"].to_dict()
        self.names = dict(zip(hotels["item_id"], hotels["name"]))
        self.cities = dict(zip(hotels["item_id"], hotels["city"]))
        # The styles each hotel is (styles.py), read from the amenities it lists, hotel and room amenities together: the
        # same labels the onboarding hotel step, the search filter and the badges use.
        rows = hotels.set_index("item_id")
        self.styles = {item: hotel_styles(_amenity_names(row)) for item, row in rows.iterrows()}
        # Each hotel's room types as (guests, cheapest base price), for the room that suits a party (styles.party_price).
        self.offers = {item: _room_offers(row) for item, row in rows.iterrows()}
        self.prefs = dict(zip(customers["user_id"], customers["preferences"]))
        liked = ratings[(ratings["rating"] >= 4) & ratings["item_id"].isin(self.content.index)]
        self.liked = {user: list(zip(group["item_id"], group["rating"])) for user, group in liked.groupby("user_id")}
        # What each guest gave each hotel they stayed at: a liked one may be suggested again, a disliked one not.
        self.own = {(u, i): float(r) for u, i, r in ratings[["user_id", "item_id", "rating"]].itertuples(index=False)}
        self.disliked = {}
        for (u, i), r in self.own.items():
            if r < DISLIKED:
                self.disliked.setdefault(u, set()).add(i)
        self.item_mean = ratings.groupby("item_id")["rating"].mean()
        self.global_mean = float(ratings["rating"].mean()) if len(ratings) else 3.0
        # Each well-reviewed hotel's place in its city by mean rating (1 = best), for the signed-out list's reasons.
        self.city_rank = {}
        known = [(i, m) for i, m in self.item_mean.items() if self.item_n.get(i, 0) >= MIN_CITY_REVIEWS]
        for city in {fold(self.cities.get(i, "")) for i, _ in known}:
            ranked = sorted((-m, i) for i, m in known if fold(self.cities.get(i, "")) == city)
            for place, (_, i) in enumerate(ranked[:CITY_TOP], 1):
                self.city_rank[i] = place
        # Long tail (longtail.py): which hotels are the short head, how much each guest goes for the rest, and the λ the
        # lists are re-ranked with (0 = the model's order; train.py sets the one chosen on the validation split).
        catalog = hotels["item_id"].to_numpy()
        self.head = longtail.head_items(ratings[ratings["item_id"].isin(catalog)], catalog)
        self.tendency, self.default_tendency = longtail.tail_tendency(
            ratings[ratings["item_id"].isin(catalog)], self.head)
        self.rerank_lambda = 0.0

    def set_customer(self, customer):
        """Take in one customer's current demographic fields and preferences (a row of reco_db.load_customers), so a
        fitted scorer scores them as one fitted with them would, without fitting again (service.py).

        Exact for a customer with no ratings: the CF factors, the content model and the group means are fitted on
        ratings alone, and the customer's fields only say which group and which preferences are theirs. A customer with
        ratings whose demographic fields changed since the fit still counts in their old group's means until the next.
        """
        user = customer["user_id"]
        self.prefs[user] = customer["preferences"]
        group = tuple(customer[col] for col in DEMO_COLS)
        if any(value is None or (isinstance(value, float) and np.isnan(value)) for value in group):
            self.demographic.user_demo.pop(user, None)
        else:
            self.demographic.user_demo[user] = group
            label = customer.get("country_label")
            if isinstance(label, str):
                self.country_labels.setdefault(group[DEMO_COLS.index("country")], label)

    def profile(self, prefs):
        """The preferences as a query in the hotel text's vocabulary."""
        return fold(" ".join(filter(None, [
            prefs.get("favouriteCity"),
            *(STYLE_WORDS.get(style) for style in _split(prefs.get("travelStyles"))),
            PARTY_WORDS.get(prefs.get("travelParty") or ""),
            *(self.amenities.get(key, AMENITY_WORDS.get(key, key)) for key in _split(prefs.get("roomAmenities"))),
            *(self.texts.get(item) for item in _split(prefs.get("likedHotels"))),
            *(self.amenities.get(view) for view in _split(prefs.get("preferredViews"))),
        ])))

    def components(self, user, items):
        """Component predictions and weights of one user over `items`."""
        prefs = self.prefs.get(user, {})
        has_prefs = any(prefs.get(key) for key in PREFERENCE_KEYS)
        users = [user] * len(items)
        a, b, g = weights(self.user_n.get(user, 0), self.item_n.reindex(items, fill_value=0).to_numpy(),
                          has_prefs, use_cf=self.cf is not None)
        cf = self.cf.predict_many(users, items) if self.cf is not None else np.zeros(len(items))
        content = self.content.predict(user, items, self.profile(prefs), pref_gain=PREF_GAIN, pref_k=PREF_K)
        demo = self.demographic.predict_many(users, items)
        served = np.round(np.clip(a * cf + b * content + g * demo, 1, 5), 3)
        return dict(cf=cf, content=content, demo=demo, served=served,
                    a=np.broadcast_to(a, len(items)), b=np.broadcast_to(b, len(items)),
                    g=np.broadcast_to(g, len(items)))

    def popularity(self, items):
        return self.item_mean.reindex(items).fillna(self.global_mean).to_numpy()

    def similar_liked(self, user, item):
        """(hotel, rating) of the hotel this guest rated highly that this one reads most like, or None."""
        liked = self.liked.get(user)
        if not liked or item not in self.content.index:
            return None
        index = self.content.index
        sims = (self.content.vectors[index[item]] @ self.content.vectors[[index[i] for i, _ in liked]].T)
        best, rating = liked[int(np.argmax(sims.toarray().ravel()))]
        return None if best == item else (best, float(rating))

    def similar_picked(self, user, item):
        """The hotel ticked at onboarding (`likedHotels`) this one reads most like, or None; itself if it was ticked."""
        index = self.content.index
        picks = [h for h in _split(self.prefs.get(user, {}).get("likedHotels")) if h in index]
        if not picks or item not in index:
            return None
        if item in picks:
            return item
        sims = self.content.vectors[index[item]] @ self.content.vectors[[index[h] for h in picks]].T
        return picks[int(np.argmax(sims.toarray().ravel()))]

    def group_review(self, user, item):
        """{"gender", "ageGroup", "nationality", "rating", "reviews"}: how the guest's demographic group rated this
        hotel, from its own reviews; None without a group or with fewer than MIN_GROUP_REVIEWS of them. The page puts
        the group in words, in its own language."""
        group = self.demographic.user_demo.get(user) if user is not None else None
        stat = self.group_stats.get(tuple(group) + (item,)) if group else None
        if not stat or stat[1] < MIN_GROUP_REVIEWS:
            return None
        values = dict(zip(DEMO_COLS, group))
        return {"gender": values["gender"], "ageGroup": values["age_group"],
                "nationality": self.country_labels.get(values["country"]) or str(values["country"]).title(),
                "rating": round(stat[0], 1), "reviews": stat[1]}

    def fit_parts(self, user, item, within):
        """What of the guest's own answers this hotel meets: their styles, a city they picked, a room for their party,
        a price within their range."""
        prefs = self.prefs.get(user, {})
        parts = []
        styles = self.matched_styles(user, item)
        if styles:
            parts.append("có " + ", ".join(STYLE_PHRASES[style] for style in styles))
        city = self.cities.get(item, "")
        if city and fold(city) in cities_of(prefs):
            parts.append(f"ở {city}")
        room = self.party_room(user, item)
        if room:
            parts.append(f"có {PARTY_ROOM_WORDS[room['party']]} từ {money(room['from'])}")
        if within:
            parts.append("trong ngân sách")
        return parts

    def chosen_fit(self, user, item, within):
        """Whether the hotel meets something the guest chose: a style, a city they picked, or a price within their range.
        A room for their party alone is not: nearly every hotel has one."""
        city = self.cities.get(item, "")
        return bool(self.matched_styles(user, item) or within
                    or (city and fold(city) in cities_of(self.prefs.get(user, {}))))

    def matched_styles(self, user, item):
        """Ids of the hotel styles the guest's answers ask for that this hotel is (`wanted_styles`)."""
        wanted = wanted_styles(self.prefs.get(user, {}))
        return [s for s in STYLE_AMENITIES if s in wanted and s in self.styles.get(item, ())]

    def explain(self, user, item, c, i, *, away, over):
        """What the "Vì sao?" view shows: the weight and predicted rating of each part, and what matched.

        `c` is `components(user, items)` and `i` the position of `item` in it. Weights are the formula's own
        (weights.py), so they add up to 1; a part with no weight has no rating to show.
        """
        def part(weight, value):
            return round(float(value), 3) if weight > 0 else None

        a, b, g = float(c["a"][i]), float(c["b"][i]), float(c["g"][i])
        similar = self.similar_liked(user, item) if user is not None else None
        picked = self.similar_picked(user, item) if user is not None and not similar else None
        own = self.own.get((user, item))
        return {
            "weights": {"history": round(a, 3), "content": round(b, 3), "group": round(g, 3)},
            "scores": {"history": part(a, c["cf"][i]), "content": part(b, c["content"][i]),
                       "group": part(g, c["demo"][i])},
            "stays": int(self.user_n.get(user, 0)) if user is not None else 0,
            "hotelRatings": int(self.item_n.get(item, 0)),
            "own": round(own, 1) if own is not None else None,
            "similar": {"hotelId": similar[0], "name": self.names.get(similar[0]), "rating": round(similar[1], 1)}
            if similar else None,
            # No stay to compare with: the hotel it reads most like among those ticked at onboarding.
            "picked": {"hotelId": picked, "name": self.names.get(picked)} if picked else None,
            "styles": self.matched_styles(user, item) if user is not None else [],
            "inCity": None if user is None or not cities_of(self.prefs.get(user, {})) else not away,
            "overBudget": bool(over),
            "partyRoom": self.party_room(user, item),
            "groupReview": self.group_review(user, item),
        }

    def party_room(self, user, item):
        """The room that suits the party the guest travels with, {"party", "from"}; None when they gave none or the
        hotel has no such room."""
        party = self.prefs.get(user, {}).get("travelParty") if user is not None else None
        price = party_price(self.offers.get(item, ()), party)
        return None if price is None else {"party": party, "from": price}

    def reason(self, user, item, a, b, g, *, away=False, within=False, over=False):
        """One line the guest can read: which part of the score carried this hotel.

        `away`: the hotel is outside the cities the guest picked, so it is listed after them and the line says why it
        is there at all. `within`: its price (of the room for their party) is inside the range they gave, with no slack,
        so the line may say so; a price up to 20% over still ranks with those inside, but is not called within it.
        `over`: more than 20% over their range, which the line says instead of calling the hotel a fit.
        """
        # A new hotel is told by the "Mới" badge on its picture; the line says it only on the signed-out list, where
        # nothing else can be said of it.
        fresh = self.item_n.get(item, 0) == 0
        new = ""
        if away:
            # Same words as AWAY_SENTENCE in backend/…/preference-ranking.ts: the search drops them from its cards.
            new = "Ngoài điểm đến bạn chọn. " + new
        if user is None:
            # Every signed-out card would read the same: name the hotel's place in its city instead.
            place, city = self.city_rank.get(item), self.cities.get(item, "")
            if place == 1:
                return new + f"Được chấm cao nhất ở {city}."
            if place:
                return new + f"Được chấm cao thứ {place} ở {city}."
            if fresh:
                return new + "Khách sạn mới trên StayReco."
            return new.strip() or "Được khách StayReco đánh giá cao."
        mine = self.own.get((user, item))
        if mine is not None and mine >= LIKED_AGAIN:
            return new + f"Bạn đã ở đây và chấm {mine:.1f}★."
        # The line names the part of the score that carried the hotel, and nothing more, so a card reads short; what of
        # the guest's answers it meets is listed only when that is the reason itself (no stay to compare with). The group is "nhóm của bạn" here: every
        # card of one guest names the same group, so the page names it once (the profile) and the "Vì sao?" view
        # spells it out.
        parts = self.fit_parts(user, item, within)
        if a >= max(b, g) and a > 0:
            # The history carried it: that alone is the reason, kept short (the "Vì sao?" view lists the rest).
            return new + "Khách có gu giống bạn đánh giá cao nơi này."
        elif b >= g:
            similar = self.similar_liked(user, item)
            if similar:
                best, rating = similar
                head = f"Giống {self.names.get(best, 'nơi')}, nơi bạn chấm {rating:.1f}★"
            elif parts:
                return new + fit_line(parts, chosen=self.chosen_fit(user, item, within), over=over)
            elif self.user_n.get(user, 0) == 0 and not self.prefs.get(user):
                # No stay and no answer: the content part only gave its default, so nothing of theirs was matched. It
                # carried the hotel because the group had no review of it, which is what a new hotel looks like.
                head = "Khách sạn mới trên StayReco" if fresh else "Được nhiều khách StayReco đánh giá cao"
            else:
                head = "Mô tả khớp với những gì bạn tìm"
        else:
            review = self.group_review(user, item)
            if review:
                head = f"Nhóm khách giống bạn chấm {review['rating']:.1f}★ ({review['reviews']} đánh giá)"
            elif user not in self.demographic.user_demo:
                # No age, gender or nationality on the profile: the "group" part is every guest's mean for the hotel.
                head = "Được nhiều khách StayReco đánh giá cao"
            else:
                head = "Nhóm khách giống bạn đánh giá cao nơi này"
        # One reason, kept short: what of their answers the hotel meets is in the "Vì sao?" view.
        return new + head + "."


def fit_line(parts, *, chosen, over):
    """The line for a hotel carried by the guest's answers. It is called a fit ("Hợp sở thích") only when it meets
    something they chose and is not well over their budget; otherwise the facts alone, the budget said first."""
    if over:
        return "Trên ngân sách bạn đặt: " + " · ".join(parts) + "."
    if chosen:
        return "Hợp sở thích của bạn: " + " · ".join(parts) + "."
    text = " · ".join(parts)
    return text[:1].upper() + text[1:] + "."


def cap_revisits(stayed, k=K, cap=MAX_REVISITS):
    """Indices into a ranked list that keep at most `cap` of the `stayed` positions in its top `k`: the extra ones move
    to just below the top `k`, each kept in its order."""
    stayed = np.asarray(stayed, dtype=bool)
    n = len(stayed)
    top, extra = [], []
    kept = 0
    for i in range(n):
        if len(top) >= k:
            break
        if stayed[i]:
            if kept >= cap:
                extra.append(i)
                continue
            kept += 1
        top.append(i)
    placed = set(top) | set(extra)
    rest = [i for i in range(n) if i not in placed]
    return np.array(top + extra + rest, dtype=int)


def recommend(scorer, customers, booked, top_k=TOP_K, include_public=True, before=None):
    """Yields (customer, hotel, score, rank, reason, explanation): the signed-out list (unless `include_public` is off), then the
    top-K per customer.

    Each list is then re-ranked for the long tail with `scorer.rerank_lambda` (longtail.py), within each tier of the
    order below. `before`, a Counter when given, counts the hotels of every customer's top 10 as the model ordered
    them, so the admin page can show the long tail before and after.

    `booked` holds the hotels each customer has a stay coming up or under way at (reco_db.load_booked): those are left
    out, as are hotels they rated below DISLIKED. A hotel they stayed at and liked stays in the list and may come back
    ("Bạn đã ở đây…"); the score decides its place, as for any other hotel, but no more than MAX_REVISITS of them
    make the top K (cap_revisits). Search shows every hotel anyway. Nothing is
    removed for taste. A customer with no stay (and the signed-out list) is ordered by what they chose: hotels with no
    room for the party they travel with last (styles.PARTY_ROOMS), then hotels of none of the styles their answers ask
    for after the ones that are, then hotels outside the cities picked after the ones in them,
    then within each of those the hotels well outside the price range after the others, the nearest to it first. A customer with stays is ordered by the score, what they
    chose only nudging it (NUDGE_*), less the more stays there are.
    """
    hotels = scorer.hotels
    if hotels.empty:
        return
    min_price = hotels.set_index("item_id")["min_price"]
    city_of = hotels.set_index("item_id")["city"].map(fold)
    public = [(None, {})] if include_public else []
    for user, prefs in [*public, *zip(customers["user_id"], customers["preferences"])]:
        skip = set(booked.get(user, ())) | scorer.disliked.get(user, set())
        items = hotels.loc[~hotels["item_id"].isin(skip), "item_id"].to_numpy()
        if not len(items):
            continue
        c = scorer.components(user, items)
        budget = budget_of(prefs)
        price = min_price.reindex(items).fillna(0).to_numpy()
        # Who they travel with: hotels with no room for that party come after the others, and the price compared with
        # their range is that of the room that suits them, not of the hotel's smallest.
        party = prefs.get("travelParty")
        if party in PARTY_ROOMS:
            room_price = np.array([party_price(scorer.offers.get(i, ()), party) or np.nan for i in items], dtype=float)
            no_room = np.isnan(room_price)
            price = np.where(no_room, price, np.nan_to_num(room_price))
        else:
            no_room = np.zeros(len(items), dtype=bool)
        over = (price > budget * BUDGET_SLACK) if budget else np.zeros(len(items), dtype=bool)
        budget_min = budget_of(prefs, "budgetMin")
        under = ((price > 0) & (price * BUDGET_SLACK < budget_min)) if budget_min else np.zeros(len(items), dtype=bool)
        outside = over | under
        # Inside the range as the guest gave it, without the slack: what the reason may call "trong ngân sách".
        within = ((price <= budget) if budget else np.zeros(len(items), dtype=bool)) & ~under
        if budget_min:
            within &= price >= budget_min
        # How far outside the range, per night: the nearest come first among those outside it.
        gap = np.where(over, price - (budget or 0), np.where(under, (budget_min or 0) - price, 0.0))
        cities = cities_of(prefs)
        away = ~city_of.reindex(items).isin(cities).to_numpy() if cities else np.zeros(len(items), dtype=bool)
        chosen = wanted_styles(prefs)
        off_style = (np.array([not (scorer.styles.get(i, set()) & chosen) for i in items])
                     if chosen else np.zeros(len(items), dtype=bool))
        n = scorer.user_n.get(user, 0) if user is not None else 0
        if n == 0:
            # No stay: what they chose is all there is. np.lexsort sorts by the last key first: of a chosen style, then
            # in a city picked, then within the price range (outside it, the nearest first), then by score. Style
            # before city: a resort lover is better served by a resort elsewhere than a kids' club nearby. Style and
            # city before price: a range no hotel of their style meets would otherwise fill the list with hotels of
            # styles they never chose. Each hotel outside the range is its own tier, so the long-tail re-rank keeps
            # the nearest first.
            key = c["served"]
            # A room for their party before anything else: a hotel with none cannot take them as they travel.
            # Price in three tiers: within the range, then up to 20% over it (still offered), then well outside it. A
            # hotel just over must not sit above one within: only the second is called "trong ngân sách".
            price_tier = np.where(outside, 2, np.where(within | (not budget), 0, 1))
            order = np.lexsort((items, -key, gap, price_tier, away, off_style, no_room))
            group = (no_room.astype(int) * 12 + off_style.astype(int) * 6 + away.astype(int) * 3
                     + price_tier)[order]
            tiers = group * (len(order) + 1) + np.where(outside[order], np.arange(len(order)), 0)
        else:
            # Stays: the score leads, what they chose nudges it, less as the history grows (n / (n + K_USER)).
            nudge = (1 - n / (n + K_USER)) * (NUDGE_STYLE * ~off_style + NUDGE_CITY * ~away
                                              - NUDGE_OVER_BUDGET * outside - NUDGE_NO_ROOM * no_room)
            key = c["served"] + nudge
            order = np.lexsort((items, -key))
            tiers = np.zeros(len(order), dtype=int)
        if before is not None and user is not None:
            before.update(items[order[:K]].tolist())
        tail = ~np.isin(items[order], list(scorer.head))
        tendency = scorer.tendency.get(user, scorer.default_tendency)
        order = order[longtail.rerank(key[order], tail, tendency, scorer.rerank_lambda, tiers=tiers)]
        if user is not None:
            stayed = np.array([(user, items[i]) in scorer.own for i in order], dtype=bool)
            order = order[cap_revisits(stayed)]
        order = order[:top_k]
        for rank, i in enumerate(order, 1):
            # "Ngoài điểm đến bạn chọn" explains why a hotel outside the cities picked is listed at all, which only a
            # customer with no stay needs: their list is ordered by those cities. A regular's is ordered by their trips.
            yield (user, items[i], float(c["served"][i]), rank,
                   scorer.reason(user, items[i], c["a"][i], c["b"][i], c["g"][i], away=bool(away[i]) and n == 0,
                                 within=bool(within[i]), over=bool(over[i])),
                   scorer.explain(user, items[i], c, i, away=bool(away[i]), over=bool(over[i])))


def _predict_pairs(scorer, users, items):
    """Component and baseline predictions for arbitrary (user, hotel) pairs, grouped by user."""
    users, items = np.asarray(users, dtype=object), np.asarray(items, dtype=object)
    out = {key: np.zeros(len(users)) for key in ("served", "cf", "content", "pop")}
    for user in pd.unique(users):
        pos = np.flatnonzero(users == user)
        c = scorer.components(user, items[pos])
        out["served"][pos] = c["served"]
        out["cf"][pos] = c["cf"] if scorer.cf is not None else np.nan
        out["content"][pos] = c["content"]
        out["pop"][pos] = scorer.popularity(items[pos])
    return out


def evaluate(ratings, hotels, customers, amenities, seed=42, log=print):
    """The paper's protocol on the app's data, applied to the served formula and three baselines.

    Returns (headline metrics of the served formula, per-method comparison, split sizes), or None when there are too
    few ratings or nobody in the held-out set liked a hotel.
    """
    from data.preprocessor import simulate_cold_start
    from evaluation.ranking import (RELEVANCE_THRESHOLD, build_candidate_frame, cold_item_share, rank_metrics,
                                    rank_metrics_by_group)

    catalog = hotels["item_id"].to_numpy()
    ratings = ratings[ratings["item_id"].isin(catalog)]
    if len(ratings) < MIN_RATINGS:
        log(f"Evaluation skipped: {len(ratings)} ratings of bookable hotels (need {MIN_RATINGS}).")
        return None
    train, test = simulate_cold_start(ratings, seed=seed, **SPLIT)
    if not (test["rating"] >= RELEVANCE_THRESHOLD).any():
        log("Evaluation skipped: nobody in the held-out set rated a hotel 4 or more.")
        return None
    scorer = Scorer(train, hotels, customers, amenities, seed)
    on_test = _predict_pairs(scorer, test["user_id"], test["item_id"])
    frame, n_rel = build_candidate_frame(train, test, catalog)
    on_frame = _predict_pairs(scorer, frame["user_id"], frame["item_id"])

    # The floor every method is read against: hotels in an order that knows nothing. One draw is noisy on a group of
    # a dozen guests, so its figures are the mean of RANDOM_DRAWS draws (fixed seed, so runs compare).
    rng = np.random.default_rng(seed)
    draws = [(rng.uniform(1, 5, len(test)), rng.uniform(1, 5, len(frame))) for _ in range(RANDOM_DRAWS)]
    on_test["random"], on_frame["random"] = draws[0]

    cold = frame["item_n"].to_numpy() == 0
    n_cold = len(set(frame.loc[cold, "item_id"]))
    # Long tail: the head is the 20% of hotels with the most ratings in train, the tail everything else.
    head = longtail.head_items(train, catalog)

    # The long-tail re-ranking (longtail.py): λ chosen on a validation split of the training ratings, never on test,
    # then the served formula is measured re-ranked with it, and as the model alone ("before re-rank").
    rerank_info = _choose_rerank_lambda(train, hotels, customers, amenities, catalog, seed, log)
    lam = rerank_info["lambda"]
    raw = on_frame["served"]
    on_frame["served"] = longtail.rerank_frame(frame, raw, scorer.head, scorer.tendency, scorer.default_tendency,
                                               lam, K)
    on_frame["before_rerank"] = raw
    on_test["before_rerank"] = on_test["served"]
    # Users by how much the model knows about them: the cold-start groups of the paper, with the guests of no stay
    # split by whether they answered onboarding, since those answers are all the model has for them.
    stays = frame.groupby("user_id")["n"].first()
    prefs = dict(zip(customers["user_id"], customers["preferences"]))
    stated = lambda user: any(prefs.get(user, {}).get(key) for key in PREFERENCE_KEYS)
    user_groups = pd.Series({user: ("0-prefs" if stated(user) else "0-none") if n == 0 else ("1-4" if n < 5 else "5+")
                             for user, n in stays.items()})
    names = {"served": "StayReco two-sided (served)", "before_rerank": "StayReco before long-tail re-rank",
             "cf": "CF only (SVD++)", "content": "Content only", "pop": "Popularity", "random": "Random"}
    comparison = {}
    for key, name in names.items():
        if np.isnan(on_test[key]).any():
            continue
        rm = rank_metrics(frame, on_frame[key], n_rel, top_k=(K,), n_catalog=len(catalog))
        ci = cold_item_share(frame, on_frame[key], top_k=(K,))
        error = on_test[key] - test["rating"].to_numpy()
        by_group = rank_metrics_by_group(frame, on_frame[key], n_rel, user_groups, top_k=(K,),
                                         n_catalog=len(catalog))
        if key == "random":
            comparison[name] = _mean_of_draws(draws, test, frame, n_rel, catalog, head, user_groups, n_cold)
            continue
        comparison[name] = {
            "rmse": float(np.sqrt(np.mean(error ** 2))), "mae": float(np.mean(np.abs(error))),
            "precision": rm[f"p@{K}"], "recall": rm[f"r@{K}"], "ndcg": rm[f"ndcg@{K}"],
            "new_share": ci[f"newitem@{K}"],
            "coldstart_coverage": _cold_coverage(frame, on_frame[key], n_cold),
            "coverage": rm[f"cov@{K}"],
            "tail_share": _tail_share(frame, on_frame[key], head),
            "by_group": {group: {"users": int(m["n_users"]), "recall": m[f"r@{K}"], "ndcg": m[f"ndcg@{K}"]}
                         for group, m in by_group.items()},
        }
    metrics = {**comparison[names["served"]], "k": K, "threshold": RELEVANCE_THRESHOLD}
    split = {**SPLIT, "train": len(train), "test": len(test), "ranked_users": int(len(n_rel)),
             "catalog": int(len(catalog)), "hidden_or_new_hotels": n_cold}
    return metrics, comparison, split, rerank_info


def _choose_rerank_lambda(train, hotels, customers, amenities, catalog, seed, log):
    """λ for the long-tail re-ranking, tried on a validation split carved out of `train` the way test was carved out.

    Returns {"lambda", "grid": [{"lambda", "ndcg", "tail_share"}]}; λ = 0 when the split leaves nothing to rank.
    """
    from data.preprocessor import simulate_cold_start
    from evaluation.ranking import RELEVANCE_THRESHOLD, build_candidate_frame, rank_metrics

    fit, valid = simulate_cold_start(train, seed=seed + 1, **SPLIT)
    if len(fit) < MIN_RATINGS or not (valid["rating"] >= RELEVANCE_THRESHOLD).any():
        log("Long-tail re-ranking: too few ratings for a validation split, λ = 0.")
        return {"lambda": 0.0, "grid": []}
    scorer = Scorer(fit, hotels, customers, amenities, seed)
    frame, n_rel = build_candidate_frame(fit, valid, catalog)
    pred = _predict_pairs(scorer, frame["user_id"], frame["item_id"])["served"]
    grid = []
    for lam in longtail.LAMBDAS:
        p = longtail.rerank_frame(frame, pred, scorer.head, scorer.tendency, scorer.default_tendency, lam, K)
        ndcg = rank_metrics(frame, p, n_rel, top_k=(K,), n_catalog=len(catalog))[f"ndcg@{K}"]
        grid.append({"lambda": float(lam), "ndcg": float(ndcg), "tail_share": _tail_share(frame, p, scorer.head)})
    lam = longtail.choose_lambda([(g["lambda"], g["ndcg"], g["tail_share"]) for g in grid])
    tried = ", ".join("{}: NDCG {:.3f} tail {:.2f}".format(g["lambda"], g["ndcg"], g["tail_share"]) for g in grid)
    log(f"Long-tail re-ranking: λ = {lam} chosen on validation ({tried})")
    return {"lambda": float(lam), "grid": grid}


def _mean_of_draws(draws, test, frame, n_rel, catalog, head, user_groups, n_cold):
    """The random baseline's figures, each the mean over the draws (by_group too)."""
    from evaluation.ranking import cold_item_share, rank_metrics, rank_metrics_by_group

    rows = []
    for on_test, on_frame in draws:
        rm = rank_metrics(frame, on_frame, n_rel, top_k=(K,), n_catalog=len(catalog))
        ci = cold_item_share(frame, on_frame, top_k=(K,))
        error = on_test - test["rating"].to_numpy()
        groups = rank_metrics_by_group(frame, on_frame, n_rel, user_groups, top_k=(K,), n_catalog=len(catalog))
        rows.append({
            "rmse": float(np.sqrt(np.mean(error ** 2))), "mae": float(np.mean(np.abs(error))),
            "precision": rm[f"p@{K}"], "recall": rm[f"r@{K}"], "ndcg": rm[f"ndcg@{K}"],
            "new_share": ci[f"newitem@{K}"], "coldstart_coverage": _cold_coverage(frame, on_frame, n_cold),
            "coverage": rm[f"cov@{K}"], "tail_share": _tail_share(frame, on_frame, head),
            "by_group": {g: {"users": int(m["n_users"]), "recall": m[f"r@{K}"], "ndcg": m[f"ndcg@{K}"]}
                         for g, m in groups.items()},
        })
    mean = {key: float(np.mean([row[key] for row in rows])) for key in rows[0] if key != "by_group"}
    mean["by_group"] = {g: {"users": rows[0]["by_group"][g]["users"],
                            "recall": float(np.mean([row["by_group"][g]["recall"] for row in rows])),
                            "ndcg": float(np.mean([row["by_group"][g]["ndcg"] for row in rows]))}
                        for g in rows[0]["by_group"]}
    return mean


def _tail_share(frame, pred, head):
    """Share of the top-K slots given to hotels outside the most rated 20% (the long tail), new hotels included."""
    df = pd.DataFrame({"u": frame["user_id"].to_numpy(), "i": frame["item_id"].to_numpy(), "p": pred})
    top = df.sort_values(["u", "p", "i"], ascending=[True, False, True]).groupby("u").head(K)
    return float((~top["i"].isin(head)).mean())


def _cold_coverage(frame, pred, n_cold):
    """Share of the hotels nobody rated in train that reach some guest's top-K at least once."""
    if not n_cold:
        return float("nan")
    df = pd.DataFrame({"u": frame["user_id"].to_numpy(), "i": frame["item_id"].to_numpy(), "p": pred,
                       "cold": frame["item_n"].to_numpy() == 0})
    top = df.sort_values(["u", "p", "i"], ascending=[True, False, True]).groupby("u").head(K)
    return float(top.loc[top["cold"], "i"].nunique() / n_cold)

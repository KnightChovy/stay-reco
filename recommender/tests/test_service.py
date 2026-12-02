import json
import threading
import unittest
import urllib.error
import urllib.request
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from unittest import mock

import pandas as pd

import reco_db
import service
from reco_pipeline import Scorer, recommend

TOKEN = "0123456789abcdef-test"
NEW = "00000000-0000-4000-8000-000000000099"


def hotels_frame():
    texts = ["khu nghi duong ven bien ho boi spa villa", "homestay pho co cafe chup anh", "khach san cong tac trung tam",
             "resort gia dinh tre em ho boi", "nha nghi yen tinh thien nhien nui rung", "boutique pho co am thuc"] * 3
    return pd.DataFrame({
        "item_id": [f"hotel-{i}" for i in range(len(texts))],
        "name": [f"Hotel {i}" for i in range(len(texts))],
        "city": ["Đà Nẵng", "Hà Nội", "Đà Lạt"] * 6,
        "text": [f"{t} {i}" for i, t in enumerate(texts)],
        "min_price": [1_000_000 + 100_000 * i for i in range(len(texts))],
    })


def guests():
    rows = []
    for u in range(40):
        rows.append({"user_id": f"u{u}", "gender": "MALE" if u % 2 else "FEMALE",
                     "age_group": "<25" if u % 3 else "45+", "country": "viet nam", "preferences": {}})
    return pd.DataFrame(rows)


def ratings_frame():
    rows = []
    for u in range(40):
        for h in range(18):
            if (u + h) % 3 == 0:
                young = u % 3 != 0
                rating = 5.0 if (h % 2 == 0) == young else 2.5 + (u % 4) * 0.4
                rows.append({"user_id": f"u{u}", "item_id": f"hotel-{h}", "rating": rating, "timestamp": u * 100 + h})
    return pd.DataFrame(rows)


def newcomer(prefs=None, age_group="<25"):
    return pd.DataFrame([{"user_id": NEW, "gender": "FEMALE", "age_group": age_group, "country": "viet nam",
                          "preferences": prefs or {}}])


class SetCustomerTest(unittest.TestCase):
    """A scorer fitted without a newcomer and told about them scores them exactly as one fitted with them."""

    def check(self, person):
        hotels, ratings = hotels_frame(), ratings_frame()
        fitted_with = Scorer(ratings, hotels, pd.concat([guests(), person], ignore_index=True), {})
        fitted_without = Scorer(ratings, hotels, guests(), {})
        fitted_without.set_customer(person.iloc[0])
        expected = list(recommend(fitted_with, person, {}, include_public=False))
        actual = list(recommend(fitted_without, person, {}, include_public=False))
        self.assertTrue(expected)
        self.assertEqual(actual, expected)

    def test_a_newcomer_who_skipped_the_preferences_is_scored_by_their_group(self):
        self.check(newcomer())

    def test_a_newcomer_with_preferences(self):
        self.check(newcomer({"travelStyles": "resort", "preferredCities": "Đà Nẵng", "budgetPerNight": "2000000"}))

    def test_a_newcomer_with_no_group(self):
        self.check(newcomer(age_group=None))

    def test_new_fields_replace_the_old_ones(self):
        hotels, ratings = hotels_frame(), ratings_frame()
        scorer = Scorer(ratings, hotels, guests(), {})
        scorer.set_customer(newcomer(age_group="45+").iloc[0])
        scorer.set_customer(newcomer(age_group=None).iloc[0])
        self.assertNotIn(NEW, scorer.demographic.user_demo)
        scorer.set_customer(newcomer({"travelStyles": "foodie"}).iloc[0])
        self.assertEqual(scorer.prefs[NEW], {"travelStyles": "foodie"})
        self.assertEqual(scorer.demographic.user_demo[NEW], ("FEMALE", "<25", "viet nam"))


class FakeConn:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def commit(self):
        pass

    def execute(self, *args):
        pass


@contextmanager
def fake_db(version=("v1",), run="run-1", customers=None):
    state = {"version": version, "run": run, "written": [], "loads": 0}

    def load_customers(conn, ids=None):
        if ids is None:
            state["loads"] += 1
            return guests()
        frame = customers if customers is not None else newcomer()
        return frame[frame["user_id"].isin(ids)].reset_index(drop=True)

    with mock.patch.multiple(
        reco_db,
        latest_completed_run=lambda conn, algorithm: state["run"],
        data_version=lambda conn: state["version"],
        served_rerank_lambda=lambda conn, algorithm: 0.0,
        load_ratings=lambda conn: ratings_frame(),
        load_hotels=lambda conn: hotels_frame(),
        load_amenities=lambda conn: {},
        load_customers=load_customers,
        load_booked=lambda conn: {NEW: {"hotel-0"}},
        write_customer=lambda conn, run_id, customer_id, rows: state["written"].append((run_id, customer_id, rows))
        or len(rows),
    ):
        yield state


class ModelTest(unittest.TestCase):
    def model(self, **kw):
        return service.Model(connect=FakeConn, **kw)

    def test_scores_into_the_served_run_as_train_customer_does(self):
        with fake_db() as db:
            model = self.model()
            model.score(NEW)
            (run_id, customer_id, rows), = db["written"]
            self.assertEqual((run_id, customer_id), ("run-1", NEW))
            fitted = Scorer(ratings_frame(), hotels_frame(), pd.concat([guests(), newcomer()], ignore_index=True), {})
            self.assertEqual(rows, list(recommend(fitted, newcomer(), {NEW: {"hotel-0"}}, include_public=False)))
            self.assertNotIn("hotel-0", {row[1] for row in rows})

    def test_fits_once_and_again_only_when_the_data_or_the_run_changes(self):
        with fake_db() as db:
            model = self.model()
            model.score(NEW)
            model.score(NEW)
            self.assertEqual(db["loads"], 1)
            db["version"] = ("v2",)
            model.score(NEW)
            self.assertEqual(db["loads"], 2)
            db["run"] = "run-2"
            model.score(NEW)
            self.assertEqual(db["loads"], 3)
            self.assertEqual(db["written"][-1][0], "run-2")

    def test_fits_again_when_too_old(self):
        with fake_db() as db:
            model = self.model(max_age_s=-1)
            model.score(NEW)
            model.score(NEW)
            self.assertEqual(db["loads"], 2)

    def test_no_run_or_unknown_customer_writes_nothing(self):
        with fake_db(run=None) as db:
            self.model().score(NEW)
            self.assertEqual(db["written"], [])
        with fake_db(customers=newcomer().iloc[0:0]) as db:
            self.model().score(NEW)
            self.assertEqual(db["written"], [])

    def test_a_customer_queued_twice_is_scored_once(self):
        model = self.model()
        self.assertTrue(model.request("a"))
        self.assertFalse(model.request("a"))
        self.assertTrue(model.request("b"))
        self.assertEqual(model.queue.qsize(), 2)


class HttpTest(unittest.TestCase):
    def setUp(self):
        self.model = service.Model(connect=FakeConn)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), service.handler_for(self.model, TOKEN))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def call(self, method, path, token=TOKEN):
        req = urllib.request.Request(self.base + path, method=method,
                                     headers={"Authorization": f"Bearer {token}"} if token else {})
        try:
            with urllib.request.urlopen(req, timeout=5) as res:
                return res.status, json.loads(res.read())
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read())

    def test_health(self):
        status, body = self.call("GET", "/health", token=None)
        self.assertEqual(status, 200)
        self.assertEqual((body["ok"], body["fitted"]), (True, False))

    def test_refresh_needs_the_token(self):
        self.assertEqual(self.call("POST", f"/customers/{NEW}/refresh", token=None)[0], 401)
        self.assertEqual(self.call("POST", f"/customers/{NEW}/refresh", token="wrong")[0], 401)
        self.assertEqual(self.model.queue.qsize(), 0)

    def test_refresh_queues_the_customer(self):
        self.assertEqual(self.call("POST", f"/customers/{NEW}/refresh"), (202, {"queued": True}))
        self.assertEqual(self.call("POST", f"/customers/{NEW}/refresh"), (202, {"queued": False}))
        self.assertEqual(self.model.queue.get_nowait(), NEW)

    def test_refresh_rejects_what_is_not_a_uuid(self):
        self.assertEqual(self.call("POST", "/customers/1;drop/refresh")[0], 400)
        self.assertEqual(self.call("POST", "/nothing")[0], 404)


if __name__ == "__main__":
    unittest.main()

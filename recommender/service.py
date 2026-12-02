"""The recommender as a long-running HTTP service, for a deployment where the API has no Python beside it (Render).

It does what `train.py --customer` does, without fitting the model again for every customer: the scorer is fitted once,
kept in memory, and fitted again only when what it was fitted on changes (a new published run, new or hidden reviews,
hotels or rooms changed: reco_db.data_version) or it is older than RECO_MAX_MODEL_AGE_MIN. A customer's own fields
(demographic group, preferences) are read fresh for every request and taken in with Scorer.set_customer, which is exact
for a customer with no ratings, the case this exists for: someone who just signed up or just gave their preferences.

    POST /customers/<id>/refresh   Authorization: Bearer <RECOMMENDER_TOKEN>   -> 202, scored in the background
    GET  /health                                                              -> 200 with the model's state

The backend calls the first (ModelRefreshService, when RECOMMENDER_URL is set) and does not wait: one worker scores the
queue in order, a customer asked for again while queued is scored once. The nightly `train.py` still publishes the runs.

Environment: DATABASE_URL, RECOMMENDER_TOKEN (required), PORT (default 8000), RECO_MAX_MODEL_AGE_MIN (default 360),
RECO_TOP_K (hotels written per customer, default reco_pipeline.TOP_K; keep it equal to the nightly run's --top-k).
"""

import hmac
import json
import os
import queue
import re
import sys
import threading
import time
import traceback
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import reco_db
import reco_pipeline

ALGORITHM = "two-sided-shrinkage"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)
ROUTE = re.compile(r"^/customers/([^/]+)/refresh/?$")


def log(message):
    print(f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ} {message}", flush=True)


class Model:
    """The fitted scorer and the queue of customers to score. Only the worker thread touches the scorer."""

    def __init__(self, connect=reco_db.connect, max_age_s=360 * 60, top_k=reco_pipeline.TOP_K, seed=42):
        self.connect = connect
        self.max_age_s = max_age_s
        self.top_k = top_k
        self.seed = seed
        self.scorer = None
        self.run_id = None
        self.version = None
        self.fitted_at = None
        self.fit_seconds = None
        self.scored = 0
        self.last_error = None
        self.queue = queue.Queue()
        self.pending = set()
        self.lock = threading.Lock()

    # ── Queue ────────────────────────────────────────────────
    def request(self, customer_id):
        """Queues a customer; False when they are already waiting (they will be scored with their newest fields)."""
        with self.lock:
            if customer_id in self.pending:
                return False
            self.pending.add(customer_id)
        self.queue.put(customer_id)
        return True

    def work(self):
        """The worker loop: fits once at start, so the first customer does not wait for it, then scores the queue."""
        try:
            with self.connect() as conn:
                self.ensure_fitted(conn)
        except Exception as err:  # noqa: BLE001 - logged; the next request tries again
            self.fail("first fit", err)
        while True:
            customer_id = self.queue.get()
            with self.lock:
                self.pending.discard(customer_id)
            try:
                self.score(customer_id)
            except Exception as err:  # noqa: BLE001 - one customer's failure must not stop the worker
                self.fail(f"customer {customer_id}", err)

    def fail(self, what, err):
        self.last_error = f"{what}: {err}"
        log(f"Failed ({what}): {err}")
        traceback.print_exc(file=sys.stdout)

    # ── Model ────────────────────────────────────────────────
    def ensure_fitted(self, conn):
        """Fits the scorer again when the served run, the data it is fitted on or its age says so. False: no run yet."""
        run_id = reco_db.latest_completed_run(conn, ALGORITHM)
        version = reco_db.data_version(conn)
        conn.commit()
        if not run_id:
            return False
        stale = self.fitted_at is None or time.monotonic() - self.fitted_at > self.max_age_s
        if self.scorer is not None and run_id == self.run_id and version == self.version and not stale:
            return True
        started = time.monotonic()
        # The same reads and fit as train.py --customer: everyone, so the groups and the CF factors need all of them.
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        ratings, hotels, customers, amenities = (
            reco_db.load_ratings(conn), reco_db.load_hotels(conn), reco_db.load_customers(conn),
            reco_db.load_amenities(conn))
        conn.commit()
        scorer = reco_pipeline.Scorer(ratings, hotels, customers, amenities, seed=self.seed)
        scorer.rerank_lambda = reco_db.served_rerank_lambda(conn, ALGORITHM)
        conn.commit()
        self.scorer, self.run_id, self.version = scorer, run_id, version
        self.fitted_at = time.monotonic()
        self.fit_seconds = round(self.fitted_at - started, 1)
        log(f"Fitted on {len(ratings):,} ratings, {len(hotels)} hotels for run {run_id} in {self.fit_seconds} s")
        return True

    def score(self, customer_id):
        """train.py --customer for one customer, on the fitted scorer."""
        started = time.monotonic()
        with self.connect() as conn:
            if not self.ensure_fitted(conn):
                log(f"No published run yet: customer {customer_id} keeps the list ranked from their preferences.")
                return
            customer = reco_db.load_customers(conn, [customer_id])
            booked = reco_db.load_booked(conn)
            conn.commit()
            if customer.empty:
                log(f"Customer {customer_id} is not an active customer; skipped.")
                return
            self.scorer.set_customer(customer.iloc[0])
            rows = list(reco_pipeline.recommend(self.scorer, customer, booked, top_k=self.top_k,
                                                include_public=False))
            written = reco_db.write_customer(conn, self.run_id, customer_id, rows)
        self.scored += 1
        log(f"Wrote {written} hotels for {customer_id} into run {self.run_id} "
            f"in {round((time.monotonic() - started) * 1000)} ms")

    def health(self):
        return {
            "ok": True,
            "fitted": self.scorer is not None,
            "run": self.run_id,
            "fitSeconds": self.fit_seconds,
            "modelAgeSeconds": None if self.fitted_at is None else round(time.monotonic() - self.fitted_at),
            "queued": self.queue.qsize(),
            "scored": self.scored,
            "lastError": self.last_error,
        }


def handler_for(model, token):
    """The request handler class, bound to a model and the shared token."""

    class Handler(BaseHTTPRequestHandler):
        server_version = "stayreco-recommender"

        def send(self, status, body):
            data = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):  # noqa: N802 - http.server's naming
            if self.path.rstrip("/") in ("/health", ""):
                return self.send(200, model.health())
            return self.send(404, {"error": "not found"})

        do_HEAD = do_GET  # noqa: N815 - Render's health check may use HEAD

        def do_POST(self):  # noqa: N802
            match = ROUTE.match(self.path)
            if not match:
                return self.send(404, {"error": "not found"})
            given = self.headers.get("Authorization", "")
            if not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
                return self.send(401, {"error": "unauthorized"})
            customer_id = match.group(1)
            if not UUID.match(customer_id):
                return self.send(400, {"error": "customer id must be a UUID"})
            queued = model.request(customer_id.lower())
            return self.send(202, {"queued": queued})

        def log_message(self, fmt, *args):
            if not self.path.startswith("/health"):
                log(f"{self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")

    return Handler


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    token = os.environ.get("RECOMMENDER_TOKEN", "")
    if len(token) < 16:
        raise SystemExit("RECOMMENDER_TOKEN must be set (at least 16 characters).")
    reco_db.database_url()  # fail at start, not on the first request, when DATABASE_URL is missing
    model = Model(max_age_s=int(os.environ.get("RECO_MAX_MODEL_AGE_MIN", "360")) * 60,
                  top_k=int(os.environ.get("RECO_TOP_K", str(reco_pipeline.TOP_K))))
    threading.Thread(target=model.work, name="scorer", daemon=True).start()
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("0.0.0.0", port), handler_for(model, token))
    log(f"Recommender service listening on port {port}")
    server.serve_forever()


if __name__ == "__main__":
    main()

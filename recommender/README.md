# StayReco recommender

The Python batch reads Postgres, evaluates the served formula, and publishes a new `model_run` with up to 100 ranked hotels per active customer plus one list for signed-out visitors (`recommendation`). NestJS serves the newest completed run: `GET /me/recommendations`, the assistant, and `GET /hotels?sort=recommended` for a signed-in customer, which orders the hotels that pass the search filters by this rank (hotels past the list fall back to stars, price and name). A hotel where the customer has a stay coming up or under way (`PENDING`, `CONFIRMED`, `CHECKED_IN`) is left out of their list, and so is one they rated below 3; a hotel they stayed at and liked may come back, with "Bạn đã ở đây và chấm 4.7★". Search shows every hotel anyway.

## The formula

Two-sided shrinkage (`weights.py`, `k=5`, `k_item=5`, `k_c=3`: the values the paper's grid search picked on this data, fixed rather than re-tuned on every run) blends SVD++, TF-IDF content and a demographic group mean (`components.py`, ported from `stayreco-experiment/models`). Below 50 ratings, the CF weight goes to content. The content query of a customer is built from their preferences: cities, travel styles, room amenities, preferred views and hotels liked at onboarding. A guest with no stays gets it in full; a guest with n rated stays still gets `PREF_GAIN · 3/(n+3)` of it (0.5), so changing preferences changes the list for regulars too.

The list is then ordered, removing nothing. A customer with no stay (and the signed-out list) is ordered by what they chose, since that is all there is: hotels of a travel style the customer chose first, among them the ones in the cities they picked (`preferredCities`, else `favouriteCity`), among those the ones within the price range (cheapest room at most 20% over `budgetPerNight` and at most 20% under `budgetMin`), the others nearest to the range first, and the score last. Style and city come before the price so that a range no hotel of the chosen style meets does not fill the list with hotels of styles the customer never chose. A customer with stays is ordered by the score, what they chose only nudging it: +0.5★ for a chosen style, +0.25★ for a city picked, −0.5★ outside the price range (`NUDGE_*`), times `1 − n/(n+5)`, so less the more stays there are (0.17 of it after 25 stays). It is the "for you" page, as on the large platforms: the answers start the list and the stays take over; a guest asking for something else uses search and its filters. The evaluation scores (guest, hotel) pairs, so the order does not change its figures; the nudges were set, not tuned. A hotel's styles are read from its own text by `styles.py`, the same phrases and rule as the onboarding hotel step (`backend/src/modules/onboarding/onboarding-taste.ts`): at least two phrases of the style, and at least 75% of its strongest style, so a business hotel that mentions the beach is not a resort. Keep the two files in step. Each row carries one reason in Vietnamese saying which part carried it (their own stay, similar guests, a hotel they rated highly, their preferences, guests of their group), marked "Khách sạn mới" for a hotel nobody has rated and "Ngoài điểm đến bạn chọn" for one outside the cities picked. A preference reason names a style only when the hotel is of that style.

## Explanations

Every row carries `explanation` (JSONB) beside `reason`: the weight and predicted rating of each part (history, content, group), the guest's stays and the hotel's ratings, the hotel they rated highly this one reads most like (or, with no stay, the one ticked at onboarding), the styles matched, whether it is in a city they picked and over their budget. The web's "Vì sao?" reads it.

## One customer now (`--customer`)

`python train.py --customer <id>` (repeatable) fits the same formula on the same data and writes only that customer's list into the run the API already serves: no evaluation, no new `model_run`, everyone else's list untouched. The backend runs it (`ModelRefreshService`, when `RECOMMENDER_PYTHON` is set) when a customer finishes onboarding or saves preferences, so a new customer has the model's own list about 3 seconds later instead of after the nightly run; until then the API ranks them from their preferences (`PreferenceRanking`). Checked against the nightly list of a regular: the same 59 hotels, order, scores and reasons. Rows are upserted, so a booking that points at one keeps it.

## As a service, for a host without Python beside the API (`service.py`)

On Render the API runs on a Node runtime with no Python, so it cannot run `train.py --customer`. `service.py` does the same job as a long-running HTTP service: it fits the scorer once, keeps it in memory, and for each customer it is asked about reads their current demographic fields and preferences and writes their list into the served run (`Scorer.set_customer`, exact for a customer with no ratings: tested against a scorer fitted with them, and on the seeded data the same 100 rows as `train.py --customer`). It fits again when the served run, the visible reviews or the bookable hotels and rooms change, or after `RECO_MAX_MODEL_AGE_MIN` (360). A fit on the seeded data takes about 3 s and 150 MB; a customer about 200 ms.

```
POST /customers/<id>/refresh   Authorization: Bearer <RECOMMENDER_TOKEN>   -> 202, scored in the background
GET  /health                                                              -> 200 {"fitted", "run", "queued", "lastError", ...}
```

The backend calls it when `RECOMMENDER_URL` and `RECOMMENDER_TOKEN` are set (they win over `RECOMMENDER_PYTHON`) and does not wait for it; the service queues customers and scores one at a time.

Deploy on Render: **New → Web Service**, this repository, runtime **Docker**, **Root Directory** `recommender`, **Dockerfile Path** `service.Dockerfile`, the region of the database, **Health Check Path** `/health`. Environment: `DATABASE_URL` (the database's internal URL), `RECOMMENDER_TOKEN` (a long random string), `RECO_TOP_K=30`. Then on the API service set `RECOMMENDER_URL` to the service's URL and `RECOMMENDER_TOKEN` to the same string. A free service sleeps after 15 minutes idle and takes about a minute to wake: open `/health` before a demo.

The nightly run is [.github/workflows/recommender-nightly.yml](../.github/workflows/recommender-nightly.yml) (02:00 in Vietnam, or **Run workflow** in the Actions tab), with the repository secret `RECOMMENDER_DATABASE_URL` set to the database's **external** URL. It stores 30 hotels per customer (`--top-k 30`), as does the service: two runs are kept and a third is written beside them, and at 100 per customer that does not fit a small database's disk.

## Evaluation

Every run first evaluates the served formula with the paper's protocol (against content only, CF only, popularity and random, the mean of 30 draws; overall, by guest group `0-prefs` / `0-none` / `1-4` / `5+`, catalogue coverage and long-tail share, all stored in `hyperparameters.comparison` and shown on `/admin/recommender`), imported from `stayreco-experiment/` (`data/preprocessor.py` cold-start split: 20% of hotels hidden, 30% of guests cut to their first 0-19 stays; `evaluation/ranking.py` full-catalogue ranking, K = 10), against CF only, content only and popularity. The served method's numbers go on `model_run` (`rmse`, `mae`, `precision_at_k`, `recall_at_k`, `ndcg_at_k`, `coldstart_coverage`) and the whole comparison in `hyperparameters.comparison`. Below 50 ratings the evaluation is skipped and the list is still published.

On the seeded data (`npm run db:seed:reco`, seed 42, measured 2026-11-26):

| Method | RMSE | P@10 | R@10 | NDCG@10 | New@10 | New hotels shown |
|---|---|---|---|---|---|---|
| **Two-sided (served)** | **0.766** | **0.091** | **0.473** | **0.264** | **0.279** | **97%** |
| Two-sided before 2026-11-26 (`k=40`, `k_c=1`, no preferences for regulars) | 0.778 | 0.080 | 0.400 | 0.213 | 0.178 | 97% |
| CF only (SVD++) | 0.789 | 0.060 | 0.282 | 0.188 | 0.090 | 23% |
| Content only | 0.778 | 0.075 | 0.374 | 0.203 | 0.147 | 87% |
| Popularity | 0.843 | 0.036 | 0.175 | 0.099 | 0.006 | 10% |

The ordering by budget, style and city does not change these figures: the protocol scores pairs, not the published order. `PREF_GAIN` 1.0 scores higher on this split (NDCG@10 0.279) but was not chosen on it, which would tune on the test set; 0.5 is the value the tuned pipeline of 2026-11-23 picked on validation. These are numbers on generated data; they show the pipeline works end to end, not how it will do on real guests.

## Run locally or deploy

Apply the backend migrations before running the image. Build with Docker so the SVD++ extension compiles in Linux; the paper's folder is a second build context:

```sh
docker build --build-context paper=stayreco-experiment -t stayreco-recommender:local recommender
docker run --rm --env-file /etc/stayreco/recommender.env stayreco-recommender:local --dry-run
docker run --rm --env-file /etc/stayreco/recommender.env stayreco-recommender:local
```

`--dry-run` evaluates and scores without writing a run; `--top-k` changes how many hotels are stored per customer. The env file supplies `DATABASE_URL` for a PostgreSQL host reachable **from inside the container** (`host.docker.internal` for a database on the Docker host; attach the application's network if it is a service name). Install [nightly.crontab](./nightly.crontab) in the host's scheduler with the published image tag. A run on the seeded data takes about 20 s.

COPY, the metrics and the status are published in one transaction. A failed job leaves the previous snapshot available and records `FAILED`. The batch keeps the rows of the two latest completed snapshots and any older rows referenced by bookings. Before the first new snapshot, NestJS can still serve the previous algorithm's last completed run.

For a local experiment, run the base seed then `npm run db:seed:reco` in `backend/` against a dedicated database.

Run the Python tests in the image with the repository's `recommender/` directory mounted as the working directory and `/venv/bin/python -m unittest discover -s tests`. Set `RECOMMENDER_TEST_DATABASE_URL` to a migrated test database to include the transaction test.

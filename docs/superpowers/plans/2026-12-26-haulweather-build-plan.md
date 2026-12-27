# haulweather Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task, with the changes in "How to run this plan" below. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a phone-first web app that compares up to 3 truck routes, scores the weather at each checkpoint on arrival, recommends the best one and shows it all on a map with a 0–48 hour heatmap.

**Architecture:** Django does every calculation and serves the built React page. It has no database: forecasts and visitor limits live in memory in one Gunicorn process. TomTom gives places and routes, Open-Meteo gives weather through a Cloudflare Worker, and MapLibre draws the map.

**Tech Stack:** Python 3.14.10, Django, Django REST Framework, tzfpy, React, TypeScript 6.0.3, Material UI, Redux Toolkit (RTK Query), MapLibre, Vite, Vitest, Playwright, Ruff, ESLint, Node 26.15.1.

---

## How to run this plan

Use superpowers:subagent-driven-development, one feature at a time. **Where this section and the skill disagree, this section wins.**

**Ready before the first run,** checked on 26 December 2026: uv is 0.14.0 (Task 0.1) and `gh` is logged in (Task 3.2).

**The runs and the stops**

| Order | What happens |
|---|---|
| Run 1 | Features 0, 1 and 2, then Tasks 3.1 and 3.2, without stopping |
| **Stop 1** | The owner tries a real trip and does Task 3.3. Then they say yes |
| Run 2 | Record Task 3.3, then Features 4 to 8, without stopping |
| Browser testing | A fresh session. The owner starts Django first |
| **Stop 2** | The owner reads the report and says yes |
| Feature 9 | Keeps its own stops |

**The owner's yes, given in advance on 26 December 2026.** It covers only these:

- One squashed commit on `main` for each of Features 0 to 8, plus the one in Task 3.1, and only when the full check passes.
- Creating the private repository, and pushing `main` to it once the search in Task 3.2 finds nothing private. **Never make it public.**

Anything else still needs a yes: the browser testing commit, any later push, and everything in Feature 9.

**Changed by the owner on 27 December 2026: fewer repeated checks.** Quality and the assignment's requirements stay the same.

- One review for each feature, not two for each task. Tests that have passed are not run again until the full check.
- Tasks 8.1 to 8.3 and B.3 are built together, while Task 8.4 reviews the whole app.
- In Browser testing, only what automated tests can't prove is done by hand: real trips, real weather and how it looks. A case that an automated test proves is recorded as "covered by" that test, not as passed by hand.
- Browser testing uses 4 real trips, not 6. The 20,000 lb trip and Dallas to Austin are dropped. Automated tests prove the load rules, and the recommendation is checked on the other trips.
- Browser testing doesn't wait for Feature 8. The main session tests real trips by hand in Chrome while a helper builds Feature 8, in the same session. Feature 8's report is still given, but work carries on after it. Any case that a later Feature 8 change could affect is run again.
- No wide random sweeps, and no repeated speed runs unless a number is close to its limit.
- Target: browser testing finished in 2 to 3 hours. Launch then takes 30 to 60 minutes, plus the owner's own steps.
- Not cut: a real proof for every requirement, a failing test before every fix, the full check before every commit, the 10-second limit, and a separate yes for every push and for each commit after Feature 8.

**Between stops**

- Save anything marked "for the report" in section 6, with what was seen and the command that makes it again.
- "How to check it" is done at Stop 1, in Browser testing or at Stop 2. Each heading says which.
- Leave a requirement unticked until its whole proof has been run.
- Tick each step in this plan as it finishes, and commit the tick with the task. Tick the "Finish" step in the squashed commit itself. A new session looks at the current branch and `git log`, then carries on from the first unticked step inside a task. The checkboxes in section 1 are rules, not steps, so they stay unticked.
- If something is undecided, don't guess. Add it to "Open questions" in `docs/requirements.md` and carry on with tasks that don't depend on it.

**Stop early only if:**

- nothing else can be done without an answer;
- a check still fails after 3 real attempts to fix it; or
- it needs a new dependency, money, a secret, or a change to the assignment's rules.

**Branches and commits**

- Work in this folder, on a local branch made from `main` for each feature: `feature-0-setup`, `feature-1-trip-form`, `feature-2-routes`, `feature-3-render-check`, `feature-4-weather-risk`, `feature-5-recommendation`, `feature-6-heatmap`, `feature-7-additions`, `feature-8-final-checks`, `browser-testing`, `feature-9-launch`.
- No worktree, because `.env`, `.venv` and `node_modules` wouldn't be in it.
- Helpers may commit each task on that branch only. Never on `main`, never pushed, and with no AI attribution.
- At the end of a feature: run the full check, then squash the branch into one commit on `main` with `git switch main`, `git merge --squash <branch>` and `git commit`. Don't use the finishing-a-development-branch menu.
- Some features have a commit in the middle (Tasks 3.1, 9.2 and 9.4). Squash the same way, then start a new branch from `main` for the rest, such as `feature-3-render-check-2`. Tasks 9.2 and 9.4 each need their own yes.

**What each helper gets**

- The full text of its task, the rules and commands in section 1, the shapes it needs from section 3, the spec sections and Q decisions the task cites, and the naming rules in `CLAUDE.md`.
- Both reviewers get the same rules.
- One helper writes code at a time.

**What a helper never gets**

- An owner step: `brew`, `.env`, BE-RUN, Render or Cloudflare. A helper never opens `.env` or runs a command that loads it.
- Creating repositories, pushing or committing on `main`. The main session does those.

## 1. How to use this plan

- One feature at a time, in order. Each ends with the full check and one commit on `main`. The stops are in "How to run this plan".
- `Q` and `IDs` are in [requirements.md](../../requirements.md). "Spec" is the [design spec](../specs/2026-12-25-weather-aware-truck-routing-design.md). If they conflict with the assignment, the assignment wins.
- **This plan has no app code**, as asked. It gives file paths, function names, data shapes, test cases with their expected values, and commands. The code is written during the build, test first.
- If something doesn't work as written here, or isn't decided, follow "Between stops" above.

### Rules for every task

- [ ] Look up the library's current docs before writing code that uses it.
- [ ] Write the test, run it, see it fail for the right reason, write the least code that passes, run it again.
- [ ] Create a file only when its task needs it.
- [ ] Never open `.env`, and never run a command that loads it. The owner does that.
- [ ] Back end tests use `SimpleTestCase` or `APISimpleTestCase`, never `TestCase` or `APITestCase`, because there is no database.
- [ ] Clear every cache in `settings.CACHES` before each test. They stay in memory for the whole run, so one test can change the next.
- [ ] No test calls a real service. TomTom replies in tests are made up, never recorded. Open-Meteo replies may be recorded.
- [ ] Never save or log anything from TomTom, a trip, a place text or a web address that holds the key.
- [ ] No commit on `main` and no push beyond the advance yes in "How to run this plan". Helpers may commit on the feature's local branch. No AI attribution. Never skip hooks or amend a published commit.
- [ ] Tick a requirement only after running its whole proof. Put the result in section 6 for the report.

### Commands used throughout

Run from the main folder unless it says otherwise.

| Name | Command |
|---|---|
| **BE-TEST** | `uv run --no-project --python backend/.venv/bin/python --env-file .env.example python backend/manage.py test` then a label such as `trips.tests.test_risk` |
| **BE-RUN** (owner only) | `uv run --no-project --python backend/.venv/bin/python --env-file .env python backend/manage.py runserver` |
| **FE-TEST** | `cd frontend && npx vitest run` then a file such as `src/features/map/nearestCheckpoint.test.ts` |
| **FE-RUN** | `cd frontend && npm run dev`, then open `http://localhost:5173` |

`.env.example` has only placeholders, so tests can load it.

### The full check, run at the end of every feature

```bash
uv run --no-project --python backend/.venv/bin/python --env-file .env.example python backend/manage.py test trips
backend/.venv/bin/ruff check backend
backend/.venv/bin/ruff format --check backend
(cd frontend && npm run typecheck)
(cd frontend && npm run lint)
(cd frontend && npm test)
(cd frontend && npm run build)
(cd frontend && npm run e2e)
(cd worker && node --test)
```

Expected: every command exits 0, with no failed or skipped tests. The build is part of the check because a wrong MapLibre worker import passes the type check and only fails in the build.

**Before every commit on `main`:** the full check passes, `git config user.email` is the noreply address, and `git status` lists no `.env`, `docs/assignment.md` or `docs/assignment.pdf`. Tick the proven requirements in `docs/requirements.md` in the same commit.

**At Stops 1 and 2:** show the owner the real output, everything saved in section 6 and the open questions. Fix what they find, then wait for a yes. A fix at Stop 1 is its own commit, and needs a yes.

## 2. Approved by the owner on 26 December 2026

**Packages.** These come with packages already approved, but are installed by name:

| Package | Why |
|---|---|
| `@emotion/react`, `@emotion/styled` | Material UI doesn't run without them |
| `@vitejs/plugin-react` | Lets Vite build React |
| `@types/react`, `@types/react-dom` | TypeScript types for React |

**Files that `docs/architecture.md` doesn't list.** No new top-level folder.

| File | Why |
|---|---|
| `backend/requirements-dev.txt`, `backend/ruff.toml` | Ruff and its settings, kept off Render |
| `frontend/package-lock.json`, `frontend/eslint.config.js`, `frontend/playwright.config.ts`, `frontend/e2e/` | Locked versions, ESLint settings and the real-browser tests |
| `docs/browser-test-cases.md` | The browser test cases and their results |
| Small files beside the listed ones, such as `features/map/nearestCheckpoint.ts` | Keep `TripMap.tsx` readable and testable. All are named in the tasks below |

**My readings of things the documents leave open:**

| Topic | What this plan does |
|---|---|
| Checkpoint circles | Grey in Feature 2 and arrival risk in Feature 4. Once the heatmap loads in Feature 6 they are part of the heatmap and follow the slider (Q22). The route line, checkpoint card, lists and recommendation always use arrival risk. |
| "Not the same place" | Origin and destination less than 0.1 mile apart are rejected. |
| Hours | One decimal, with ".0" dropped: "41.4 h", "8 h". |
| No country in TomTom's reply | The route is dropped, because we can't show that it stays in the US. |
| Forecasts saved for | 3 hours. Q26 asks for at least 2. |

## 3. Shared shapes

All JSON is `snake_case`. Times are UTC text such as `2026-12-28T20:20:00Z`. Lines are `[longitude, latitude]` pairs. Everything else names its latitude and longitude.

### Python types

| Type | File | Fields |
|---|---|---|
| `Place` | `clients/tomtom.py` | `label, latitude, longitude, state_code` |
| `TruckRoute` | `services/routes.py` | `points` (list of `(latitude, longitude)`), `progress` (list of `(point_index, seconds)`), `distance_miles`, `driving_seconds`, `country_codes` (set) |
| `Checkpoint` | `services/checkpoints.py` | `mile, latitude, longitude, driving_seconds, arrive_at` |
| `Rest` | `services/checkpoints.py` | `mile, latitude, longitude, start_at` |
| `Forecast` | `services/risk.py` | `start_at`, then arrays `gust_mph, wind_mph, rain_in, showers_in, snow_in` |
| `Readings` | `services/risk.py` | `gust_mph, wind_mph, rain_in, snow_in`, each a number or `None` |
| `Level` | `services/risk.py` | `IntEnum`: `UNKNOWN 0, LOW 1, MODERATE 2, HIGH 3, SEVERE 4, NO_TRAVEL 5`. The page gets the lowercase name, and heatmap digits use the number |
| `RouteScore` | `services/recommendation.py` | `route_id, name, distance_miles, total_seconds, miles_by_level, average, unknown_share` |

### `GET /api/places?text=dallas`

Reply: `{places: [{label, latitude, longitude, state_code}]}`, at most 5.

### `POST /api/routes`

Send: `{origin, destination, departure_local: "2026-12-28T14:20", load_lb, interval_miles}`. `origin` and `destination` are places as above.

Reply:

```
{ depart_at, search_hour, origin_time_zone, needs_backups, route_count_note, credit,
  slider_steps: [{day_time_text, time_text}],            49 of them
  routes: [ROUTE],
  extra_time_texts: {"route-1": "Fastest route", "route-2": "1.5 hours longer than the fastest"},
  heatmap_grid: {spacing_degrees, is_approximate, points: [[longitude, latitude]]} }

ROUTE = { id, name, distance_miles, driving_seconds, rest_seconds, distance_text, time_text, total_text,
  checkpoints: [{mile, latitude, longitude, arrive_at, mile_text, arrival_text, line}],
  rests: [{mile, latitude, longitude, start_at}],
  truck_positions, arrives_after_slider }                the last two are added in Feature 7
```

`line` is the simplified piece of route that the checkpoint covers. `search_hour` is the UTC hour the search started.

### `POST /api/routes/backups`

Send: `{origin, destination, depart_at, interval_miles, kept_routes: [{id, driving_seconds, line}]}`.
Reply: `{routes: [ROUTE], extra_time_texts, route_count_note, heatmap_grid}`. `routes` has only new ones. The other three replace the earlier values.

### `POST /api/weather`

Send: `{search_hour, load_lb, routes: [{id, name, distance_miles, driving_seconds, rest_seconds, checkpoints: [{mile, latitude, longitude, arrive_at}]}]}`.

Reply, one of:

```
{status: "waiting", wait_seconds, was_refused}
{status: "busy", message, retry_text}                    retry_text can be null
{status: "done", route_order: [id], runs_past_forecast_note,
  recommendation: {route_id, headline, reasons: [text], tag_checkpoint_index},
  routes: [{id, average_text, short_average_text, miles_by_level: [{level, miles_text}],
            missing_text, ruled_out_text,
            checkpoints: [{level, cause_text, gust_text, wind_text, rain_text, snow_text}]}]}
```

`route_id` and `tag_checkpoint_index` are null when nothing is recommended.

### `POST /api/heatmap`

Send: `{search_hour, load_lb, depart_at, grid_points: [[longitude, latitude]], checkpoints: [[longitude, latitude]]}`.
Reply: `waiting` or `busy` as above, or `{status: "done", grid: {overall: [text]}, checkpoints: {overall: [text]}}`. Each text is 49 digits, one level per hour. Feature 7 adds `wind`, `rain` and `snow`.

### Errors

`{code, message, field}`. `field` is only there for form errors.

| Code | Status | Message |
|---|---|---|
| `invalid` | 400 | How to fix that field |
| `limit_reached` | 429 | "You've reached today's limit. Try again in about 3 hours." |
| `no_route` | 422 | "No truck route between these places" |
| `leaves_us` | 422 | "No truck route that stays in the US" |
| `places_failed` | 502 | "Can't search places right now" |
| `routes_failed` | 502 | "Couldn't get routes" |
| `server_error` | 500 | "Something went wrong on our side" |

---

## Feature 0: Setup

**Requirements:** the base for EVAL-2, PROJ-2 and PROJ-3. None can be ticked yet.

### Task 0.1: Python and Node

**Files:** Create `.python-version`, `.nvmrc`, `backend/requirements.txt`, `backend/requirements-dev.txt`. Modify `docs/requirements.md`, `docs/architecture.md`.

The Mac has uv 0.14.0, which knows Python 3.14.10. The Mac's Node is 22.22.0, and nvm is installed.

- [x] Add the packages from section 2 to Q34 in `docs/requirements.md`, and its extra files to section 2 of `docs/architecture.md`.
- [x] `uv --version` is 0.14.0 or later.
- [x] Write `.python-version` with `3.14.10` and `.nvmrc` with `26.15.1`.
- [x] Run `uv python install 3.14.10`, then `source ~/.nvm/nvm.sh && nvm install`. `node --version` should print `v26.15.1`. In a new terminal, run `nvm use` in the main folder first.
- [x] Write `requirements.txt`: `django==6.1.4`, `djangorestframework==3.18.3`, `gunicorn==27.0.1`, `whitenoise==6.12.0`, `tzfpy==2.2.0`. Write `requirements-dev.txt`: `-r requirements.txt` and `ruff==0.17.8`.
- [x] Run `uv venv --python 3.14.10 backend/.venv`, then `uv pip install --python backend/.venv -r backend/requirements-dev.txt`. `backend/.venv/bin/python --version` should print `Python 3.14.10`.

These five packages installed and ran together on Python 3.14.4 in a throwaway folder, including WhiteNoise serving files under Django 6.1.4.

### Task 0.2: Django with a health address

**Files:** Create `backend/manage.py`, `backend/ruff.toml`, `backend/config/__init__.py`, `backend/config/settings.py`, `backend/config/urls.py`, `backend/config/wsgi.py`, `backend/trips/__init__.py`, `backend/trips/apps.py`, `backend/trips/urls.py`, `backend/trips/views.py`, `backend/trips/tests/__init__.py`. Test: `backend/trips/tests/test_health.py`, `backend/trips/tests/test_settings.py`.

**Settings:**

- Read the seven variables in `.env.example`. With `DJANGO_DEBUG` off and no `DJANGO_SECRET_KEY`, stop with a clear error.
- `DATABASES = {}`. Apps: `rest_framework` and `trips`. No sessions, users or admin.
- Middleware in this order: `SecurityMiddleware`, `GZipMiddleware`, `WhiteNoiseMiddleware`.
- `REST_FRAMEWORK`: no authentication, `UNAUTHENTICATED_USER` `None`, no permissions, JSON in and out only, `NUM_PROXIES` from the environment.
- `WHITENOISE_ROOT` is `frontend/dist` when it exists, `WHITENOISE_INDEX_FILE = True`, `WHITENOISE_IMMUTABLE_FILE_TEST = r"^/assets/.+-[\w-]{8}\.\w+$"`.
- Logging: the `trips` logger writes to the console at `INFO`.

**Ruff:** `line-length = 100`, `target-version = "py314"`, rules `E, F, I, N, B, UP`.

- [x] Tests first: `GET /api/health` gives 200 and `{"status": "ok"}`. With debug off and no secret key, loading the settings raises an error that names `DJANGO_SECRET_KEY`.
- [x] Run BE-TEST `trips`. Expected: fail, because the address doesn't exist.
- [x] Write the files. Run BE-TEST `trips`. Expected: all pass, and the number of tests found is not 0.
- [x] Run both Ruff commands. Expected: "All checks passed!" and nothing to reformat.

### Task 0.3: React page

**Files:** Create `frontend/package.json`, `frontend/package-lock.json`, `frontend/index.html`, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/eslint.config.js`, `frontend/playwright.config.ts`, `frontend/src/main.tsx`, `frontend/src/app/App.tsx`, `frontend/src/app/theme.ts`. Test: `frontend/src/app/App.test.tsx`, `frontend/e2e/app.spec.ts`.

**Exact versions**, installed together without conflicts on Node 26.15.1:

- App: `react` and `react-dom` 19.3.1, `@mui/material` 9.6.0, `@emotion/react` 11.14.0, `@emotion/styled` 11.14.1, `@reduxjs/toolkit` 2.17.0, `react-redux` 9.3.3. `maplibre-gl` 6.23.1 is added in Feature 2.
- Development: `vite` 8.4.6, `@vitejs/plugin-react` 6.4.0, `vitest` 5.1.2, `@testing-library/react` 16.3.3, `jsdom` 31.3.0, `@playwright/test` 1.66.1, `eslint` 10.17.0, `typescript-eslint` 8.77.0, `typescript` 6.0.3, `@types/react` 19.3.4, `@types/react-dom` 19.3.0.

**Scripts:** `dev` `vite`, `build` `vite build`, `typecheck` `tsc --noEmit`, `lint` `eslint .`, `test` `vitest run`, `e2e` `playwright test`.

**Settings that worked in a throwaway page:**

- Vite: the React plugin, `/api` passed to `http://127.0.0.1:8000`, Vitest with `jsdom`, globals on, and only `src/**/*.test.{ts,tsx}`, so it doesn't pick up Playwright's files.
- TypeScript: strict, ES2023, `moduleResolution` `bundler`, `jsx` `react-jsx`, types `vite/client` and `vitest/globals`.
- ESLint: `typescript-eslint`'s recommended rules, ignoring `dist`.
- Playwright: tests in `e2e/`, the installed Chrome (`channel: 'chrome'`), 375 × 812, and a web server that builds the page and serves it on port 4173.

- [x] Tests first: `App` shows the heading "haulweather". The browser test opens the page at 375 px and finds the heading, with no sideways scrolling.
- [x] Run `npm install`, then FE-TEST. Expected: fail, because `App` doesn't exist.
- [x] Write the files. Run the full check from section 1. Expected: all pass.
- [x] In `README.md`, replace the status line that says there is no app to run, and add the setup commands from Task 0.1.

### How to check it (at Stop 1)

1. `cp .env.example .env`, then open `.env` yourself. Put in your TomTom key, and set `WEATHER_URL` to `https://api.open-meteo.com/v1/forecast`.
2. Run BE-RUN in one terminal and FE-RUN in another.
3. Open `http://localhost:5173`. You should see the haulweather heading.
4. Open `http://localhost:5173/api/health`. You should see `{"status":"ok"}`, which shows the page reaches Django.

- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Set up Django, React and the code checks`.

---

## Feature 1: Enter a trip

**Requirements:** IN-1, IN-2, IN-3. Also part of PROJ-1, PROJ-4 and DEL-2 (visitor limits). The API parts of IN-2 and IN-3 finish in Features 2 and 4.

### Task 1.1: Time zones and typed times

**Files:** Create `backend/trips/services/__init__.py`, `backend/trips/services/time_zones.py`. Test: `backend/trips/tests/test_time_zones.py`.

- `time_zone_at(latitude, longitude) -> ZoneInfo`. The only place that calls `tzfpy`, which takes longitude first. Any answer not starting with `America/` raises `ValueError`.
- `to_utc(typed, zone) -> datetime`. Raises `SkippedTimeError` if the time doesn't exist. Uses the first one if it happens twice.
- `choose_departure(typed_utc, now) -> datetime`. Returns the later of the two. Raises `DepartureError` if the typed time is more than 1 hour ago or more than 10 days ahead.
- `clock_text(moment, zone) -> str`, like "5:10 PM CST". `day_clock_text`, like "Mon, Dec 28, 2:20 PM CST".

- [x] Tests first:

| Test | Input | Expected |
|---|---|---|
| Zones | New York, Chicago, Denver, Phoenix, Los Angeles, Detroit, Boise | `America/` + `New_York, Chicago, Denver, Phoenix, Los_Angeles, Detroit, Boise` |
| Swapped coordinates | Denver (empty answer), Miami (Antarctica) | `ValueError` for both |
| Normal time | 2:20 PM on 28 December 2026, Dallas | 20:20 UTC |
| Skipped time | 2:30 AM on 14 March 2027 | Error in Dallas, 09:30 UTC in Phoenix |
| Repeated time | 1:30 AM on 7 November 2027, Dallas | 06:30 UTC, the first one |
| Rest over a clock change | 8 PM on 13 March 2027 in Dallas, plus 10 hours | "7:00 AM CDT" |
| Past limit | 59 minutes ago, 61 minutes ago | Now, then an error |
| Future limit | 10 days ahead, 10 days and 1 minute ahead | Kept, then an error |

- [x] Run BE-TEST `trips.tests.test_time_zones`, see it fail, write the code, see it pass.

### Task 1.2: Place search from TomTom

**Files:** Create `backend/trips/clients/__init__.py`, `backend/trips/clients/tomtom.py`, `backend/trips/services/routes.py` (only `distance_miles(a, b)` for now), `backend/trips/tests/made_up_tomtom.py`. Test: `backend/trips/tests/test_places.py`.

- `search_places(text) -> list[Place]`, and `pick_places(results) -> list[Place]` for the choosing. `TomTomError` for any failure.
- Request: `/search/2/search/{quoted text}.json` with `countrySet=US`, `limit=20`, `typeahead=true`, `idxSet=Geo,PAD,Addr,Str,XStr`. No POI in that list means no business names. Ask for gzip. Time limit 10 seconds.
- Leave out results whose `entityType` is `Country`, `CountrySubdivision`, `CountrySecondarySubdivision` or `CountryTertiarySubdivision`.
- State: `address.countrySubdivisionCode`, or `address.countrySubdivision` if that is missing. Allow the lower 48 and DC.
- Same text within 5 miles: keep the first. Further apart: add the county to both, from `address.countrySecondarySubdivision`, with "Parish" in Louisiana.
- Raise errors with `from None` and log only the kind of error, because the address holds the key.

- [x] Tests first, with a fake `urlopen`:
  - States, counties and countries are left out. All 48 codes and DC pass. AK, HI, PR and a missing code don't.
  - 20 results where the first 8 are not allowed or repeated still give 5.
  - "Dallas, TX" twice 1 mile apart shows once. Twice 200 miles apart shows "Dallas, TX (Dallas County)" and the other county.
  - The request has the five settings above.
  - A time-out, a 403 and a reply that isn't JSON each raise `TomTomError`, after exactly 1 request. The key is not in the log or the error text.
- [x] Run BE-TEST `trips.tests.test_places`, see it fail, write the code, see it pass.

### Task 1.3: Places address, visitor limits and error replies

**Files:** Create `backend/trips/serializers.py`, `backend/trips/throttles.py`. Modify `backend/trips/views.py`, `backend/trips/urls.py`, `backend/config/settings.py`. Test: `backend/trips/tests/test_places_api.py`, `backend/trips/tests/test_throttles.py`.

- `VisitorLimit(ScopedRateThrottle)` uses its own cache, `caches["visitor_limits"]`: `LocMemCache`, room for 10,000 visitors, because the default of 300 would drop counts. Rates: `places` 100 a day, `routes` 40, `weather` 200. Views that share a scope share its limit.
- `PlacesView` checks that the text is 3 to 200 letters.
- `handle_error(error, context)` is the only place that builds the error replies in section 3. Unexpected errors are logged by type and give `server_error`.

- [x] Tests first:
  - A good search gives the reply in section 3. A failed one gives 502, `places_failed` and its message.
  - 100 searches are allowed and number 101 gives 429 with when to try again. A search with blank text counts too.
  - With `NUM_PROXIES` 3: two visitors get separate limits, and a different faked `X-Forwarded-For` value on every request is still blocked.
  - An unexpected error gives 500, the `server_error` message and no details.
- [x] Run BE-TEST `trips`, see the new tests fail, write the code, see them pass.

### Task 1.4: Store and place box

**Files:** Create `frontend/src/api/tripApi.ts`, `frontend/src/app/store.ts`, `frontend/src/app/hooks.ts`, `frontend/src/common/errorMessage.ts`, `frontend/src/common/MessageWithRetry.tsx`, `frontend/src/features/tripForm/PlaceField.tsx`. Modify `frontend/src/main.tsx`. Test: `frontend/src/common/errorMessage.test.ts`, `frontend/src/features/tripForm/PlaceField.test.tsx`.

- `tripApi` uses `fetchBaseQuery` with a 150-second limit, longer than the back end's 60 because a sleeping server takes about a minute to wake. The base address is `${window.location.origin}/api`: a relative one fails in jsdom. No `retry`, `refetchOnFocus` or `refetchOnReconnect`.
- `errorMessage(error, fallback)`: "You're offline" when there is no internet, the server's message if it sent one, otherwise the fallback.
- `PlaceField({label, value, onChange, error})`: Material UI `Autocomplete`, filtering off, hint "Address, city or ZIP". It searches after 3 letters and 300 ms without typing.
- **Loading:** "Searching…" in the list. **Empty:** "No match for 'qzxvkj wqpz'". **Error:** "Can't search places right now" with Retry, or the limit message. Messages use `role="alert"`.

- [x] Tests first: 2 letters send nothing. "dall" typed quickly sends 1 request. Picking a match calls `onChange` with the place, and editing the text clears it. Each message above shows. After a failure, 5 seconds, a focus event and an online event send nothing. Retry sends 1 more. No internet shows "You're offline".
- [x] Run FE-TEST on both files, see them fail, write the code, see them pass.

### Task 1.5: The form

**Files:** Create `frontend/src/features/trip/tripSlice.ts`, `frontend/src/features/tripForm/TripForm.tsx`. Modify `frontend/src/app/App.tsx`, `frontend/src/app/store.ts`. Test: `frontend/src/features/tripForm/TripForm.test.tsx`, `frontend/e2e/form.spec.ts`.

- `tripSlice` holds `searchNumber` and `trip` for now. `startSearch(trip)` adds 1 to the number.
- Boxes: From, To, Departure (`datetime-local`, "Local time at the starting place"), Load ("Cargo only, in lb"), Checkpoints every 10, 25 or 50 miles, starting on 25. The button says "Plan".
- Page checks: every box filled, both places picked from the list, load a whole number from 0 to 50,000, with or without a comma. The back end checks everything again.
- An error with a `field` shows next to that box. The map area says "Enter a trip to see its routes here."

- [x] Tests first: empty boxes each show how to fix them and nothing is sent. Load −1, 50,001 and 12.5 are refused; 0 and 50,000 are fine. The interval starts on 25. A correct form calls `startSearch` with the exact shape in section 3. A server error for `departure_local` shows by that box, and the other boxes keep their text.
- [x] Browser test at 375 and 1280 px: every box is visible with no sideways scrolling.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### How to check it (at Stop 1)

1. Start both servers. In From, type `dal`. You should see up to 5 places including Dallas, TX, and no business names or whole states.
2. Type `qzxvkj wqpz`. You should see "No match for 'qzxvkj wqpz'".
3. Press Plan with the form empty. Each box should say what it needs.
4. Enter a load of 60000. You should see a message about 0 to 50,000 lb.
5. Turn Wi-Fi off and type a new place. You should see "You're offline". Turn it on and press Retry.
6. Narrow the window to phone size. Nothing should be cut off. Plan doesn't show routes yet.

- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Add the trip form, place search and visitor limits`.

---

## Feature 2: See routes

**Requirements:** RT-1, WX-1, WX-2, and the API part of IN-2. Also part of MAP-1, MAP-2, MAP-3, HEAT-1, PROJ-1 and PROJ-4.

### Task 2.1: Route geometry

**Files:** Modify `backend/trips/services/routes.py`. Test: `backend/trips/tests/test_routes.py`.

- `cumulative_miles(route) -> list[float]`: distance along the points, scaled so the last equals TomTom's length.
- `simplify(points) -> list`: Douglas–Peucker with a loop, not recursion, within 100 m. The first and last points always stay. Each checkpoint's piece is simplified by itself, so the pieces still join exactly (Q25).
- `different_share(candidate_line, other_line) -> float`: check the candidate about every 0.25 miles, and count the share more than 0.5 miles from the other line. Put the other line's pieces into map cells first, so each point checks only nearby pieces.
- `backup_circles(origin, destination) -> list[(latitude, longitude, radius_m)]`: one each side. Centre 12% of the straight-line length from the midpoint at a right angle. Radius 4%, between 2,000 and 135,000 m.
- `choose_backups(candidates, kept) -> list[TruckRoute]`: the rules in spec section 3, step 5, faster one first, stopping at 3 routes in all.
- `stays_in_us(route) -> bool`: true only if the countries are exactly `{"USA"}`.

- [x] Tests first:
  - A simplified line stays within 100 m of every original point and keeps every cut point, including one on a straight road.
  - The same line is 0% different. A line 0.4 miles away is 0%, and one 0.6 miles away is 100%.
  - 19.9% different is dropped and 20% kept. 50% longer is kept and 50.1% dropped. On a 20-hour trip, 6 hours longer is kept and 6.1 dropped.
  - The third route must differ from the second backup as well as the first routes.
  - A 1,000 km trip gives centres 120 km out and radii of 40 km. 30 km gives 2 km, and 4,000 km gives 135 km.
  - A route or backup with CAN or MEX, or with no country, is dropped.
- [x] Run BE-TEST `trips.tests.test_routes`, see it fail, write the code, see it pass.

### Task 2.2: Checkpoints, arrival times and rests

**Files:** Create `backend/trips/services/checkpoints.py`. Test: `backend/trips/tests/test_checkpoints.py`.

- `checkpoint_miles(distance_miles, interval_miles) -> list[float]`
- `cover_edges(miles) -> list[float]`: the start, the halfway points and the end.
- `rest_seconds(driving_seconds) -> int`: 10 hours for each full 11 hours already passed. Exactly 11 hours gives 0.
- `build_checkpoints(route, interval_miles, depart_at) -> list[Checkpoint]` and `find_rests(route, depart_at) -> list[Rest]`.
- `hours_text(seconds)` gives "8 h". `arrival_text(checkpoint, depart_at)` gives "Mon 5:10 PM CST, 8 h after departure".
- Between two TomTom times, fill in by distance along the points. Round coordinates to 4 decimals, so the page sends back the same place it was given. All sums are in UTC.

- [x] Tests first:

| Test | Expected |
|---|---|
| 90 miles at 10, 25 and 50 | 0, 10 … 90 (10 of them); 0, 25, 50, 75, 90; 0, 50, 90 |
| Exactly 100 miles at 25 | 5 checkpoints, 100 only once |
| Edges for 0, 25, 50, 75, 90 | 0, 12.5, 37.5, 62.5, 82.5, 90 |
| 50 miles in 2 h, then 50 miles in 1 h | Mile 25 at 1 h, 50 at 2 h, 75 at 2.5 h |
| A 69.5-mile gap between two times | A checkpoint halfway gets the halfway time |
| 10.9, 11, 11.1 and 41.4 h of driving | 0, 0, 10 and 30 h of rest |
| 25 h of driving at a steady speed | Rests where driving reaches 11 h and 22 h, starting 11 h and 32 h after departure |
| Dallas to El Paso | Arrival in El Paso shows MST |

- [x] Run BE-TEST `trips.tests.test_checkpoints`, see it fail, write the code, see it pass.

### Task 2.3: Heatmap grid points

**Files:** Create `backend/trips/services/heatmap.py`. Test: `backend/trips/tests/test_heatmap.py`.

The grid is built now because the backups reply must include it, and because it is part of the time measured on Render.

- `grid_points(lines) -> (spacing_degrees, list[(latitude, longitude)])`: every point on the fixed 0.2 degree grid within 25 miles of any line. If that gives more than 450, use 0.4. Points are exact multiples of the spacing, so trips share them.

- [x] Tests first: points 24 miles away are in and 26 miles out. A 300-mile trip uses 0.2 and a 2,500-mile one 0.4. Two overlapping trips share the same points. Adding a third route to a trip just under 450 changes 0.2 to 0.4 and returns the whole new list.
- [x] Run BE-TEST `trips.tests.test_heatmap`, see it fail, write the code, see it pass.

### Task 2.4: Routes from TomTom

**Files:** Create `backend/trips/clients/time_limit.py`. Modify `backend/trips/clients/tomtom.py`, `backend/trips/tests/made_up_tomtom.py`. Test: `backend/trips/tests/test_time_limit.py`, `backend/trips/tests/test_tomtom_routes.py`.

- `fetch_routes(origin, destination, depart_at) -> list[TruckRoute]`
- `fetch_backup_routes(origin, destination, circles, depart_at) -> tuple[list[TruckRoute], bool]`: both requests go together. The second value says whether one of them failed.
- `fetch_credit() -> str`: `/map/2/copyrights/caption.json`, 5-second limit, "©TomTom" if it fails.
- `NoRouteError` for `NO_ROUTE_FOUND` and `MAP_MATCHING_FAILURE`. `TomTomError` for the rest. Some errors come back as XML, so don't assume JSON.

**Address:** `/routing/1/calculateRoute/{lat},{lon}:{lat},{lon}/json`. A backup puts `circle({lat},{lon},{radius})` between the two places, and may come back as more than one leg, so join the legs' points.

**Settings:** `travelMode=truck`, `vehicleCommercial=true`, `vehicleWeight=36287`, `vehicleHeight=4.11`, `vehicleWidth=2.59`, `vehicleLength=21.34`, `routeType=fastest`, `traffic=true`, `departAt`, `avoid=borderCrossings`, `sectionType=country`, `extendedRouteRepresentation=distance` and `=travelTime`, and `maxAlternatives=2` on the first request only. Check each name in TomTom's docs before writing it.

**60 seconds in all:** `urlopen`'s own limit restarts with every piece of data, so use `run_within(seconds, work)` from `time_limit.py`. It runs the request in a daemon thread, waits at most that long for the answer, and doesn't wait for the thread to end. A late answer is thrown away. Task 4.2a uses it too. A thread pool doesn't work here: in a test, Python couldn't exit until the stuck request ended.

The made-up replies copy the awkward parts: long gaps between times, a route through Canada, 1, 2 and 3 routes, and a backup with 2 legs.

- [x] `run_within` tests first: it returns the work's answer, passes on its error, and raises `TimeoutError` at the limit while the work is still running.
- [x] TomTom tests first: every request has the truck, border, country and departure settings. The first asks for 2 alternatives. Both backups send the same departure time. Two backups that each take 0.3 s finish in under 0.5 s together. A server that sends a byte now and then is still stopped at the limit (set to 0.5 s in the test). One failed backup raises an error only if both fail. A no-route code gives `NoRouteError`. A failure is sent once. No log line or error has the key, the address or a coordinate. A failed credit gives "©TomTom".
- [x] Run BE-TEST `trips.tests.test_time_limit trips.tests.test_tomtom_routes`, see it fail, write the code, see it pass.

### Task 2.5: Routes and backups addresses

**Files:** Modify `backend/trips/views.py`, `backend/trips/serializers.py`, `backend/trips/urls.py`. Test: `backend/trips/tests/test_routes_api.py`.

- `TripSerializer` checks the inputs in spec section 2. `BackupsSerializer` checks what the page sends back: 1 or 2 kept routes, at most 20,000 points each, coordinates in range, and a departure from 2 hours ago to 10 days ahead. Django already refuses requests over 2.5 MB, but with an HTML page, so `handle_error` turns that into a 400 `invalid` reply.
- Messages: "Pick a starting place from the list", "The two places must be different", "That time has passed. Pick a time from now on", "Pick a time in the next 10 days", "2:30 AM doesn't exist on March 14, because the clocks go forward", "Enter a whole number from 0 to 50,000 lb".
- `RoutesView`: choose the departure once, get the routes and the credit together, drop routes that leave the US, build the reply. No routes left gives `leaves_us`. 1 or 2 gives `needs_backups`.
- Names are "Route 1", "Route 2" and "Route 3", and don't change later.
- `route_count_note` with fewer than 3 after the backups: "Only 2 distinct routes found. Other truck routes were too similar, much longer or left the US." If one of the two backup requests failed, say so instead: "Couldn't look for another route. Showing the 2 we found."
- Log one line: seconds waiting for TomTom and seconds of our own calculations. Nothing about the trip.

- [x] Tests first:
  - The reply matches section 3. The first ETA is the typed departure. Limits just inside and outside 1 hour ago and 10 days ahead. A time 30 minutes ago becomes now.
  - Each input error names its field. 2:30 AM on 14 March 2027 is refused from Dallas and fine from Phoenix, with "now" set to 10 March 2027.
  - 3 routes: no backups needed. 2: needed. 3 with one through Canada: 2 and needed. All through Canada: `leaves_us`. None: `no_route`.
  - The backups request sends TomTom the same departure even if it passed 5 minutes ago. Its reply has the full grid, including a change from 0.2 to 0.4, and new extra-time text for every route when the backup is the fastest.
  - Lines join up: each piece ends where the next starts, at the halfway point.
  - A backups request over 2.5 MB gives 400 and our JSON message, not HTML.
  - Routes and backups share 40 a day. The log line has two times and no place.
- [x] Run BE-TEST `trips`, see the new tests fail, write the code, see them pass.

### Task 2.6: Running a search on the page

**Files:** Create `frontend/src/features/trip/useTripSearch.ts`, `frontend/src/features/trip/SearchProgress.tsx`, `frontend/src/api/madeUpReplies.ts`. Modify `frontend/src/api/tripApi.ts`, `frontend/src/features/trip/tripSlice.ts`, `frontend/src/features/tripForm/TripForm.tsx`. Test: `frontend/src/features/trip/useTripSearch.test.tsx`, `frontend/src/features/trip/SearchProgress.test.tsx`.

- `tripApi` gets `getRoutes` and `getBackups` as queries, each saved under the search number only (`serializeQueryArgs`).
- `useTripSearch()` returns `{step, routes, heatmapGrid, extraTimeTexts, routeCountNote, credit, error, retry, cancel}`. `step` is `idle`, `routes`, `backups` or `ready`. It joins the backups to the first routes.
- Cancel aborts the running request and removes its reply with `tripApi.util.removeQueryData`, then clears the trip. An abort alone leaves an error in memory. The form keeps its text.
- **Loading:** the button says "Planning…" and is off. Steps: "Finding truck routes", "Looking for another route". After 10 seconds: "Long trips can take 30 seconds or more". Cancel shows.
- **Errors:** "Couldn't get routes" with Retry. "No truck route…" messages without Retry, since the driver must change a place. If backups fail: "Couldn't look for another route. Showing the 2 we found."

- [x] Tests first: backups are asked for only when needed. A failed request is sent once, and Retry repeats only that one. Failed backups keep the first routes, the first grid and show the message. Cancel aborts the request and a late reply changes nothing. A new search clears the old results. Pressing Plan twice sends one request. The 10-second message appears at 10 seconds, not 9.
- [x] Run FE-TEST on both files, see them fail, write the code, see them pass.

### Task 2.7a: Levels, map layers and background

**Files:** Create `frontend/src/common/levels.ts`, `frontend/src/features/map/mapLayers.ts`, `frontend/src/features/map/mapBackground.ts`. Modify `frontend/package.json`, `frontend/package-lock.json` (add `maplibre-gl` 6.23.1). Test: `frontend/src/features/map/mapLayers.test.ts`, `frontend/src/features/map/mapBackground.test.ts`.

- `levels.ts`: the word and colour for each level (Q30). Until the weather is ready, everything uses the Unknown grey.
- `mapLayers.ts` builds plain data and never touches the map: one line piece per checkpoint, circle radii, layer list and line widths.
- Order: background, circles, roads, routes, place names. Find the background's first road and first name layer. If there is none, put ours on top.
- Lines and dark outline as in Q30. The selected route is drawn last at full width, and the others are thinner.
- Circles are drawn as shapes, with a width of the interval or one grid square at that latitude, whichever is smaller.
- `mapBackground.ts`: gets OpenFreeMap's Positron style with a 10-second limit, otherwise gives a plain background and says that it failed.

- [x] Unit tests first: one piece per checkpoint, joined at the ends. Layer order with a normal style and with no layers. The selected route is last and wider. No circle is wider than a square, at 10, 25 and 50 miles on both grids. A style that fails gives the plain background, and so does one that never answers, at 10 seconds.
- [x] Run FE-TEST on both files, see them fail, write the code, see them pass.

### Task 2.7b: The map on the page

**Files:** Create `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/MapArea.tsx`. Modify `frontend/src/app/App.tsx`, `frontend/src/features/trip/tripSlice.ts` (add `selectedRouteId`). Test: `frontend/e2e/map.spec.ts`.

- `MapArea` loads `TripMap` with `lazy`, and shows the "Enter a trip" text, "Loading the map…", the messages and the credit line.
- `TripMap` talks to MapLibre directly and draws what Task 2.7a builds. MapLibre 6 needs `setWorkerUrl` with `import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'`.
- Tapping a line selects that route. The first route is selected to start with.
- **Errors:** "Map background failed" with Retry, for a failed style or failed tiles. "Your browser can't draw the map. The routes are still listed on this page." when MapLibre reports no WebGL2.

- [x] Browser tests first, with made-up `/api` and OpenFreeMap replies: routes are drawn and in view. With the style blocked, and again with only the tiles blocked, the routes are still drawn, the message shows and Retry brings the background back. Both credits show on both backgrounds. With WebGL2 turned off, the message shows and the rest of the page still works. The form appears before the map code arrives.
- [x] Run `npm run e2e`, see the new tests fail, write the code, see them pass. Then run `npm run build`.

### Task 2.8: Route and checkpoint lists

**Files:** Create `frontend/src/features/results/RouteSummary.tsx`, `frontend/src/features/results/CheckpointList.tsx`. Modify `frontend/src/app/App.tsx`. Test: `frontend/src/features/results/RouteSummary.test.tsx`, `frontend/src/features/results/CheckpointList.test.tsx`, `frontend/e2e/results.spec.ts`.

- `RouteSummary`: name, miles, "41.4 h driving + 30 h rest", total, extra time, and "Estimate. Leaves out shorter breaks." Tapping it selects the route.
- `CheckpointList`: the selected route's mile and arrival text.
- No weather wording yet. "Checking weather" comes with Feature 4, when it is true.
- Phone order: form, map, summaries, checkpoints. From 900 px, the map sits beside the rest.

- [x] Tests first: each text comes from the reply unchanged. Choosing Route 2 changes the list and the map. The route-count message shows. Screenshots at 375 and 1280 px have nothing cut off.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### How to check it (at Stop 1)

1. Plan Dallas to Austin for tomorrow at 2:20 PM, 45,000 lb, 25 miles. You should see "Finding truck routes", then grey routes on the map and a summary for each.
2. The first checkpoint should say 2:20 PM CST and 0 h. The last should match the route's total time.
3. Tap another route on the map. Its line should get thicker and the list should change.
4. Plan Denver to Salt Lake City. You should see 3 routes, or a message saying why not.
5. Plan Chicago to Milwaukee. You should see "Looking for another route", then "Only 2 distinct routes found" and why.
6. Plan Los Angeles to New York. After 10 seconds you should see the long-trip message. Check that rest is added every 11 hours of driving.
7. Start another search and press Cancel. The form should keep your text.
8. Look at the terminal running Django. It should show two times for each search. Local Django also prints the address of each request, which Render won't.

- [x] For the report: screenshots at 375 and 1280 px with made-up replies. The real trip is at Stop 1.
- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Show truck routes, checkpoints and arrival times on the map`.

---

## Feature 3: Early Render check

**Requirements:** part of DEL-2 (visitor limits on the live link) and PROJ-3. Nothing about the weather yet.

### Task 3.1: Build script

**Files:** Create `build.sh`. Modify `docs/architecture.md` (the start command).

- `build.sh` stops on any error. It compares `node --version` with `.nvmrc` and stops with a clear message if they differ. Then it runs `npm ci --include=dev` and `npm run build` in `frontend`, and `pip install -r requirements.txt` in `backend`. It prints the Python and Node versions.
- Start command on Render: `cd backend && GUNICORN_CMD_ARGS= gunicorn config.wsgi --workers 1 --threads 8 --bind 0.0.0.0:$PORT`. Render turns the access log on through `GUNICORN_CMD_ARGS`, so the empty value turns it off again. Keep it off, because it would record place texts.

- [x] Check the version test with a wrong `.nvmrc` in a scratch copy. Expected: it stops before installing anything.
- [x] In the scratch copy, with a new Python environment, run `build.sh` and the start command with made-up settings. Expected: `/` gives the page with a 1-minute cache, `/assets/` files are cached for good, `/api/health` gives 200, and API replies are compressed.
- [x] Run the full check. When it passes, squash into one commit on `main`, because Render builds from the pushed code: `Add the Render build script`. The advance yes covers it. Then start `feature-3-render-check-2`.

### Task 3.2: Private repository

- [x] Search every commit for `.env`, `docs/assignment`, keys, `workers.dev` and `onrender.com` addresses, and the owner's own email. Save the result for the report. The `your-worker.your-name` placeholder is fine. **If it finds anything private, don't push.** Bring it to Stop 1.
- [x] If it finds nothing, create a **private** repository under the owner's GitHub account with `gh repo create` and push `main`. The advance yes covers both. Confirm that it says private.
- [x] **Stop 1.** Give the owner the report, then "How to check it" from Features 0, 1 and 2, then Task 3.3.

### Task 3.3: Deploy and check (the owner does this)

Follow steps 1 to 5 of [architecture.md](../../architecture.md) section 7. Never paste a secret or the live address in chat.

- [x] On Render: a Web Service with the language Python 3, build command `./build.sh`, the start command above, health check path `/api/health`, Free plan, automatic deploys off, spend limit still $0. Add the settings before you create it, because that starts the first deploy. Leave out `WEATHER_URL` and `WORKER_SECRET`. The app must start without them.
- [x] The build log shows Python 3.14.10 and Node 26.15.1. If the build stops with "Stopped: this is Node …", or Node says "(default)", add `NODE_VERSION`. If that is ignored too, stop.
- [x] **How to check it:** on the live link, search for one place, then plan Los Angeles to New York. You should see the same results as on your Mac. Then open Render's log. It must have no line for each request, such as `"GET /api/places?text=…" 200`. If you see such lines, stop and say so, but don't share the lines. A stray `Invalid request from` line is only a bot. Otherwise share only the two times. Also share the highest memory on Render's Metrics page, if the Free plan shows it.
- [x] Visitor limit, last because it blocks your laptop for the day. Blank searches never reach TomTom, so this costs nothing. Set `APP` to the live address yourself:

```bash
for i in $(seq 1 101); do curl -s -o /dev/null -w '%{http_code}\n' "$APP/api/places?text="; done | sort | uniq -c
curl -s -o /dev/null -w '%{http_code}\n' -H 'X-Forwarded-For: 9.9.9.9' "$APP/api/places?text="
```

Expected on a day with no earlier searches: 100 × `400` and 1 × `429`, then `429` for the faked header. Earlier searches mean fewer `400`s. On a phone with Wi-Fi off, place search should still work. Restart the service on Render to clear the counts.

- [x] **Stop and ask if** either TomTom request fails, or our own calculations take over 10 seconds.
- [x] **Result, 26 December 2026: passed.** The numbers are in Q31 and Q34. The Free plan doesn't show memory.
- [x] Record the Node result in Q34, and the TomTom result and times in Q31. Tick IN-1 and RT-1 if the owner's real trips proved them.
- [x] **Finish:** after the owner's yes to carry on, run the full check. When it passes, squash into one commit on `main`: `Record the hosting checks`. Then start Feature 4.

### Task 3.4: Second weather test (done)

- [x] The owner ran it on Render on 26 December 2026 at 3:58 AM PKT, a little over 2 hours after the first test. **It passed:** 300 of 300 places through the Worker in 1.8 s, and 0 of 300 directly ("Daily API request limit exceeded"). It is recorded in Q31, so Feature 4 doesn't wait for it.

Keep the test app, the test repository and the Worker secret as they are until Task 9.1.

---

## Feature 4: Weather and risk

**Requirements:** WX-3, RISK-1 to RISK-6, MAP-2, and the API part of IN-3. Also part of MAP-1, DEL-2, PROJ-1 and PROJ-4.

### Task 4.0: Time our own calculations

**The owner's condition for Run 2, 26 December 2026.** Routes already use 5.6 of the 10 seconds on Render, so about 4.4 seconds are left for the weather and the heatmap together. Find out during the build, not first at Task 9.1.

**Files:** Create `backend/trips/tests/time_big_trip.py`. It is a script, not a test, so the full check doesn't run it.

- **The trip:** made up, the size of Los Angeles–New York, with 3 routes, about 115,000 route points in all and made-up forecasts. No real API calls. Time it with 25-mile checkpoints, and again with 10-mile ones as the worst case.
- **What is timed:** our own calculations for each request, as the log counts them. For the weather and the heatmap that includes reading the forecasts and building the reply.
- **X:** Render's 5.6 seconds divided by this Mac's time for the 25-mile routes. It is a rough "Render is X times slower".
- **When:** the routes now, the weather at the end of Task 4.3 and the heatmap at the end of Task 6.1. Repeat all three at the end of Features 5 and 7, because both add calculations.
- **The rule:** multiply each Mac time by X. If routes, weather and heatmap together pass 10 seconds, make the code faster without changing any result. **If they still pass 10 seconds, stop and ask.**
- **For the report:** the Mac times, X and the Render estimates. Call them estimates. Task 9.1 still does the real timing on Render.

- [x] Write the script, time the routes at 25 and 10 miles, work out X, and save the numbers in section 6.

### Task 4.1: Risk levels

**Files:** Create `backend/trips/services/risk.py`. Test: `backend/trips/tests/test_risk.py`.

- `wind_level(gust_mph, load_lb)`, `rain_level(rain_in)`, `snow_level(snow_in)`, each `-> Level`. `None` gives `UNKNOWN`.
- `overall_level(wind, rain, snow) -> Level`: No Travel if any is, then Unknown if any is, then the worst.
- `cause_text(readings, load_lb) -> str`, worded as in spec section 6. It names every condition at the worst level, in the order gusts, rain, snow. It mentions the load only when a load rule raised the gust level.
- Numbers must never seem to disagree with the level. Gusts have one decimal, with ".0" dropped. Rain and snow have 2 decimals, or 3 when needed, like "0.499 in/hr".
- `Forecast.readings_at(moment) -> Readings`: the first hour at or after the moment. Past the end gives all `None`. Rain is rain plus showers, rounded to 3 decimals, and missing if either is.

- [x] Tests first, one line per case:

| Reading | Cases and levels |
|---|---|
| Gusts, 20,000 lb | 24.9 Low, 25 Moderate, 34.9 Moderate, 35 High, 44.9 High, 45 Severe, 54.9 Severe, 55 No Travel |
| Gusts, 30,000 and 30,001 lb | 45: Severe, then No Travel |
| Gusts, 40,000 and 40,001 lb | 35: High, then Severe |
| Gusts, 45,000 lb | 34 Moderate, 34.6 Moderate, 35 Severe, 44 Severe, 45 No Travel |
| Gusts, 0 and 50,000 lb | 55: No Travel for both |
| Rain | 0.099 Low, 0.10 Moderate, 0.249 Moderate, 0.25 High, 0.499 High, 0.50 Severe, 1.00 Severe, 1.001 No Travel |
| Rain 0.01 + showers 0.09 | Moderate |
| Snow | 0.49 Low, 0.5 Moderate, 0.99 Moderate, 1.0 High, 1.99 High, 2.0 Severe, 3.0 Severe, 3.01 No Travel |
| 45,000 lb, 40 mph gusts, rain 0.05 | Severe |
| Wind missing, rain Low | Unknown |
| Wind missing, rain 1.2 | No Travel |
| Forecast hour, values different every hour | 2:20 uses 3:00, 3:00 uses 3:00, 3:01 uses 4:00 |
| Checkpoint in another time zone | Uses the UTC hour of its arrival |
| Past the last hour | All missing |

- [x] Reason tests first, one each. Readings not listed are Low:

| Readings and load | Reason |
|---|---|
| 40 mph, 45,000 lb | "Severe: 40 mph gusts with a 45,000 lb load" |
| 50 mph, 35,000 lb | "No Travel: 50 mph gusts with a 35,000 lb load" |
| 40 mph, 20,000 lb: no load rule | "High: 40 mph gusts" |
| 56 mph, 45,000 lb: No Travel without the load | "No Travel: 56 mph gusts" |
| 28 mph, 45,000 lb: heavy, but no rule applies | "Moderate: 28 mph gusts" |
| 46 mph, rain 0.6, 20,000 lb | "Severe: 46 mph gusts, 0.60 in/hr rain" |
| 40 mph, rain 0.6, 45,000 lb | "Severe: 40 mph gusts with a 45,000 lb load, 0.60 in/hr rain" |
| 28 mph, rain 0.2, snow 0.7, 20,000 lb | "Moderate: 28 mph gusts, 0.20 in/hr rain, 0.70 in/hr snow" |
| 40 mph, rain 1.2, 45,000 lb | "No Travel: 1.20 in/hr rain", with no gusts or load |
| Rain 0.499 | "High: 0.499 in/hr rain", not "0.50" |
| Everything Low, 45,000 lb | "Low" |
| Wind missing | "Unknown: no wind forecast" |
| Wind and rain missing | "Unknown: no wind or rain forecast" |
| All missing | "Unknown: no wind, rain or snow forecast" |
| Wind missing, snow 2.5 | "Unknown: no wind forecast" |
| Wind missing, rain 1.2 | "No Travel: 1.20 in/hr rain" |

- [x] Run BE-TEST `trips.tests.test_risk`, see it fail, write the code, see it pass.

### Task 4.2a: Asking Open-Meteo

**Files:** Create `backend/trips/clients/open_meteo.py`, `backend/trips/tests/open_meteo_reply.json` (recorded). Test: `backend/trips/tests/test_open_meteo_requests.py`.

- `fetch_batch(places, count_try) -> list[Forecast]`, for 1 to 100 places, in the order asked. It calls `count_try()` before each try, so Task 4.2b can count the second one too.
- **Request:** comma-separated places. `hourly=wind_gusts_10m,wind_speed_10m,rain,showers,snowfall`, `forecast_days=16`, `wind_speed_unit=mph`, `precipitation_unit=inch`, `timeformat=unixtime`. Times are in GMT by default. One place comes back as an object, more than one as a list.
- **Time limit:** each try has 20 seconds in total, using `run_within` from Task 2.4. Give `urlopen` the same 20 seconds, so a silent connection closes by itself.
- **Failures:** a timeout, a network error, an error status, a reply that isn't JSON, or fewer places than asked. Try once more, then raise `OpenMeteoError`.
- **Refusals:** Open-Meteo sends 429 with a JSON `reason`. Raise `LimitError` with `period` `"hour"` for "Hourly", `"day"` for "Daily" and `"minute"` for any other reason. Don't try again. A 429 without that JSON is the Worker's own limit, so it is a failure.
- The secret header `X-Worker-Secret` is sent unless the host of `WEATHER_URL` is `api.open-meteo.com`. No fallback between the two.

- [x] Tests first, with a fake `urlopen`, and the limit set to 0.2 seconds where time matters:
  - The request has the settings above, and `forecast_days` is always 16. One place and several places are both read correctly.
  - A gap in a reply gives a missing reading, not a failure.
  - A service that never answers, and one that sends a byte now and then, are each stopped at the limit, tried exactly once more, and then raise `OpenMeteoError`. The whole call ends in under 0.6 seconds.
  - A timeout followed by a good reply gives the forecasts.
  - Each other failure is tried twice, and `count_try` is called twice. Each refusal is tried once and has the right `period`.
  - `WEATHER_URL` switches address. The secret goes only to the Worker, and the TomTom key is in neither. When the Worker fails, no request goes to Open-Meteo.
- [x] Run BE-TEST `trips.tests.test_open_meteo_requests`, see it fail, write the code, see it pass.

### Task 4.2b: Saving forecasts and staying within the limits

**Files:** Modify `backend/trips/clients/open_meteo.py`, `backend/config/settings.py`. Test: `backend/trips/tests/test_open_meteo_limits.py`.

- `get_forecasts(places, search_hour)` returns `Done(forecasts)`, `Waiting(wait_seconds, was_refused)` or `Busy(retry_seconds)`. It sends the missing places with `fetch_batch`, up to 100 at a time.
- **Saving:** `caches["forecasts"]`, `LocMemCache`, room for 10,000, 3 hours, compact arrays. The key is the place and the search hour. Each batch is saved as soon as it arrives.
- **One at a time:** hold a lock for each batch, then look in the cache again, because another visitor may have fetched the same places. Use `with`, so the lock is always released, whether the batch works, fails, times out or is refused.
- **Our own count:** 600 places a minute, 5,000 an hour, 10,000 a day, counting every try. A full minute means `Waiting`, not refused, and a smaller batch is sent if some room is left. A full hour or day means `Busy` with the time left.
- **From Task 4.2a:** `OpenMeteoError` gives `Busy` with no time. `LimitError` for a minute gives `Waiting(60, refused)`. For an hour or a day it gives `Busy`.

- [x] Tests first, with a fake `urlopen` and clock. Reset our own count before each test, as well as the caches:
  - 1,151 forecasts are saved and all read back. They are still there after 2 hours. Another departure day sends nothing.
  - 704 places: 6 batches of 100, then `Waiting`. After the wait, only the other 104 are fetched.
  - Two threads asking for the same places send each batch once and never overlap.
  - The first visitor's service never answers, and again with one that sends a byte now and then. That visitor gets `Busy`. A second visitor, already waiting for the lock, then gets its forecasts.
  - The lock is free after a success, a failure, a timeout and a refusal.
  - Each refusal gives the right reply. A failed batch that was tried twice counts twice.
  - After a failure, Retry asks only for the missing places.
- [x] Run BE-TEST `trips.tests.test_open_meteo_requests trips.tests.test_open_meteo_limits`, see the new tests fail, write the code, see them pass.

### Task 4.3: Weather address

**Files:** Modify `backend/trips/views.py`, `backend/trips/serializers.py`, `backend/trips/urls.py`. Test: `backend/trips/tests/test_weather_api.py`.

- `WeatherSerializer`: up to 3 routes, 2 to 600 checkpoints each, miles in order, a load from 0 to 50,000, and a search hour in the last 3 hours.
- The reply is as in section 3, without `route_order`, `recommendation` and the totals, which come in Feature 5.
- Busy message: "The weather service is busy", with "Try again in about 40 minutes" when known.
- Log one line: seconds waiting for Open-Meteo and seconds of our own calculations. Nothing about the trip.
- `runs_past_forecast_note`: "The forecast doesn't reach the end of this trip. Try leaving earlier." Only when an arrival is past the last hour, not for a gap.

- [x] Tests first: a changing forecast gives each checkpoint the level for its arrival, not for departure. The load changes the level (40 mph at 40,000 and 45,000 lb). `Waiting` and `Busy` replies have no levels at all. Texts read "40.2 mph gusts", "18 mph wind", "0.10 in/hr" and "Missing". The note shows only when it should. 200 a day are allowed. The log line has two times and no place.
- [x] Run BE-TEST `trips`, see the new tests fail, write the code, see them pass.
- [x] Time the weather as in Task 4.0, at 25 and 10 miles, and follow its rule.

### Task 4.4: Weather on the page

**Files:** Create `frontend/src/common/useWaitingQuery.ts`, `frontend/src/common/WaitingMessage.tsx`. Modify `frontend/src/api/tripApi.ts`, `frontend/src/features/trip/useTripSearch.ts`, `frontend/src/features/trip/SearchProgress.tsx`, `frontend/src/api/madeUpReplies.ts`. Test: `frontend/src/common/useWaitingQuery.test.tsx`, `frontend/src/features/trip/useTripSearch.test.tsx`.

- `useWaitingQuery` asks again after the server's wait, using RTK Query's `pollingInterval`, which can be a function of the last reply. It counts refusals. After 3 refused waits, a fourth refusal shows the busy message. Waits that aren't refusals don't count.
- **Loading:** step "Checking the weather", and "Getting the rest of the weather in 40 seconds" counting down.
- **Error:** the busy message with Retry. The routes stay. This needs its own retry, because `retry()` in `useTripSearch` would also ask TomTom again for backups that failed.

- [x] Tests first: it starts straight away with no backups, and otherwise only after they finish or fail. It waits the time the server sent. It stops when done, busy, failed or cancelled. Three refusals then done works. Four gives busy. Five planned waits then done works. Retry after busy repeats only the weather. No levels show while waiting.
- [x] Run FE-TEST on both files, see them fail, write the code, see them pass.

### Task 4.5: Colours, details and the card

**Files:** Create `frontend/src/features/map/nearestCheckpoint.ts`, `frontend/src/features/map/CheckpointCard.tsx`, `frontend/src/features/heatmap/HeatmapLegend.tsx`, `frontend/src/features/results/CheckpointDetails.tsx`. Modify `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/mapLayers.ts`, `frontend/src/features/map/MapArea.tsx`, `frontend/src/features/results/CheckpointList.tsx`, `frontend/src/features/trip/tripSlice.ts` (add `openCheckpoint`). Test: a `.test.ts` or `.test.tsx` beside each new file, and `frontend/e2e/checkpointCard.spec.ts`.

- `nearestCheckpoint(tap, checkpoints, selectedRouteId)`: the nearest within 22 px, or null. The selected route wins a tie.
- A tap opens the nearest checkpoint. If there is none, a route line under it is selected. Otherwise the card closes.
- `CheckpointDetails` holds the level, cause and arrival wording, and both the card and the list use it. The list adds gusts, wind, rain and snow.
- **Before the weather:** the arrival time and "Checking weather". **Missing readings:** the server's reason, like "Unknown: no wind forecast", with no Retry.
- **Old colours:** MapLibre keeps `setFeatureState` colours when a new trip's routes arrive. Task 2.7b makes a new map for each search, which should already prevent it. Test it, and use `removeFeatureState` if that ever changes. Adding backup routes must keep the colours.
- **Lost colours:** MapLibre drops these colours when a refused background is replaced and when the graphics come back. Apply the current ones on every `style.load`, and when the levels change once the style is loaded. Test it after both.

- [x] Tests first: 22 px opens and 23 px doesn't. A tie picks the selected route. Another route's checkpoint selects that route too. The card's words equal the list's. It closes with its button, a tap elsewhere, another route and a new search. It makes no requests. Every level shows its word and colour.
- [x] Browser test: tap a checkpoint at 375 px, and take a screenshot with the card open and nothing covered.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### How to check it (in Browser testing)

1. Plan Denver to Salt Lake City with 45,000 lb. The grey routes should turn into colours, with a legend.
2. Tap a checkpoint. A card should show its level, cause and arrival time. The list below should say the same. A Low checkpoint should say just "Low".
3. Tap just beside one. The card should still open.
4. Tap a checkpoint on another route. That route should be selected too.
5. Compare one checkpoint's gusts with Open-Meteo's own reply for that place and hour.
6. Lose the connection after the routes appear (faked). The routes should stay, with a message and Retry.
7. Plan the same trip with 20,000 lb. Some levels may drop. Look for a gust between 35 and 54 mph to see it.

- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Score the weather at each checkpoint`.

---

## Feature 5: Recommendation

**Requirements:** REC-1 to REC-4, MAP-1, MAP-3. Also part of PROJ-4.

### Task 5.1: Route totals

**Files:** Modify `backend/trips/services/recommendation.py` and `backend/trips/tests/test_recommendation.py`, both made in Task 2.5 for the extra time text and the route count note.

- `score_route(route, levels) -> RouteScore`: miles from `cover_edges`, and an average weighted by miles. Low 1, Moderate 2, High 3, Severe and Unknown 4, No Travel 5.
- `shown_miles(miles)`: "0", "<1", then whole miles, with halves rounded up. `average_text(score)` and `short_average_text(score)`.
- All rounding is here, with `Decimal` and halves up. That includes the hours, extra time and miles texts Task 2.5 made in `checkpoints.py`, `recommendation.py` and `serializers.py`: give each one shared function, so a route's length always matches its totals.

- [x] Tests first:

| Case | Expected |
|---|---|
| Miles at each level | Add up to the route's length |
| 0, 0.3, 0.99, 1, 1.5 miles | "0", "<1", "<1", "1", "2" |
| Average 1.25 | "1.3" |
| 1.5 and 2.0 | "Average risk 1.5 of 5, between Low and Moderate" and "Average risk 2.0 of 5, Moderate" |
| Exactly 25% unknown | The average, and "40 unknown miles counted as Severe" |
| 25.01% and 100% unknown | "Not enough weather data" |
| Missing text | "Weather missing for 40 of 310 miles" |

- [x] Run BE-TEST `trips.tests.test_recommendation`, see it fail, write the code, see it pass.

### Task 5.2: Ranking and wording

**Files:** Modify `backend/trips/services/recommendation.py`, `backend/trips/tests/test_recommendation.py`.

- `rank_routes(scores) -> list[RouteScore]`: rules in spec section 8, compared as shown on screen. Ruled-out routes go last, fewest No Travel miles first.
- `recommend(scores) -> Recommendation`: `route_id, headline, reasons`.
- `tag_checkpoint_index(route, others) -> int`: the checkpoint furthest from the lines through the other routes' checkpoints. The middle one for a single route.

- [x] Ranking tests first: each rule with the earlier ones tied. Severe wins even when High, average and time disagree. 0 beats 0.3, and 0.3 beats 1, for Severe and High. 10.2 and 10.4 Severe miles tie. Unknown miles are added to Severe. 0.3 No Travel miles rules a route out. 25% unknown is allowed and 25.01% isn't.
- [x] Wording tests first, one each. The fastest is the shortest total time of all routes, ruled out or not:

| Case | The reasons include |
|---|---|
| Recommended is the fastest | "It is also the fastest route" |
| Avoids 10 Moderate miles | "1.5 hours longer than the fastest route, avoids 10 Moderate miles" |
| 0 against 0.4 No Travel miles | "0 No Travel miles, the fastest route has <1" |
| 8 fewer High, 5 more Severe | "avoids 8 High miles, but has 5 more Severe miles" |
| Fastest has more unknown | "The fastest route has 10 more miles with no weather data, which count as Severe" |
| Fastest ruled out for missing weather | "1.5 hours longer than the fastest route, which was ruled out because weather is missing for 90 of its 310 miles" |
| The same, with No Travel miles too | Also names the No Travel miles |
| 0 Severe and 25 unknown against 50 Severe | "avoids 50 Severe miles" and "Weather is missing for 25 miles of this route" |
| Fastest, with 25 unknown | "It is also the fastest route" and the missing-weather sentence |
| Same Moderate miles | "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs 1.6)" |
| 10 more Moderate miles | "10 more Moderate miles", then both averages |
| Only Low miles differ | Low is never named |
| Every route has No Travel miles | "No safe route for this departure time", each reason, and "Try another departure time" |
| Mixed reasons | "No route can be recommended", each reason, and "Try another departure time" |
| One mile | "1 Severe mile", not "1 Severe miles" |

- [x] Tag tests first: the point furthest from the others, and the middle for one route.
- [x] Run BE-TEST `trips.tests.test_recommendation`, see the new tests fail, write the code, see them pass.
- [x] Add the results to the weather reply in `backend/trips/views.py`, with tests in `backend/trips/tests/test_weather_api.py`: the reply now matches section 3 in full. With all weather missing, no route is recommended.

### Task 5.3: Recommendation and summaries on the page

**Files:** Create `frontend/src/features/results/RecommendationCard.tsx`, `frontend/src/features/map/RouteSummaryCard.tsx`. Modify `frontend/src/features/results/RouteSummary.tsx`, `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/MapArea.tsx`, `frontend/src/app/App.tsx`, `frontend/src/features/trip/tripSlice.ts`. Test: `frontend/src/features/results/RecommendationCard.test.tsx`, `frontend/src/features/map/RouteSummaryCard.test.tsx`, `frontend/src/features/results/RouteSummary.test.tsx`, `frontend/e2e/recommendation.spec.ts`.

- When the weather is done, select the recommended route, or the first in `route_order`. Keep the driver's own choice if they already tapped one.
- The "Recommended" tag is a MapLibre marker at `tag_checkpoint_index`.
- `RouteSummaryCard` is always on the map: total time, miles and average risk of the selected route.
- **Loading:** "Checking weather" in the summaries and the card, and no recommendation. **Missing:** "Not enough weather data", with no Retry, and the leave-earlier sentence only when the server sends it.

- [x] Tests first: every text comes from the reply. The summary card matches the full summary and changes with the selected route. The tag is at the right checkpoint, stays when another route is selected, and is absent when nothing is recommended. Partly and fully missing weather show no Retry. While waiting there is no recommendation.
- [x] Browser test: screenshots at 375 px with the summary card not covering the legend or map buttons, and at 1280 px.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### How to check it (in Browser testing)

1. Plan Dallas to Austin. A card above the map should name the recommended route and why.
2. Check the reason against the summaries: the miles and hours should be the same numbers.
3. Select another route. The "Recommended" tag should stay where it is, and the map's summary should change.
4. Find a trip with bad weather today, with a 45,000 lb load. A route with No Travel miles should be listed last with its reason. If there is none today, use made-up weather and label it "faked".
5. Seattle to Miami leaving in 10 days, with made-up replies (faked), because only one long trip can be real. Some checkpoints should be grey and say what is missing, like "Unknown: no wind, rain or snow forecast", with the leave-earlier message if the trip runs past the forecast.

- [x] Repeat the timing in Task 4.0.
- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Recommend the best route and explain why`.

---

## Feature 6: Heatmap and slider

**Requirements:** HEAT-1, HEAT-2. Also part of MAP-1, PROJ-1, PROJ-4 and EVAL-1.

### Task 6.1: Heatmap levels

**Files:** Modify `backend/trips/services/heatmap.py`, `backend/trips/tests/test_heatmap.py`, `backend/trips/views.py`, `backend/trips/serializers.py`, `backend/trips/urls.py`. Test: `backend/trips/tests/test_heatmap_api.py`.

- `level_digits(forecast, depart_at, load_lb) -> str`: 49 digits. Hour `h` is departure plus `h` hours, with the same forecast-hour rule and `risk.py`.
- `HeatmapSerializer`: up to 1,500 grid points and 1,800 checkpoints, a search hour in the last 3 hours.
- `HeatmapView` shares the weather limit of 200 a day, gives waiting and busy replies like the weather, and logs the same two times.

- [x] Tests first: hours 0, 24 and 48 use the right forecast. Leaving at 2:20, hour 0 uses 3:00. A checkpoint reached at hour 5 has the same level here and in the weather reply. Its forecast is reused, so no request is sent for it. A partly fetched batch gives no levels.
- [x] Run BE-TEST `trips`, see the new tests fail, write the code, see them pass.
- [x] Time the heatmap as in Task 4.0, at 25 and 10 miles, then add up routes, weather and heatmap and follow its rule. This replaces the earlier target of 3 seconds on the Mac, which could be far too slow on Render.

### Task 6.2: Squares and circles on the map

**Files:** Create `frontend/src/features/trip/waitingRequests.ts`, `frontend/src/features/trip/madeUpSearch.tsx`, `frontend/src/features/trip/useTripSearch.weather.test.tsx`, `frontend/src/features/trip/useTripSearch.heatmap.test.tsx`. Modify `frontend/src/api/tripApi.ts`, `frontend/src/features/trip/useTripSearch.ts`, `frontend/src/features/map/mapLayers.ts`, `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/MapArea.tsx`, `frontend/src/api/madeUpReplies.ts`, `frontend/src/common/WaitingMessage.tsx`, `frontend/src/common/levels.ts`. Test: `frontend/src/features/map/mapLayers.test.ts`, `frontend/src/features/map/TripMap.test.tsx`, `frontend/src/features/map/MapArea.test.tsx`, `frontend/e2e/heatmap.spec.ts`, `frontend/e2e/madeUpServices.ts`, `frontend/e2e/weather.spec.ts`, `frontend/e2e/checkpointCard.spec.ts`.

- The heatmap is asked for only after the weather is done, with `useWaitingQuery`.
- Squares go under the circles, and both under the roads. Colours change with `setFeatureState` only. The rules about old and lost colours in Task 4.5 apply here too, with the slider hour.
- **Loading:** "Loading the heatmap…" or the countdown, with the slider off. The results still work. **Error:** "Couldn't load the heatmap" or the busy message, with Retry for the heatmap only. **Long trips:** "The heatmap is approximate on long trips. Zoom in for more detail."

- [x] Tests first: the layer order. It never starts before the weather is done. A failure keeps the results, and Retry sends only the heatmap. The approximate message follows `is_approximate`. With the background blocked, the squares are still drawn.
- [x] Browser test: the colours of 3 squares and 3 circles match the reply.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### Task 6.3: Slider

**Files:** Create `frontend/src/features/heatmap/HeatmapSlider.tsx`. Modify `frontend/src/features/trip/tripSlice.ts` (add `sliderHour`), `frontend/src/features/trip/useTripSearch.ts` (add `sliderSteps`), `frontend/src/features/map/MapArea.tsx`, `frontend/src/api/madeUpReplies.ts`. Test: `frontend/src/features/heatmap/HeatmapSlider.test.tsx`, `frontend/src/features/trip/tripSlice.test.ts`, `frontend/src/features/map/MapArea.test.tsx`, `frontend/src/features/map/TripMap.test.tsx`, `frontend/src/app/App.test.tsx`, `frontend/e2e/heatmap.spec.ts`, `frontend/e2e/touch.spec.ts`, `frontend/e2e/checkpointCard.spec.ts`.

- 0 to 48 in steps of 1. It shows "Mon, Dec 28, 2:20 PM CST" and "5 h after departure", from `slider_steps`.
- Two labels are always visible: "Weather at 2:20 PM" and "Risk when you arrive".

- [x] Tests first: hours 0, 24 and 48 show the right texts and colours. Moving it sends no requests and doesn't change the route line, the recommendation, the lists or an open card. Arrow keys move it. A new search sets it back to 0.
- [x] Run FE-TEST and `npm run e2e`, see them fail, write the code, see them pass.

### How to check it (in Browser testing)

1. Plan Denver to Salt Lake City. Coloured squares should appear along the routes, about 25 miles on each side.
2. Drag the slider. The squares and circles should change at once. The route line should not.
3. Check both labels and the day and time.
4. Open a checkpoint card and drag the slider. The card should not change.
5. Plan Los Angeles to New York. You should see the "approximate" message. A countdown may appear first.
6. Lose the connection during "Loading the heatmap…" (faked). The results should stay, with Retry for the heatmap.

- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Add the heatmap and 48-hour slider`.

---

## Feature 7: Our additions

**Requirements:** ADD-1, then ADD-2.

### Task 7.1: Condition buttons

**Files:** Create `frontend/src/features/heatmap/HeatmapButtons.tsx`. Modify `backend/trips/services/heatmap.py`, `backend/trips/services/risk.py`, `backend/trips/replies.py`, `backend/trips/tests/test_heatmap.py`, `backend/trips/tests/test_heatmap_api.py`, `frontend/src/api/tripApi.ts`, `frontend/src/api/madeUpReplies.ts`, `frontend/src/features/trip/tripSlice.ts` (add `heatmapButton`), `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/MapArea.tsx`, the tests next to those last three, `frontend/src/app/App.test.tsx`, `frontend/e2e/map.spec.ts`. Test: `frontend/src/features/heatmap/HeatmapButtons.test.tsx`, `frontend/e2e/heatmap.spec.ts`.

- `level_digits` now returns `{overall, wind, rain, snow}`. Wind includes the load rules.
- Buttons Overall, Wind, Rain and Snow in one row, starting on Overall, off until the heatmap is ready.

- [x] Back end tests first: Overall is the worst of the three. 40 mph with 45,000 lb is Severe in Wind and Overall. Wind missing with Low rain: Overall and Wind are Unknown and Rain is Low. Wind missing with 1.2 in/hr of rain: Overall is No Travel.
- [x] Page tests first: each button shows its own levels at the slider's hour, sends no request, and changes nothing else. A 375 px screenshot shows one row and the legend.
- [x] Run BE-TEST `trips`, FE-TEST and `npm run e2e`, see the new tests fail, write the code, see them pass.
- [x] For the report: a 375 px screenshot of each button pressed. Finish this before starting Task 7.2.

### Task 7.2: Truck marker

**Files:** Create `frontend/src/features/map/truckMarker.ts`. Modify `backend/trips/services/checkpoints.py`, `backend/trips/tests/test_checkpoints.py`, `backend/trips/replies.py`, `backend/trips/tests/test_routes_api.py`, `frontend/src/api/tripApi.ts`, `frontend/src/api/madeUpReplies.ts`, `frontend/src/features/map/TripMap.tsx`, `frontend/src/features/map/MapArea.tsx`, the tests next to those last two, `frontend/src/features/trip/tripSlice.ts` (a comment). Test: `frontend/e2e/truckMarker.spec.ts`, `frontend/e2e/heatmap.spec.ts`, `frontend/e2e/checkpointCard.spec.ts`, `frontend/e2e/mapPicture.ts`.

- `truck_positions(route, rests, depart_at) -> list[[longitude, latitude]]`: 49 places. Uses TomTom's own times, and stays at a rest's place for 10 hours.
- Both routes replies get `truck_positions` and `arrives_after_slider`. The marker sits above everything else on the map.
- When the trip is longer than 48 hours: "Arrives after the 48-hour forecast shown".

- [x] Back end tests first: hour 0 is the start. Partway matches the driving time. After arrival it stays at the destination. A rest between two checkpoints gives the same place at its start, middle and end. 47.9 h and 48.1 h set `arrives_after_slider` correctly.
- [x] Page tests first: the marker is at `truck_positions[sliderHour]` of the selected route, the same hour as the heatmap. It moves with no request. Choosing another route moves it.
- [x] Run BE-TEST `trips` and `npm run e2e`, see the new tests fail, write the code, see them pass.

### How to check it (in Browser testing)

1. Plan Denver to Salt Lake City and press Wind, Rain and Snow. The squares should change at once and the route line should not.
2. Drag the slider from 0. The truck should start at Denver, move along the selected route and stop at Salt Lake City.
3. Plan Los Angeles to New York. The truck should stop for 10 steps after 11 hours, and the message about 48 hours should show.
4. Select another route. The truck should jump to it.

- [x] Repeat the timing in Task 4.0.
- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Add heatmap conditions and the truck marker`.

---

## Feature 8: Final checks

**Requirements:** EVAL-1, EVAL-2, PROJ-1, PROJ-2, PROJ-4.

### Task 8.1: Every message

**Files:** Create `frontend/e2e/messages.spec.ts` and `frontend/e2e/cutOff.ts` (moved out of `results.spec.ts`). Modify `frontend/e2e/results.spec.ts`, `madeUpServices.ts` and `mapPicture.ts`, and `PlaceField.tsx` with its test.

Messages were built with their features. This checks that none is missing.

- [x] Browser test at 375 px, one screenshot each, for all 16 rows of the table in spec section 12, and for every loading state in section 11, with slow and failing made-up replies.
- [x] For each: the words match, there is a Retry only where the table has one, it retries only that part, the form keeps its text, and screen readers are told (`role="alert"` or `role="status"`).
- [x] For the report: the table with a pass and a screenshot for each row.

### Task 8.2: Phone and laptop sizes

**Files:** Create `frontend/e2e/sizes.spec.ts`. Modify `PlaceField.tsx`, `TripForm.tsx`, and `App.tsx` with its test.

- [x] Screenshots at 375 and 1280 px before a search, while loading, with results, with a card open and with nothing recommended. Nothing is cut off or covered, there is no sideways scrolling, and buttons are at least 44 px tall.
- [x] The whole form works with only a keyboard.
- [x] Decide three things found in Run 1: Clear (×) in the place boxes is 28 px, under the 44 px above. After Cancel, a screen reader loses its place, so maybe move to the Plan button. "Searching…" and "No match" may be read out twice. **Decided:** Clear is 44 by 44 px. After Cancel, Plan has the focus. Material UI already has both texts read out, so our own `role="alert"` around them is gone.

### Task 8.3: Speed

**Files:** Create `frontend/e2e/bigTrip.ts` (a made-up trip the size of Los Angeles–New York: 3 routes, 10-mile checkpoints, about 1,000 grid points) and `frontend/e2e/speed.spec.ts`. Modify `frontend/playwright.config.ts`, so the speed test runs by itself after the others. No app code changed.

- [x] With the processor slowed 6 times, record 5 seconds each of panning, pinch zooming and dragging the slider. Targets: at least 50 frames a second, and heatmap updates within 0.1 seconds.
- [x] Keep the routes on screen and count the shapes drawn, so it can't measure an empty map.
- [x] If a target is missed, find the cause before changing anything, and show the numbers before and after.
- [ ] The owner repeats it on a real phone after the launch deploy (Task 9.1). Tick EVAL-1 only then.

### Task 8.4: Code review

- [x] Run a code review of the whole app. Fix every finding. If a fix isn't decided, add it to the open questions. Look for repeated rules, unused code, vague names and wording built on the page instead of the back end.
- [x] Check every test in spec section 13 against a real test, and add any that is missing.

### How to check it (at Stop 2)

1. Look through the table of messages and screenshots.
2. Use the app at phone size for a few minutes, on a short trip and a long one.
3. Look at the speed numbers, and at the timing from Task 4.0: the Mac times, X and the Render estimates.

- [x] **Finish:** run the full check. When it passes, squash into one commit on `main`: `Check messages, sizes and speed`.

---

## Browser testing

Start this while Feature 8 is being built, in the same session (changed on 27 December 2026). Fixes and results go on the branch `browser-testing`. The owner starts Django with BE-RUN. The page uses FE-RUN.

**Rules**

- Use Claude in Chrome on `http://localhost:5173` only. Never the live link.
- **Limits for the whole session, including retests:**

| What | Limit |
|---|---|
| Real trips | 10, and only 1 of them long |
| TomTom place lookups | 40. Typing can send several |
| Open-Meteo places | 3,000 |

- Keep a running count at the top of `docs/browser-test-cases.md`, updated after every case. Check that the next case fits before starting it. **Stop real requests at any limit.** Free cases can carry on.
- Count a trip's places as all its checkpoints plus all its heatmap points, as if none were saved. Los Angeles to New York is about 1,150.
- Run many cases on one real trip.
- Negative cases are free. Form errors send nothing. Service failures are faked by replacing `window.fetch` in the page, and labelled "faked". Reloading the page removes the fake. Never use up a real limit to see its message.
- Never copy TomTom's replies into the file. Write our own words, levels and counts.

### Task B.1: Write the cases

**Files:** Create `docs/browser-test-cases.md`.

- [x] Write it from the assignment, `docs/requirements.md` and the spec, **before reading any app code**. Never quote the assignment in it.
- [x] Give each case an ID, a requirement ID, steps, the expected result, a type (happy or negative), a cost (real or free) and a result, which starts as "not run".
- [x] Cover every requirement that shows on the page, each with happy and negative cases: IN-1 to IN-3, RT-1, WX-1 to WX-3, RISK-1 to RISK-6, REC-1 to REC-4, MAP-1 to MAP-3, HEAT-1, HEAT-2, PROJ-1, PROJ-4, ADD-1 and ADD-2.
- [x] Include every "How to check it" step from Features 4 to 7.
- [x] Include the Stop 1 checks. The owner ran only three trips there (Dallas to Austin, Denver to Salt Lake City, Los Angeles to New York) and said they worked. Everything else starts as "not run":
  - An empty form, a load of 60000, a nonsense place, being offline (faked), and Cancel keeping the form's text.
  - Every other "How to check it" step from Features 0, 1 and 2, such as the place list, a street address, tapping a route, fewer than 3 routes, no truck road, and the first and last arrival times.
  - The two times for Los Angeles to New York, which were not noted. Django's terminal shows them, so ask the owner.
- [x] For RISK and REC cases, work out the answer by hand from the readings and totals shown. A faked weather reply already has its level, so it can't prove a rule. If today's weather has no such level, write "not run" and why. The unit tests cover it.
- [x] Share the cases between these 4 real trips, which leaves 6 for retests:

| Real trip | Used for |
|---|---|
| Denver to Salt Lake City, 45,000 lb | Risk, card, recommendation, summaries, heatmap, slider, buttons, marker |
| Chicago to Milwaukee | Fewer than 3 routes |
| A trip with bad weather that day, 45,000 lb | No Travel, High and Severe |
| Los Angeles to New York, the one long trip | Rests, approximate heatmap, over 48 hours |

### Task B.2: Run them

- [x] Run each case, and write pass or fail in the file **right after it**, with what was seen. Never mark a case passed without running it. If one can't be run, write "not run" and why.
- [x] After a failure, write it down and carry on.
- [x] On the real trips, collect the proofs for MAP-1, MAP-2, MAP-3, HEAT-1 and HEAT-2: screenshots checked line by line against the API reply, and a recording of the slider.
- [x] Check one checkpoint's gusts and 3 heatmap points against Open-Meteo's own reply, asked for from the terminal. Add those places to the count.

### Task B.3: Phone sizes with Playwright

**Files:** Modify `frontend/e2e/sizes.spec.ts`, with the made-up trips in `frontend/e2e/bigTrip.ts`.

A Chrome window may not go as narrow as 375 px, so Playwright covers it, with made-up replies.

- [x] Run every 375 px test, and record the results against their cases.
- [x] Take 390 px screenshots of made-up trips shaped like Los Angeles–New York and Denver–Salt Lake City, showing the line width and outline. Take them again in the red, green and blue colour-blindness modes, with some Unknown squares.

### Task B.4: Fix and rerun

- [x] For each failure, write a test that fails for the same reason, fix it, and see the test pass.
- [x] Rerun the failed cases and any case the fix could affect, within the same limits. Keep the first result and add the new one.
- [x] Run the full check. Tick the requirements that are now fully proven.
- [x] **Stop 2:** show the owner the case results, the final counts, everything in section 6 and the open questions. After a yes, squash into one commit on `main`: `Test the app in the browser and fix what failed`.

---

## Feature 9: Launch

**Requirements:** DEL-1, DEL-2, DEL-3, EVAL-3, PROJ-3. EVAL-1 finishes here.

### Task 9.1: Final deploy (the owner does this)

- [ ] Search every commit again as in Task 3.2. Then, after a yes, push `main` to the private repository.
- [ ] Follow steps 6 to 9 of [architecture.md](../../architecture.md) section 7: new Worker secret, deploy the Worker, set the same secret and `WEATHER_URL` on Render, deploy, and check that the Worker refuses a request without the secret (403). Keep the name `weather-worker`.
- [ ] Time Los Angeles–New York from the log: routes, weather and heatmap, with 25-mile checkpoints and again with 10-mile ones, which may pass 10 seconds by estimate. **Over 10 seconds: stop and ask.**
- [ ] **How to check it:** plan a full trip on the live link from a laptop, then from a phone on mobile data. Everything in Features 1 to 7 should work.
- [ ] On the phone, pan, pinch and drag the slider with Los Angeles–New York open. Record it, for EVAL-1.
- [ ] Repeat the visitor limit check from Task 3.3, then restart the service.
- [ ] Show that both work, then ask before deleting the test service and test repository. Keep the Worker.

### Task 9.2: README and documents

**Files:** Modify `README.md`, `docs/requirements.md`, `docs/architecture.md`, the design spec.

- [ ] README: replace the status, add the live link, a screenshot, how to set up and run the app, how to run every check, and what each setting is for. Keep the "How routes are judged" and "Known limits" sections, and check them against spec section 14.
- [ ] Update the place counts and searches per hour with real truck routes and the final grid (Q26). Made-up coast-to-coast trips with 10-mile checkpoints needed about 1,530 to 1,700 places, more than the 1,150 assumed.
- [ ] Add a link to CC BY 4.0 and a note of any changes to the data, which [Open-Meteo's licence](https://open-meteo.com/en/licence) asks for.
- [ ] Make a fresh clone in a scratch folder and follow only the README. The owner adds the key. Every check should pass and the app should run. Fix the README until it does.
- [ ] Ask for a yes to commit. Suggested commit: `Finish the README`.

### Task 9.3: Clean public copy

- [ ] Make a `publish` branch from `main`, following the agreed publishing steps, which are kept outside the repository. Then `git diff main publish` should show nothing.
- [ ] Search the full history of `publish` for secrets, `.env`, the assignment files, the Worker and test app addresses, and the owner's own email. Show the result.
- [ ] After a yes, create a new public repository and push only that branch, as `main`. Never make the private one public.
- [ ] **How to check it:** open the link in a private browser window. You should see the README and the code, and no assignment file.

### Task 9.4: Loom (the owner records it)

- [ ] I write an outline of about 8 minutes: the problem, a live trip, the routes, one checkpoint's risk by hand, the recommendation, the heatmap and slider, the code layout, and the known limits.
- [ ] Record it after opening the live link once, so the server is awake. Don't show `.env`, Render's settings or Cloudflare.
- [ ] **How to check it:** the link opens in a private window and is 5 to 10 minutes long. Add it to the README, ask for a yes, and update both repositories.

- [ ] **Stop:** run the full check one last time, show it, and go through `docs/requirements.md` together. Every item should be ticked with its proof.

---

## 4. Traps found while testing

- MapLibre's worker import must be the one in Task 2.7b. A wrong one passes the type check.
- `tzfpy` takes longitude first.
- Open-Meteo returns an object for one place and a list for more.
- Django's memory cache holds only 300 items by default.
- A thread pool with a stuck request stops Python from exiting. A daemon thread doesn't.
- Without `__init__.py` files, Django finds no tests and still says OK.
- DRF's `api_view` changes function names, so write addresses out.
- RTK Query needs a full address in jsdom.
- A map speed test can pan away and measure an empty map.
- macOS has no `timeout` command, and `ls` is an alias on this Mac, so use `/bin/ls`.

## 5. Every requirement and its task

"Ticked at" is when its whole proof has been run.

| ID | Built in | Ticked at |
|---|---|---|
| IN-1 | 1.2, 1.3, 1.4, 1.5 | Stop 1, with a real trip |
| IN-2 | 1.1, 1.5, 2.5 | Feature 2 |
| IN-3 | 1.5, 4.1, 4.3 | Feature 4 |
| RT-1 | 2.1, 2.3, 2.4, 2.5, 2.6 | Stop 1, with 3 routes on a real trip |
| WX-1 | 2.2 | Feature 2 |
| WX-2 | 1.1, 2.2 | Feature 2 |
| WX-3 | 4.1, 4.2a, 4.2b, 4.3, 4.4, 5.2 | Feature 5 |
| RISK-1 | 4.1 | Feature 4 |
| RISK-2 | 4.1 | Feature 4 |
| RISK-3 | 4.1 | Feature 4 |
| RISK-4 | 4.1 | Feature 4 |
| RISK-5 | 4.1 | Feature 4 |
| RISK-6 | 4.1 | Feature 4 |
| REC-1 | 5.1, 5.2 | Feature 5 |
| REC-2 | 5.1, 5.2 | Feature 5 |
| REC-3 | 5.1, 5.2 | Feature 5 |
| REC-4 | 5.2, 5.3 | Feature 5 |
| MAP-1 | 2.7a, 2.7b, 4.5, 5.3, 6.2, B.2, B.3 | Browser testing |
| MAP-2 | 2.8, 4.3, 4.5, 6.3, B.2 | Browser testing |
| MAP-3 | 2.8, 5.1, 5.3, B.2 | Browser testing |
| HEAT-1 | 2.3, 2.7a, 2.7b, 6.1, 6.2, B.2, B.3 | Browser testing |
| HEAT-2 | 6.1, 6.3, B.2 | Browser testing |
| DEL-1 | 3.2, 9.3 | Feature 9 |
| DEL-2 | 1.3, 3.1, 3.3, 3.4, 4.2a, 4.2b, 4.4, 9.1 and `worker/` | Feature 9 |
| DEL-3 | 9.4 | Feature 9 |
| EVAL-1 | 6.2, 6.3, 8.3, 9.1 | Feature 9, after the real phone |
| EVAL-2 | 0.2, 0.3, every full check, 8.4, B.4 | Browser testing, after its fixes |
| EVAL-3 | 9.2 | Feature 9 |
| PROJ-1 | 1.5, 2.8, 4.5, 5.3, 8.2 | Feature 8 |
| PROJ-2 | Every task, 8.4 | Feature 8 |
| PROJ-3 | 0.1, 3.2, 9.3 | Feature 9 |
| PROJ-4 | 1.3, 1.4, 1.5, 2.6, 2.7a, 2.7b, 4.4, 5.3, 6.2, 8.1 | Feature 8 |
| ADD-1 | 7.1 | Feature 7 |
| ADD-2 | 7.2 | Feature 7 |

## 6. Notes for the next report

Add what was found, and the command that makes it again. Clear it after each stop. Never put a secret or a live address here.

The notes from Run 1 were cleared after Stop 1. They are in this file at commit `f3c48de`. What later tasks still need was moved into those tasks.

- **Real requests sent by mistake, 26 December 2026.** While checking Task 4.2a, a reviewer changed the address on a scratch copy and ran the tests. Up to 18 requests probably reached Open-Meteo directly from this Mac. They held only Denver, Cheyenne and a made-up secret. The project's own tests send nothing outside. Every later check runs with outside connections blocked.
- **Real place searches sent by mistake, 26 December 2026.** While measuring the checkpoint card in Task 4.5, a helper's throwaway script removed the browser tests' block on real requests. The test server passed them to the owner's running Django. Up to 48 place searches for "dall" and "chic" probably reached TomTom, out of 2,500 a month. They also count towards that Django's 100 place searches a day for this Mac. No routes, weather or map requests got out. The test server now passes nothing on (`preview` in `frontend/vite.config.ts`).
- **If Open-Meteo is down while 8 visitors search at once**, all 8 of the server's threads can wait for up to 50 seconds, and the health check can't answer. From Render's docs, not tested: it stops sending visitors after 15 seconds and restarts the app after 60. The 50-second limit from Task 4.2b avoids the restart, not the pause. See question 2 of Stop 2 in requirements.md.
- **Not tried yet:** an iPhone, and whether the map stays still when a phone's address bar hides.
- **Timing our own calculations (Task 4.0).** To see it, from the `backend` folder: `uv run --no-project --python .venv/bin/python --env-file ../.env.example python -m trips.tests.time_big_trip`. The Render numbers are estimates: the Mac time multiplied by X. **X is about 13.8** (5.6 s on Render, 0.405 s on the Mac), the same in 3 runs. So all three together must take under about 0.72 s on the Mac.

  | After | Checkpoints | Routes, Mac | Routes, Render estimate |
  |---|---|---|---|
  | Task 4.0 | 25 miles, 345 of them | 0.405 s | 5.6 s (measured) |
  | Task 4.0 | 10 miles, 857 of them | 0.368 s | 5.1 s |

  With the weather, from the same command (3 runs, the last one shown, X about 13.7):

  | After | Checkpoints | Routes, Mac | Weather, Mac | Both, Mac | Both, Render estimate |
  |---|---|---|---|---|---|
  | Task 4.3 | 25 miles, 345 of them | 0.410 s | 0.098 s | 0.508 s | 6.9 s |
  | Task 4.3 | 10 miles, 857 of them | 0.364 s | 0.259 s | 0.622 s | 8.5 s |
  | Feature 5 | 25 miles, 345 of them | 0.403 s | 0.097 s | 0.500 s | 6.9 s |
  | Feature 5 | 10 miles, 857 of them | 0.366 s | 0.275 s | 0.641 s | 8.9 s |

  The Feature 5 rows are the last of 3 runs, with the Mac also doing other work. Over the 3 runs the estimates were 6.9 to 7.1 s at 25 miles, and 8.9 to 9.2 s at 10 miles.

  About 80 to 85% of the weather's time is reading Open-Meteo's replies, about 0.024 s for each 100 places. That was before Task 6.1 made it faster.

  With the heatmap (610 grid points), from the same command. "Simple" is the first version of Task 6.1 and "faster" is the final one, which gives the same results. X stays at 13.8, from Task 4.0, because the routes it was measured with are now faster:

  | After | Checkpoints | Routes, Mac | Weather, Mac | Heatmap, Mac | All three, Mac | All three, Render estimate |
  |---|---|---|---|---|---|---|
  | Task 6.1, simple | 25 miles, 345 of them | 0.414 s | 0.098 s | 0.334 s | 0.847 s | 11.7 s |
  | Task 6.1, simple | 10 miles, 857 of them | 0.367 s | 0.261 s | 0.433 s | 1.061 s | 14.6 s |
  | Task 6.1, faster | 25 miles, 345 of them | 0.242 s | 0.075 s | 0.195 s | 0.512 s | 7.1 s |
  | Task 6.1, faster | 10 miles, 857 of them | 0.213 s | 0.206 s | 0.236 s | 0.655 s | 9.0 s |
  | Task 7.1 | 25 miles, 345 of them | 0.236 s | 0.075 s | 0.193 s | 0.504 s | 7.0 s |
  | Task 7.1 | 10 miles, 857 of them | 0.211 s | 0.206 s | 0.235 s | 0.652 s | 9.0 s |
  | Task 7.2 | 25 miles, 345 of them | 0.258 s | 0.076 s | 0.196 s | 0.530 s | 7.3 s |
  | Task 7.2 | 10 miles, 857 of them | 0.210 s | 0.205 s | 0.235 s | 0.650 s | 9.0 s |

  Each Task 6.1 row is a middle run, of 3 for the simple version and 6 for the faster one. The Task 7.1 rows are the last of 3 runs, and all 3 gave 7.0 s and 9.0 s. Just before that task the runs gave 7.0 to 7.6 s and 9.0 to 9.2 s. Its first version gave 9.2 to 9.6 s at 10 miles, so the levels are now turned into digits a faster way, with the same results. The Task 7.2 rows are the last of 3 runs, which gave 6.9 to 7.3 s and 9.0 to 9.2 s. Just before that task, 3 runs gave 6.9 to 7.0 s and 8.9 to 9.0 s. The faster version's estimates were 7.0 to 7.5 s at 25 miles. At 10 miles five were 9.0 to 9.1 s, and one was 9.9 s, when the Mac was probably busy. The review also had one run of 9.9 s in 3. So the room left at 10 miles is about 1 s on Render, or 0.07 s on the Mac. A trial of Feature 7's wind, rain and snow levels added about 0.01 s on the Mac.

  These times leave out reading TomTom's reply, which the log counts as waiting: about 0.06 s on the Mac, or 0.9 s on Render by estimate. With it, the 10-mile trip comes to about 9.9 to 10.7 s of real work on Render, by estimate.

- **Slider speed (Task 6.3).** Chrome on this Mac at a phone's size, the processor slowed 6 times, 1,500 squares and 1,799 circles. The graphics chip wasn't slowed, and no real phone was measured. Three runs each. "Slowest update" runs from the finger reaching an hour to the graphics finishing that picture:

  | Drag | Weather | Frames a second | Slowest update |
  |---|---|---|---|
  | 48 hours in 4 seconds | Moving storms | 60 | 0.061 to 0.066 s |
  | 48 hours in 4 seconds | Every shape changes each hour | 48 to 49 | 0.078 to 0.084 s |
  | 48 hours in 1 second | Moving storms | 57 | 0.137 to 0.196 s |
  | 48 hours in 1 second | Every shape changes each hour | 45 to 49 | 0.140 to 0.167 s |

  Q23's targets are 50 frames a second and 0.1 s. A normal drag over moving storms meets both. The very fast drag has a few updates over 0.1 s: 3 to 13 of about 114 to 162 a run, over both kinds of weather. Another way of measuring, before the thumb was fixed and without waiting for the graphics, gave 0.047 s at most with storms. Weather where every shape changes each hour isn't real. Task 8.3 measures this again.
- **Button speed (Task 7.1).** Measured like the slider, from the finger leaving the button to the graphics finishing. In 6 runs of 16 presses, half with moving storms and half with every shape changing, the middle press took 0.047 to 0.051 s. The first press was the slowest each time, at 0.076 to 0.086 s. Material UI's ripple had held that first press back to 0.13 to 0.17 s, so it is off for these buttons. Later reviews measured the first press at 0.060 to 0.099 s in quiet runs, depending on the weather and on how the trip was started, and up to 0.105 s while other tests were loading the Mac. The other presses took about 0.05 s. Dragging the slider is as fast as before the buttons, measured in turns on the old and new pages.
- **Slider speed with the truck (Task 7.2).** The old and new pages were measured in turns, 3 rounds each, with the processor slowed 6 times. In a normal drag over moving storms, the middle update took 0.051 to 0.054 s with the truck and 0.050 to 0.053 s without. The slowest took 0.067 s and 0.066 s, and both pages drew 58 to 60 frames a second. With every shape changing each hour, a normal drag's middle update took 0.067 to 0.069 s with the truck and 0.066 s without. In a very fast drag with every shape changing, the truck costs a little: 0.085 to 0.094 s against 0.077 to 0.088 s, and 20 to 35 of about 104 updates took over 0.1 s, against 3 to 22 of about 113. The review measured that drag at about 0.088 s before and 0.092 s now, the cost of one more element over a map that is being redrawn.
- **Speed of the longest trip (Task 8.3).** One run of `speed.spec.ts` on the built page, in headless Chrome on this Mac at 390 by 844 px and 3 times as sharp. The trip was made up: 3 routes, 843 checkpoints and 975 squares over moving storms, on a plain background with no map tiles. The processor was slowed: the same sums took 5 times as long. The graphics were real (Apple M2) and weren't slowed.

  | Movement | Frames a second | Slowest 5% of gaps | Longest gap |
  |---|---|---|---|
  | Panning, 5 seconds | 60.0 | 16.7 ms or more | 16.8 ms |
  | Pinch zooming, 5 seconds | 60.0 | 16.7 ms or more | 16.8 ms |
  | Slider, 48 hours in 4 seconds | 59.3 | 16.8 ms or more | 33.4 ms |

  The 47 heatmap updates took 0.050 s in the middle and 0.067 s at the slowest, from the touch to the first frame after the new colours were drawn. Both targets are met. These numbers can't show how a real phone's graphics do, or what real map tiles add.
- **A small screen limit.** With both the heatmap's and the background's errors showing, the longest cards cover their own circle in some low windows: 900 to 1199 px wide and 641 to about 700 px tall (less as it gets wider), or 1200 px wide and 591 to 648 px tall. For a trip longer than the slider, whose line takes 20 px, both ranges are 20 px higher. Everything can still be reached. With one error or none, no card does.
- **MapLibre leaves out line pieces under about a third of a pixel.** On a 320 px phone a made-up coast-to-coast trip lost its route lines. `tolerance: 0` in `mapLayers.ts` fixed it.

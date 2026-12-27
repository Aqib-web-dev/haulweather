# haulweather

Weather-aware truck routing. Enter a trip and a load, and haulweather compares the truck
routes, checks the weather you would meet along each one, and recommends the safest.

**Status:** the project is set up, and the app is being built. So far the page shows only its
heading and the back end answers a health check. The Cloudflare Worker is written.

## Setup

You need [uv](https://docs.astral.sh/uv/), [nvm](https://github.com/nvm-sh/nvm) and Google
Chrome, which the browser tests use. Run these in the main folder:

```bash
uv python install 3.14.10
nvm install
uv venv --python 3.14.10 backend/.venv
uv pip install --python backend/.venv -r backend/requirements-dev.txt
(cd frontend && npm install)
```

## Checks

Run these in the main folder, after `nvm use`:

```bash
uv run --no-project --python backend/.venv/bin/python --env-file .env.example python backend/manage.py test trips
backend/.venv/bin/ruff check backend
backend/.venv/bin/ruff format --check backend
(cd frontend && npm run typecheck && npm run lint && npm test && npm run build && npm run e2e)
(cd worker && node --test)
```

## Stack

- Front end: React, TypeScript, Material UI, Redux Toolkit (RTK Query)
- Map: MapLibre with the OpenFreeMap background
- Back end: Django REST Framework
- Hosting (planned): Render's free plan, with a small Cloudflare Worker for weather requests

## How routes are judged

- **Order:** routes are compared by Severe miles, then High miles, then average risk, then total time. This can mean a longer drive to avoid mild weather.
- **Average risk:** a longer route can win without avoiding any bad miles, because its extra Low miles pull its average down. The app says so when this happens, like "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs 1.6)".
- **Wind:** risk uses gusts, because gusts are what tip a trailer. Sustained wind is shown next to them.
- **Snow:** snow is measured as the depth of fallen snow. Light, fluffy snow can be deeper than the forecast suggests.
- **Rest:** arrival times add 10 hours off after every 11 hours of driving. This is an estimate that leaves out shorter breaks.
- **Weather while parked:** each checkpoint is scored for the hour the truck arrives. Bad weather during a 10-hour rest is not counted, so check the forecast where you plan to stop.
- **Traffic after a rest:** TomTom does not know about the rest stops, so its traffic after the first rest is for an earlier hour than the truck will really be there.
- **Fewer than 3 routes:** some trips, such as Chicago to Milwaukee, do not have 3 clearly different truck routes. The app then shows the ones it found and says why.

## Known limits

- **First visit:** it may take about a minute. The app is on Render's free plan, which sleeps after 15 minutes without visitors.
- **Heatmap on long trips:** the points are up to about 28 miles apart, so the heatmap is approximate and the app says so. In a Denver–Salt Lake City test, this spacing showed High or worse as Low or Moderate 56% of the time, against 29% for the closer spacing used on shorter trips.
- **Map background:** it comes from OpenFreeMap, a free service with no promise to stay up. If it fails, the routes and heatmap still show on a plain background.
- **Weather searches:** Weather comes from Open-Meteo's free plan, which allows 600 places a minute, 5,000 an hour and 10,000 a day. That is about 4 new Los Angeles-New York searches an hour (8 a day) with 10-mile checkpoints, or 14 an hour (28 a day) for Chicago-Nashville with 25-mile checkpoints. Repeating a recent search uses few or no new places. When a limit is reached, the app says the weather service is busy and when to try again. A paid plan would remove these limits.
- **Stretches without truck routing:** on some roads TomTom has no truck routing. It can mark them, but the app doesn't show them, so check your route before you drive.
- **Place search:** you can search for an address, city or ZIP code, but not a business name. TomTom's free plan allows 2,500 lookups a month, which is about 500 trips at 5 lookups each. If they run out, place search stops until the next month. TomTom's newer Places Search is the upgrade: it has more free lookups (10,000 suggestions and 5,000 place details a month), but needs a second request to get the position of the chosen place.

## Why there is a Cloudflare Worker

Open-Meteo limits how many forecasts each internet address can ask for. On Render, many
apps share the same addresses, so other apps could use up our share. Open-Meteo's terms
suggest Cloudflare Workers, because there it counts each Cloudflare user separately. The
Worker only passes our weather requests to Open-Meteo, and only accepts them from our back
end. In our test from Render, Open-Meteo refused all 300 places we asked for directly, and
the Worker got all 300. If the Worker fails, the app says the weather service is busy.
On your own computer, you can call Open-Meteo directly by changing one setting.

Its code is in [worker](worker/worker.js). To run its tests, use `node --test` in that folder.

## Docs

- [Requirements](docs/requirements.md): what the app must do and how each item is proven
- [Architecture](docs/architecture.md): how the app is put together and deployed
- [Design spec](docs/superpowers/specs/2026-12-25-weather-aware-truck-routing-design.md): how the app behaves

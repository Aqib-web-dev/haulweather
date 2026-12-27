# haulweather

Weather-aware truck routing. Enter a trip and a load, and haulweather compares up to 3 truck
routes, checks the weather you would meet along each one, and recommends the safest.

**Live app:** https://haulweather.onrender.com. The first visit can take about a minute, because
the free server sleeps when nobody is using it.

**Video walkthrough (7 minutes):** https://www.loom.com/share/187515c8051540efbe00f6b522c23ce6

![Three routes from Dallas to Chicago on a map with a weather heatmap. The app recommends the longest one, which avoids 125 No Travel miles.](docs/images/computer.png)

<details>
<summary>On a phone</summary>

<img src="docs/images/phone.png" width="390" alt="The same trip on a phone: the map, the heatmap buttons, the 48-hour slider and the legend.">

</details>

The trip and the storm in these pictures are made up. The app worked out everything else.

## What it does

- Finds up to 3 different truck routes for the trip and load.
- Checks the forecast every 10, 25 or 50 miles, for the hour the truck gets there.
- Gives each checkpoint a risk level from wind gusts, rain and snow. Strong gusts count for more with a heavy load.
- Recommends the safest route and says why. A route with any No Travel miles is ruled out.
- Shows a heatmap along the routes, with a slider for the next 48 hours.

## Run it on your computer

These steps are for macOS or Linux. You need [uv](https://docs.astral.sh/uv/) and
[nvm](https://github.com/nvm-sh/nvm). Google Chrome is only for the browser tests.

**1. Install.** In the main folder:

```bash
uv python install 3.14.10
nvm install
uv venv --python 3.14.10 backend/.venv
uv pip install --python backend/.venv -r backend/requirements-dev.txt
(cd frontend && npm install)
```

**2. Add your settings.** Copy the example file:

```bash
cp .env.example .env
```

Then open `.env` and change two lines. Leave the rest as they are.

- `TOMTOM_API_KEY`: your key from [TomTom](https://developer.tomtom.com). The free plan is enough.
- `WEATHER_URL`: `https://api.open-meteo.com/v1/forecast`, which needs no key.

**3. Start the back end:**

```bash
uv run --no-project --python backend/.venv/bin/python --env-file .env python backend/manage.py runserver
```

**4. Start the page,** in a second terminal, also in the main folder:

```bash
nvm use
(cd frontend && npm run dev)
```

**5. Open** http://localhost:5173 and plan a trip.

### Settings

| Name | What it is for | On your computer | Hosted |
|---|---|---|---|
| `TOMTOM_API_KEY` | Finds places and truck routes. Never sent to the browser | Your key | Your key |
| `WEATHER_URL` | Where weather requests go | `https://api.open-meteo.com/v1/forecast` | Your Worker's address, ending in `/v1/forecast` |
| `WORKER_SECRET` | Lets the back end use the Worker | Empty | The same value as on Cloudflare |
| `DJANGO_SECRET_KEY` | Django's own secret | Anything | A new random value |
| `DJANGO_DEBUG` | Shows detailed errors | `True` | `False` |
| `DJANGO_ALLOWED_HOSTS` | The addresses the app answers on | `localhost,127.0.0.1` | The app's own address |
| `NUM_PROXIES` | How many proxies sit in front, to tell visitors apart | `0` | `3` on Render |

To host it, follow [section 7 of the architecture](docs/architecture.md#7-hosting).

## Checks

Run these in the main folder, after `nvm use`. They need no key, and no test calls a real service.

```bash
# Back end: tests, then code style
uv run --no-project --python backend/.venv/bin/python --env-file .env.example python backend/manage.py test trips
backend/.venv/bin/ruff check backend
backend/.venv/bin/ruff format --check backend

# Page: types, code style, unit tests, build and browser tests
(cd frontend && npm run typecheck && npm run lint && npm test && npm run build && npm run e2e)

# Cloudflare Worker
(cd worker && node --test)
```

The browser tests use port 4173. One of them measures speed, so close heavy programs first.

## Stack

- Front end: React, TypeScript, Material UI, Redux Toolkit (RTK Query)
- Map: MapLibre with the OpenFreeMap background
- Back end: Django REST Framework
- Routes and place search: TomTom
- Weather: Open-Meteo
- Hosting: Render's free plan, with a small Cloudflare Worker for weather requests

## Where the code is

| Folder | What is in it |
|---|---|
| `backend/trips/services` | The rules: checkpoints, risk levels, the recommendation and the heatmap |
| `backend/trips/clients` | Requests to TomTom and Open-Meteo |
| `backend/trips/tests` | Back end tests |
| `frontend/src/features` | The form, the map, the heatmap and the results, with their tests |
| `frontend/e2e` | Browser tests |
| `worker` | The Cloudflare Worker and its tests |

## How routes are judged

- **Order:** routes are compared by Severe miles, then High miles, then average risk, then total time. This can mean a longer drive to avoid mild weather.
- **Average risk:** a longer route can win without avoiding any bad miles, because its extra Low miles pull its average down. The app says so when this happens, like "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs 1.6)". That was a real Dallas–Austin trip.
- **Wind:** risk uses gusts, because gusts are what tip a trailer. Sustained wind is shown next to them.
- **Snow:** snow is measured as the depth of fallen snow. Light, fluffy snow can be deeper than the forecast suggests.
- **Rest:** arrival times add 10 hours off after every 11 hours of driving. This is an estimate that leaves out shorter breaks.
- **Weather while parked:** each checkpoint is scored for the hour the truck arrives. Bad weather during a 10-hour rest is not counted, so check the forecast where you plan to stop.
- **Traffic after a rest:** TomTom does not know about the rest stops, so its traffic after the first rest is for an earlier hour than the truck will really be there.
- **Fewer than 3 routes:** some trips, such as Chicago to Milwaukee, do not have 3 clearly different truck routes. The app then shows the ones it found and says why.

## Known limits

- **First visit:** it may take about a minute. The app is on Render's free plan, which sleeps after 15 minutes without visitors. Saved forecasts and visitor limits start again after each sleep.
- **Heatmap on long trips:** the points are up to about 28 miles apart, so the heatmap is approximate and the app says so. In a Denver–Salt Lake City test, this spacing showed High or worse as Low or Moderate 56% of the time, against 29% for the closer spacing used on shorter trips. On a phone, a long trip's heatmap is a narrow strip until you zoom in.
- **Phones:** it was tried on an Android phone (Pixel 6a). No iPhone has been tried.
- **Map background:** it comes from OpenFreeMap, a free service with no promise to stay up. If it fails, the routes and heatmap still show on a plain background.
- **Weather searches:** weather comes from Open-Meteo's free plan, which allows 600 places a minute, 5,000 an hour and 10,000 a day, for all visitors together. When a limit is reached, the app waits or says when to try again. A paid plan would remove these limits. Repeating a recent search uses few or no new places. New searches need:

  | Trip | Checkpoints every | Places | New searches an hour | A day |
  |---|---|---|---|---|
  | Chicago–Nashville, 3 routes | 25 miles | 438 | 11 | 22 |
  | Los Angeles–New York, 2 routes | 10 miles | 1,010 | 4 | 9 |
  | Coast to coast, 3 routes far apart (made-up trip) | 10 miles | up to about 1,700 | 2 | 5 |

  The first two were counted on the live app on 27 December 2026. A trip that needs more than 600 places takes over a minute, and the page counts down.
- **Searches per visitor:** each visitor gets 100 place lookups, 40 route requests and 200 weather requests a day, so nobody can use up the free plans alone.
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

## Data credits

- **Weather:** [Weather data by Open-Meteo.com](https://open-meteo.com), under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We change it: rain and showers are
  added together, numbers are rounded, and the forecasts are turned into our own risk levels.
- **Routes and places:** ©TomTom.
- **Map:** OpenFreeMap © OpenMapTiles, data from
  [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Docs

- [Requirements](docs/requirements.md): what the app must do and how each item is proven
- [Architecture](docs/architecture.md): how the app is put together and deployed
- [Design spec](docs/superpowers/specs/2026-12-27-weather-aware-truck-routing-design.md): how the app behaves
- [Browser test cases](docs/browser-test-cases.md): what was tried by hand and what happened

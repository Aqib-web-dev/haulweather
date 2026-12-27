# Architecture

Date: 2026-12-26. Status: approved.

How haulweather is put together. The [design spec](superpowers/specs/2026-12-27-weather-aware-truck-routing-design.md)
says how it behaves, and [requirements.md](requirements.md) gives the reason for each
decision (the `Q` numbers).

## 1. The parts

```
Browser (React page)
   |-- map background ---------------> OpenFreeMap
   |
   |-- page files and /api --> Django on Render
                                 |-- places and routes --> TomTom
                                 |-- weather --> Cloudflare Worker --> Open-Meteo
```

- **Browser:** the form, map, slider and messages. It keeps the current trip in memory only,
  and what the driver typed in the tab's own storage, so a refresh doesn't empty the form (Q36).
  It works out no risk, times or totals (Q24, Q25).
- **Django:** all the calculations. It has no database. Forecasts and visitor limits live
  in memory and are lost when it sleeps (Q26, Q31).
- **Worker:** passes on weather requests and nothing else (Q31). Django names itself
  `weather-client` to it, because Cloudflare refuses Python's own name with a 403 (`error code: 1010`).

On the live app, the TomTom key exists only on Render. The Worker's secret exists on Render and Cloudflare.

## 2. Folders

```
backend/
  manage.py
  requirements.txt
  requirements-dev.txt, ruff.toml   Ruff and its settings, kept off Render
  config/                 settings.py, urls.py, wsgi.py
  trips/                  the only Django app
    apps.py, urls.py, views.py, serializers.py, replies.py, throttles.py
    clients/              tomtom.py, open_meteo.py (the only files that call outside services),
                          time_limit.py, web_requests.py
    services/             routes.py, checkpoints.py, time_zones.py, risk.py,
                          recommendation.py, heatmap.py
    tests/                test_risk.py, test_checkpoints.py and so on
frontend/
  index.html, package.json, vite.config.ts, tsconfig.json
  package-lock.json, eslint.config.js, playwright.config.ts
                          locked versions, ESLint and real-browser test settings
  e2e/                    the real-browser tests
  src/
    main.tsx
    app/                  App.tsx, store.ts, hooks.ts, theme.ts
    api/                  tripApi.ts (all RTK Query requests)
    common/               only things used by more than one feature
    features/
      trip/               tripSlice.ts, useTripSearch.ts, SearchProgress.tsx
      tripForm/           TripForm.tsx, PlaceField.tsx
      map/                MapArea.tsx, TripMap.tsx, CheckpointCard.tsx
      heatmap/            HeatmapButtons.tsx, HeatmapSlider.tsx, HeatmapLegend.tsx
      results/            Results.tsx, RecommendationCard.tsx, RouteSummary.tsx,
                          CheckpointList.tsx
docs/browser-test-cases.md  the browser test cases and their results
worker/                   worker.js, wrangler.toml, worker.test.js
build.sh                  builds the page and the back end on Render
.python-version           3.14.10
.nvmrc                    Node 26.15.1, read by both nvm and Render
```

Create a file only when a feature needs it, with no empty folders. The naming rules are in
[CLAUDE.md](../CLAUDE.md).

Small files may sit beside the listed ones, such as `features/map/nearestCheckpoint.ts`, to keep
`TripMap.tsx` readable and testable.

`config/`, `trips/` and the three folders inside `trips/` each need an empty `__init__.py`.
Without them, Django's test runner finds no tests.

`tripSlice.ts` holds the search number, selected route, open checkpoint, slider hour and
heatmap button.

**Back end files** in `trips/`. Only the files in `clients/` call outside services, so tests
replace just those. The files in `services/` don't use Django, so their tests are fast.

| File | What it does |
|---|---|
| `clients/tomtom.py` | Place search, routes, backup routes and the credit text. The only file that reads the TomTom key |
| `clients/open_meteo.py` | Fetches, saves and reuses forecasts, and counts them. The only file that reads the Worker's secret |
| `clients/time_limit.py` | Stops waiting for a request once its time is up. Calls no outside service itself |
| `clients/web_requests.py` | Opens an address without following redirects, and unzips replies. `tomtom.py` and `open_meteo.py` both use it |
| `services/routes.py` | Distances, simpler lines, and how different two routes are |
| `services/checkpoints.py` | Checkpoints, the piece of line each one covers, arrival times, rests and truck position |
| `services/time_zones.py` | The one time zone function, and turning typed times into UTC (Q29) |
| `services/risk.py` | Level from gusts, rain, snow and load. The route line and heatmap both use it |
| `services/recommendation.py` | Route totals, averages, the recommendation and its wording |
| `services/heatmap.py` | The grid points, and a level for each point, hour and button |
| `views.py`, `serializers.py`, `replies.py`, `throttles.py` | Check what the page sends, call the files above, build the replies, and apply the visitor limits |

## 3. Requests

| Address | Used for | Visitor limit a day |
|---|---|---|
| `GET /api/places` | Place matches | 100 |
| `POST /api/routes` | First routes | 40, shared with backups |
| `POST /api/routes/backups` | Backup routes, only if needed | shared |
| `POST /api/weather` | Checkpoint levels, summaries, recommendation | 200, shared with the heatmap |
| `POST /api/heatmap` | Heatmap levels | shared |
| `GET /api/health` | Says the server is up. Calls nothing else | none |

What each one sends and returns is in Q25. Errors come back as a short code and a message
in plain words, plus the field name for form errors. The page shows the message.

**One search:**

1. The page asks for routes. The reply also gives the departure time used, the hour the
   search started, and whether backups are needed.
2. If they are, the page asks for them and waits until they finish or fail.
3. The page asks for the weather, sending the search's start hour. The reply is one of:
   - **done**, with levels, summaries and the recommendation;
   - **waiting**, with the seconds to wait and whether Open-Meteo refused us; or
   - **busy**, with when to try again if we know.
4. On "waiting", the page counts down and asks again. **The page counts the refusals**: after
   3 waits, the next refusal shows the busy message. Planned waits on a long trip don't count.
   The server keeps nothing about the search.
5. When the weather is done, the page asks for the heatmap in the same way.

## 4. Weather

- Batches of up to 100 places go out one at a time. A lock makes sure two visitors'
  batches never overlap.
- One call for forecasts starts nothing new after 50 seconds. The reply then says to ask again
  in 1 second, and what was fetched stays saved.
- Before each batch, `open_meteo.py` checks its own count for the last minute, hour and day.
- Each forecast is saved under its place and the search's start hour, stored compactly.
- Each try has 20 seconds in total, however slowly the reply arrives. Running out of time is
  a failure.
- If a request fails, it is tried once more. If that fails too, the reply is "busy". The lock
  is always released, so other visitors can carry on.
  Forecasts already fetched stay saved, so Retry only asks for the rest.
- A forecast that arrives with missing readings makes that checkpoint Unknown, and so does
  a time past the end of the forecast (Q6). Neither offers Retry. The reply says when the
  trip runs past the forecast, so the page can suggest leaving earlier.
- The secret header is sent unless `WEATHER_URL` is Open-Meteo's own address. There is no
  fallback from one address to the other.

## 5. TomTom

- Routing requests stop after 60 seconds, counted from when we ask TomTom. The page itself
  waits longer, because a sleeping server takes about a minute to wake.
- The two backup requests go out together.
- Nothing from TomTom is saved or logged. The key is part of the web address TomTom needs,
  so errors are logged without the address or the error's own text. An unexpected error
  logs its kind, the file name and the line number.
- **Credit:** TomTom's terms say to get the text from its Copyrights API. We ask for it with
  each routes request (`/map/2/copyrights/caption.json`) and send it to the page. Until then, or if it fails, the page shows
  "©TomTom", which is what the API returned when we checked.

## 6. The page

- RTK Query handles every request. TomTom requests are never retried automatically.
- The map is one component that talks to MapLibre directly, loaded after the form.
- Moving the slider changes only the squares' and circles' colours and the marker's place.
- **Recommended route (Q32):** the weather reply names the checkpoint that is furthest from
  the other routes, and the "Recommended" tag sits there. The page draws the selected route
  last and at full width.
- **Checkpoint card and route summary on the map (Q35):** ordinary page elements over the map,
  filled from the replies we already have. They share their wording with the lists below, so
  the two can't disagree.

## 7. Hosting

- One Gunicorn process with 8 threads, on Render's free plan. More processes would
  each have their own forecasts and limits.
- Python and Node are pinned. `build.sh` stops the build if Node isn't the version in
  `.nvmrc`. Render follows that file today, but its docs don't promise it (Q34).
- WhiteNoise serves the built page. In a small test, code files were cached for good,
  `index.html` for 1 minute, and API replies were compressed. This needs
  `WHITENOISE_IMMUTABLE_FILE_TEST` set to match Vite's file names, and Django's
  `GZipMiddleware` for the replies.
- `NUM_PROXIES` is 3 on Render and 0 on your own computer.
- Automatic deploys are off. You deploy by hand, which saves build minutes.
- Build in a private repository, then publish a clean copy.

**Commands on Render.** The build command is `./build.sh`. The start command is:

```
cd backend && GUNICORN_CMD_ARGS= gunicorn config.wsgi --workers 1 --threads 8 --bind 0.0.0.0:$PORT
```

Keep the empty `GUNICORN_CMD_ARGS=`. Render
[sets it](https://render.com/docs/environment-variables) to turn the access log on, and that log
would record place texts.

**Settings**, all from environment variables:

| Name | On Render |
|---|---|
| `DJANGO_SECRET_KEY` | A new random value |
| `DJANGO_DEBUG` | `False` |
| `DJANGO_ALLOWED_HOSTS` | The app's own address |
| `TOMTOM_API_KEY` | Your key |
| `WEATHER_URL` | The Worker's address, ending in `/v1/forecast` |
| `WORKER_SECRET` | The same value as on Cloudflare |
| `NUM_PROXIES` | `3` |

**Early Render check: passed on 26 December 2026** (results in Q31). It checked TomTom from Render
before the weather was built. These are the steps, to set the service up again if needed. Never
share a secret in chat.

1. Check that the workspace's build pipeline settings still show "$0 monthly spend limit".
2. On Render, start a new **Web Service** called `haulweather` from the private repository.
   Choose the language **Python 3** and the **Free** plan, and enter the two commands above.
   Under Advanced, set the health check path to `/api/health`. Don't press **Deploy web
   service** yet, because it starts the first deploy.
3. Under Advanced, add all the settings above except `WEATHER_URL` and `WORKER_SECRET`. The
   app can't start without `DJANGO_SECRET_KEY`, and the visitor limits need `NUM_PROXIES`.
   The TomTom key goes only in Render's environment variables, never in the repository.
4. Press **Deploy web service**. Then open the service's Settings page and set Auto-Deploy to
   **Off**, if you couldn't on the form. When the deploy finishes, check that the build log
   shows Python 3.14.10 and Node 26.15.1. If the build stops with "Stopped: this is Node …",
   or Node says "(default)", Render ignored `.nvmrc`: add a `NODE_VERSION` setting of
   `26.15.1` and choose **Save, rebuild, and deploy**. If it is still ignored, stop and decide
   what to do.
5. On the live link, do one place search, then plan Los Angeles–New York. The server log gives
   two times for it, waiting for TomTom and our own calculations, and nothing about the trip.
   **If either request fails, or our calculations take over 10 seconds, stop and decide what
   to do.**

The visitor limits must already work in this version, because anyone could use up the
TomTom allowance.

**Full deploy, once the weather works.** The second weather test passed on 26 December 2026
(Q31). Keep the test app, the test repository and the current Worker secret until this deploy.

6. In the `worker` folder, run `npx wrangler deploy`. It prints the Worker's address. On
   Render, set `WEATHER_URL` to that address with `/v1/forecast` at the end, and leave the
   `WORKER_SECRET` box open and empty.
7. Run this as one block, with the Worker's address filled in. It makes a new secret, sends it
   to Cloudflare, tests it, and copies it at the very end. Copying anything in between would
   replace it. It should print `with secret: 200`.

   ```
   {
   W=https://your-worker.your-name.workers.dev
   S=$(openssl rand -hex 32)
   printf %s "$S" | npx wrangler secret put WORKER_SECRET
   sleep 15
   curl -s -o /dev/null -w 'with secret: %{http_code}\n' -H "X-Worker-Secret: $S" \
     "$W/v1/forecast?latitude=40&longitude=-75&hourly=rain"
   printf %s "$S" | pbcopy
   }
   ```

8. Paste it into `WORKER_SECRET` on Render straight away, then choose **Save and deploy**.
9. Check that the Worker refuses a request without the secret, then plan a real trip.
10. Repeat the visitor limit check, and time the weather and heatmap calculations for Los
    Angeles–New York. If they take over 10 seconds, stop and decide what to do.
11. Delete the test service and test repository. Keep the Worker.

If the secret ever leaks, repeat steps 6 to 8.

## 8. Testing

- **Back end:** Django's own test runner, with made-up TomTom replies and recorded
  Open-Meteo replies. No test calls a real service.
- **Worker:** Node's own test runner, so it needs no package. Run `node --test` in `worker/`.
  All four tests pass.
- **Page:** Vitest, React Testing Library and jsdom with made-up replies. Then Playwright, in
  a real browser, for the map, phone-size screenshots and speed.

Vite builds the page. None of these tools reach the driver's phone (Q34). `tomtom.py` and
`open_meteo.py` use Python's built-in web tools, so they need no package.

The full list is in section 13 of the design spec.

## 9. Before building the weather

- The Worker's files are already in `worker/`. Never add `.dev.vars`, which Git ignores. Keep
  the name `weather-worker` in `wrangler.toml`, so a deploy updates the existing Worker
  instead of making a second one.
- Do the early Render check in section 7 as soon as place search and routes work.
- Set up the automatic code checks with the first code. Both are development tools only (Q34).
  - **Ruff** checks the Python. Turn on its naming rules (`N`), because it doesn't check
    names by default.
  - **ESLint** checks the TypeScript, using `typescript-eslint`. Keep TypeScript at 6.0.3,
    because `typescript-eslint` doesn't support version 7.

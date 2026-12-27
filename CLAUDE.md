# haulweather: weather-aware truck routing

A web app for truck drivers. It compares up to 3 routes for a trip and load, scores
the weather at checkpoints along each one, recommends the safest, and shows it all
on a map with a forecast heatmap.

## Source of truth

- `docs/assignment.md`: the assignment, word for word. Local only and
  gitignored, as is `docs/assignment.pdf`. Never commit or publish either.
- `docs/requirements.md`: requirement IDs, how we prove each one, and the
  decisions. If something is not decided, do not guess. Ask.
- [Design spec](docs/superpowers/specs/2026-12-27-weather-aware-truck-routing-design.md):
  how the app behaves.
- `docs/architecture.md`: how the app is put together and deployed.

If anything conflicts with the assignment, the assignment wins.

## Stack

- Front end: React, TypeScript, Material UI, Redux Toolkit (RTK Query)
- Back end: Django REST Framework

- Routing: TomTom
- Weather: Open-Meteo
- Place search: TomTom Fuzzy Search
- Map: MapLibre (`maplibre-gl`, no React wrapper) with OpenFreeMap

- Hosting: Render's free plan (Gunicorn, WhiteNoise), with a Cloudflare Worker
  (`worker/`) for weather requests. On Render, never call Open-Meteo directly (Q31).
- Development tools: Vite, Vitest, React Testing Library, jsdom, Playwright,
  Ruff, ESLint with `typescript-eslint` (Q34)
- Versions: Node 26.15.1, Python 3.14.10 and TypeScript 6.0.3, all pinned (Q34)

## Naming

- Python follows PEP 8: `snake_case` files, functions and variables, `PascalCase`
  classes, `UPPER_CASE` constants.
- React component files and components: `PascalCase`, like `RouteSummary.tsx`.
- Hooks: `useSomething.ts`. The one exception is `app/hooks.ts`, which holds the
  two typed Redux hooks. Other TypeScript files, functions and variables:
  `camelCase`. Types: `PascalCase`, with no "I" prefix.
- Tests: `test_risk.py` in the back end. `RouteSummary.test.tsx` next to its
  component in the front end.
- API addresses: lowercase nouns. JSON fields: `snake_case` in both Django and
  TypeScript, so nothing needs converting.
- Put units in names where they matter: `distance_miles`, `gust_mph`, `load_lb`.
- Use full, clear words. No vague files like `utils.py` or `helpers.ts`.

## Rules

- Follow the assignment. Do not add features it does not ask for, except the
  approved additions in `docs/requirements.md`.
- Mobile responsive, designed phone first.
- Test first. Unit tests for all logic.
- Keep code simple. Ask before adding a dependency.
- Never read or commit secrets. This includes opening `.env` through a script
  or shell command. Use `.env.example` to see which variables exist.
- Never say something works without running it and showing the result.
- Tick a requirement only after running its proof.

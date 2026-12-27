# Weather-Aware Truck Routing: design

Last updated: 2026-12-27. Status: approved.

This says how the app behaves. [architecture.md](../../architecture.md) says how it is put
together.
IDs such as RT-1 and Q8 refer to [requirements.md](../../requirements.md), which
also gives the reason for each decision.

## 1. Purpose and scope

A truck driver enters a trip. The app compares up to 3 truck routes, scores the
weather the truck will meet on each, recommends one, and shows it all on a map
with a forecast heatmap. It is designed for phones first.

Two of our own additions are part of the build, after the assignment's own
requirements: the heatmap condition buttons (ADD-1) and the truck marker (ADD-2).
Any other extra needs approval.

Not included: accounts, saved trips, turn-by-turn directions, and searching for a
better departure time.

## 2. Planning a trip (IN-1 to IN-3)

| Input | Rule |
|---|---|
| Origin and destination | Picked from a list of matches, never a whole state, county or country. In the lower 48 states or Washington DC, and not the same place. |
| Departure | Origin's local time. From now to 10 days ahead. Up to 1 hour ago counts as now, and anything earlier is rejected. A time skipped when the clocks change is rejected. A time that happens twice means the first one. |
| Load weight | Cargo only, 0 to 50,000 lb, whole pounds. A comma is fine, like "12,000". |
| Checkpoint interval | 10, 25 or 50 miles. Starts on 25. |

The place box hint says "Address, city or ZIP". Business names are not searched. The list
shows up to 5 matches, picked after removing places we don't allow and repeats. Two
matches with the same text show once if they are within 5 miles of each other. If they are
further apart, both show with their county.

Errors appear next to the field and say how to fix it.

## 3. Routes (RT-1)

**Every TomTom request** uses:

- One standard truck: 13'6" high, 8'6" wide, 70 ft long, 80,000 lb.
- The same departure time. Choose it once, when the search starts: the driver's time,
  or now if that has passed. Then all the routes start together.
- Border avoidance, and a list of the countries on the route.
- Distance and travel time along the route, not just the totals.

**Choosing the routes:**

1. Ask for the fastest route and 2 alternatives.
2. Drop any route with miles in Canada or Mexico. Keep all the others, even long
   detours, and show their extra time.
3. If none are left, stop and say there is no truck route that stays in the US.
4. If 1 or 2 are left, make one try on each side: a route through a circle off to
   that side of the trip.
   - Its centre is 12% of the straight-line trip length out from the midpoint, at a
     right angle to the trip.
   - Its radius is 4% of that length, but never under 2 km or over 135 km.
5. Check the created routes, faster one first, and stop at 3. Keep one only if:
   - it stays in the US;
   - it is at least 20% different from every route already kept; and
   - its driving time is no more than 50% or 6 hours longer than the fastest kept
     TomTom route, whichever is less.
6. If there are still fewer than 3, show what we have and say why.

A mile counts as different when it is more than half a mile from the other route. This
check may use the simplified lines, which stay within 100 m of the full ones.

## 4. Checkpoints and arrival times (WX-1, WX-2)

- Checkpoints sit at the start, at every interval, and at the destination.
  A 90-mile route at 25 miles has them at 0, 25, 50, 75 and 90.
- Driving time to a checkpoint comes from TomTom's own times along the route.
  Never use one average speed for the whole trip.
- TomTom gives a time only at some points, up to 69.5 miles apart in our test. For a
  checkpoint or rest between two of them, fill in the time in a straight line by
  distance along the route points.
- Add 10 hours off after every 11 hours of driving. A checkpoint or destination
  reached at exactly 11 hours comes before the rest.

| Driving | Rest added | Total |
|---|---|---|
| 10.9 h | 0 h | 10.9 h |
| 11 h | 0 h | 11 h |
| 11.1 h | 10 h | 21.1 h |
| 41.4 h | 30 h | 71.4 h |

- Keep the place and start time of each rest as well as the arrival times. The place
  is where the driving time reaches 11 hours, then 22 and so on. The marker needs
  both (section 10).
- Show both parts, like "41 h driving + 30 h rest", and say it is an estimate that
  leaves out shorter breaks.
- Show each arrival in the checkpoint's local time with the day and the zone, plus hours
  after departure: "Mon 5:10 PM CST, 8 h after departure".

## 5. Weather (WX-3)

- Source: Open-Meteo hourly forecasts.
- Use the first forecast hour at or after the arrival time. 2:20 uses 3:00, and
  exactly 3:00 uses 3:00. The 3:00 values cover the hour before it.
- Wind is the gust speed. Show sustained wind next to it.
- Rain is rain plus showers, rounded to 3 decimals. Snow is never added to it.
- Snow is the depth of fallen snow in inches.
- Weather still being fetched is not missing. Never score from part of it.
- If a request fails, retry once. If it fails again, show the weather-busy message and
  score nothing. Retry asks only for the places we don't have yet.
- Readings missing from a reply that did arrive, or past the end of the forecast, are
  missing. There is no Retry for these, because forecasts are saved for 2 hours and would
  have the same gaps.

## 6. Risk at a checkpoint (RISK-1 to RISK-6)

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Gusts, mph | under 25 | 25 to under 35 | 35 to under 45 | 45 to under 55 | 55 or more |
| Rain, in/hr | under 0.10 | 0.10 to under 0.25 | 0.25 to under 0.50 | 0.50 to 1.00 | over 1.00 |
| Snow, in/hr | under 0.5 | 0.5 to under 1.0 | 1.0 to under 2.0 | 2.0 to 3.0 | over 3.0 |

1. Give gusts, rain and snow a level each. Do not round gusts.
2. Apply the load rules to the gust level:
   - 45 to under 55 mph with more than 30,000 lb is No Travel.
   - 35 to under 45 mph with more than 40,000 lb is Severe.
3. The checkpoint takes the worst of the three.
4. If any reading is missing, the checkpoint is Unknown, unless a reading we have
   is already No Travel.

Show the reason with the level:

- Name every condition that has the worst level, in the order gusts, rain, snow: "Severe:
  46 mph gusts, 0.60 in/hr rain".
- Mention the load only when a load rule raised the level: "Severe: 40 mph gusts with a
  45,000 lb load", but "No Travel: 56 mph gusts" with the same load.
- Low shows just "Low".
- Unknown names what is missing: "Unknown: no wind forecast".
- Gusts have one decimal, with ".0" dropped. Rain and snow have 2 decimals, or 3 when needed,
  so the number never seems to disagree with the level: "High: 0.499 in/hr rain".

## 7. From checkpoints to route totals

- Each checkpoint covers halfway to each neighbour. The first and last cover only
  the half on their side. The miles add up to the route's length.
- The route line is coloured the same way, so the map matches the totals.
- Average risk is weighted by miles: Low 1, Moderate 2, High 3, Severe 4,
  Unknown 4, No Travel 5.
- Show miles as whole numbers, and "<1" for anything above 0 and under 1.
- Show average risk to one decimal, always with words: "Average risk 1.5 of 5,
  between Low and Moderate", or "2.0 of 5, Moderate".
- If more than 25% of the miles are unknown, using exact miles, show "Not enough
  weather data" instead of an average.
- At 25% or less, show the average and how many unknown miles are in it: "Average
  risk 1.4 of 5, between Low and Moderate. 40 unknown miles counted as Severe".

## 8. Recommendation (REC-1 to REC-4)

**Ruled out**, using exact miles:

- any No Travel miles, even 0.3; or
- more than 25% unknown miles.

**Ranking the rest.** A later rule counts only when all earlier ones tie:

1. Fewest Severe miles, with Unknown miles added.
2. Fewest High miles.
3. Lowest average risk, to one decimal.
4. Shortest total time, including rest.

Miles compare in the order we show them: 0, then "<1", then 1, 2, 3 and so on.
The summary shows Severe and Unknown miles separately.

**What the driver reads:**

- If the recommended route is the fastest, say so.
- Otherwise show the trade-off against the fastest route by total time: "1.5 hours
  longer than the fastest route, avoids 10 Moderate miles".
  - Name the worst level where the recommended route has fewer miles. Only No Travel,
    Severe, High and Moderate can be named, never Low.
  - Use the rounded miles we show on screen, so it never says "avoids 0 miles". If
    either count is "<1", show both counts: "0 No Travel miles, the fastest route has
    <1".
  - If the recommended route has more miles at a worse level than the one named, say
    that too: "avoids 8 High miles, but has 5 more Severe miles".
  - If the fastest route has more unknown miles, say that too: "The fastest route has
    10 more miles with no weather data, which count as Severe".
  - If the fastest route was ruled out for missing weather, say that instead: "1.5
    hours longer than the fastest route, which was ruled out because weather is
    missing for 90 of its 310 miles". If it also has No Travel miles, name those.
  - If no bad miles are avoided and unknown miles are not the reason, say so and give
    both averages: "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs
    1.6)". If it has more Moderate miles, say "10 more Moderate miles". If neither
    route has any, name the worst level they share.
- Whenever the recommended route has unknown miles, say so next to the recommendation,
  even when it is also the fastest: "Weather is missing for 25 miles of this route".
- If every route has No Travel miles, say "No safe route for this departure time".
  If none qualify for mixed reasons, say "No route can be recommended". Either way,
  give the reason for each route and suggest trying another departure time.

Ruled-out routes are still listed, after the others, fewest No Travel miles first.

## 9. Screen and map (MAP-1 to MAP-3)

- **Phone order:** form, recommendation, map with its controls, full route summaries,
  checkpoints. On a wide screen the map sits beside the rest.
- The map shows every route, with the recommended one clear. It is selected first,
  or the first in the list if none is recommended. Tapping a route selects it.
- **Moving the map:** on a phone or tablet, one finger scrolls the page and two fingers move
  the map. One finger alone shows "Use two fingers to move the map". On a laptop, the mouse
  drags the map and the wheel zooms it.
- **Recommended tag:** a small "Recommended" tag sits on that route where it is furthest
  from the others, or at its middle if it is the only route. It stays there when another
  route is selected. There is no tag when no route is recommended.
- **Selected route:** drawn on top of the others at full width. The others are thinner.
- **On the map, for a checkpoint:** tapping it opens a small card there with its level, cause
  and arrival time, like "Severe: 40 mph gusts with a 45,000 lb load" and "Mon 5:10 PM CST,
  8 h after departure".
  - A tap within 22 px opens the nearest checkpoint, so it works with a thumb on long trips.
    If two are equally near, the selected route's one opens. A difference of up to 1 px counts
    as equally near, because a finger can't tell those apart.
  - If the checkpoint is on another route, that route is selected too.
  - Before the weather is ready it shows the arrival time and "Checking weather".
  - It closes with its own button, a tap elsewhere, choosing another route or a new search.
    The slider does not change it, because it shows the risk on arrival.
- **On the map, for the selected route:** a short summary is always visible, like "71.4 h
  total, 2,790 miles, average risk 1.5 of 5, between Low and Moderate". It uses the same
  numbers and words as the full summary, including "Checking weather" and "Not enough weather
  data". It never covers the legend or controls.
- **Full route summary, below the map:** miles, driving and rest time, extra time over the fastest,
  miles at each level, unknown miles, and average risk or "Not enough weather data"
  (section 7).
- **Full checkpoint list, below the map:** level and cause, arrival time, gusts, sustained wind,
  rain and snow.
- Every level has a word as well as a colour. Unknown is a grey clearly darker than the
  map's own. The colours are in Q30 and work for colour-blind drivers.
- **Drawing order:** background, heatmap squares, checkpoint circles, roads, routes,
  place names, "Recommended" tag, truck marker.
- The route line has a dark outline with a thin light edge around it, and gets thinner
  when zoomed out, so it does not hide the heatmap.
- The form appears first. The map code loads separately.
- The TomTom and Open-Meteo credits are always visible under the map.

## 10. Heatmap, slider and truck marker (HEAT-1, HEAT-2, ADD-1, ADD-2)

- The heatmap covers 25 miles on each side of all the routes. Long trips use more
  widely spaced points, and then the screen says "The heatmap is approximate on long
  trips. Zoom in for more detail."
- Grid points are solid squares and checkpoints are solid circles on top, never wider
  than one square.
- It uses the same risk code and colours as the route line, including the load
  rules, and has a clear legend.
- **Slider:** hour 0 is departure and hour 48 is the end, in 1-hour steps. It shows
  the day and time in the origin's zone, plus hours after departure.
- The heatmap and marker use the same slider time, and the heatmap follows the
  forecast hour rule in section 5. Leaving at 2:20, step 0 reads "2:20 PM", uses
  the 3:00 forecast, and puts the marker at the start.
- Two labels stay visible: "Weather at 2:20 PM" for the heatmap and "Risk when you
  arrive" for the route line.
- **Marker:** it moves along the selected route using the arrival times and rests we
  already have. It waits at the start before departure and stays at the destination
  after arrival. If the trip runs past hour 48, say "Arrives after the 48-hour
  forecast shown".
- **Marker during a rest:** hold it at the rest's own place for the full 10 hours.
  Arrival times alone are not enough: when a rest falls between two checkpoints, the
  marker would creep forward. In a test that put it up to 19 miles off with 25-mile
  checkpoints and 41 miles off with 50-mile ones.
- **Buttons:** Overall, Wind, Rain and Snow, in one row that fits a phone. It opens
  on Overall. Wind includes the load rules. With wind missing and Low rain, Overall
  and Wind show Unknown and Rain shows Low.
- Moving the slider or switching buttons makes no network calls. The checkpoint circles
  follow both, as part of the heatmap. The route line, checkpoint card, lists and
  recommendation never change.

## 11. Loading states (PROJ-4)

- The Plan button reads "Planning…" and cannot be pressed twice. Cancel appears.
- Show the real step: Finding truck routes, Looking for another route (only if
  needed), Checking the weather. Do not show a made-up percentage.
- The weather starts only after the search for another route has finished or failed.
- After 10 seconds, add "Long trips can take 30 seconds or more".
- Show routes in grey as soon as we have them, marked "Checking weather". Show no
  recommendation until every route is scored.
- If the weather limit means waiting, count down: "Getting the rest of the weather in 40
  seconds". Then carry on without the driver doing anything. Show no levels until all of
  the weather has arrived.
- The heatmap starts after the checkpoint weather is finished, with its own message. Its controls stay off until then,
  but the results can be used.
- A new search clears the old results.
- Before the first search, the map area says what to enter.

## 12. Error states (PROJ-4)

| What happened | What the driver sees | What they can do |
|---|---|---|
| Place not found | "No match for 'qzxvkj wqpz'" | Edit the text |
| Departure time skipped by a clock change | "2:30 AM doesn't exist on March 14, because the clocks go forward" | Pick another time |
| Place search down | "Can't search places right now" | Retry |
| No truck route | "No truck route between these places" | Change a place |
| Every route leaves the US | "No truck route that stays in the US" | Change a place |
| Daily limit for one visitor reached | "You've reached today's limit", and when to try again | Try later |
| Routing down or over 60 seconds | "Couldn't get routes" | Retry |
| Fewer than 3 routes | "Only 2 distinct routes found", or 1, and why | Carry on |
| Some weather missing | "Weather missing for 40 of 310 miles", grey on the map | Carry on |
| All weather missing | Routes marked "Not enough weather data", with no recommendation | Carry on |
| Weather limit still reached after 3 waits, or used up for the hour or day, or the Worker failed | "The weather service is busy", and when to try again if we know. Routes still show, with no recommendation | Retry later |
| Heatmap failed | Message on the map, results still work | Retry the heatmap |
| Map background failed or took over 10 seconds | "Map background failed" on a plain background. Routes, heatmap and credits still show | Retry |
| The browser can't draw the map (no WebGL2) | "Your browser can't draw the map. The routes are still listed on this page." | Carry on |
| No internet | "You're offline" | Retry once back online |
| Anything unexpected | "Something went wrong on our side" | Retry |

- The two "weather missing" rows are only for gaps in a reply and times past the forecast.
  If the trip runs past the forecast, add "The forecast doesn't reach the end of this trip.
  Try leaving earlier." A failed request shows the busy message instead.
- If a backup request fails, carry on with the routes we have and say so.
- Never retry a TomTom request automatically. The driver chooses to try again.
- A retry repeats only the part that failed. The form keeps what the driver typed.
  It is filled in again after a refresh too (Q36).
- Messages use plain words with no error codes, sit next to the problem, and are
  read out by screen readers.

## 13. Testing (PROJ-2, EVAL-1)

Unit tests are written first. Made-up replies in TomTom's format stand in for TomTom,
because its terms do not allow storing real ones. They copy the awkward parts we saw:
long gaps between times, a route with miles in Canada, and fewer than 3 routes.
Recorded replies stand in for Open-Meteo.

- **Places:** whole states, counties and countries are left out. Every lower 48 state code
  and DC is allowed. Alaska, Hawaii, Puerto Rico and a missing code are not.
  When TomTom's first results are not allowed or repeated, the list still has 5 matches if
  enough good ones follow. Two places with the same text show once when they are close
  together, and both with their county when they are far apart. A failed search is sent
  once, and again only when the driver retries or types.
- **Time zones and clock changes:** the right zone for places in each US zone, and an error
  when the coordinates are swapped, for both Denver and Miami. The typed time becomes the
  right UTC time. 2:30 AM on 14 March 2027 is rejected in Dallas but not in Phoenix.
  1:30 AM on 7 November 2027 uses the first one. A rest across a clock change ends at the
  right local time.
- **Routes:** every request carries the departure time and border avoidance. A route
  through Canada is dropped. The 20%, 50% and 6-hour limits hold at their edges. The
  backup circle's centre and radius, including the 2 km and 135 km limits. A backup
  route through Canada is dropped too. A departure time that has passed when the search
  starts becomes now, and every request in a search, including the backups, sends the
  same time even if it passes partway through.
- **Arrival times:** a route with a slow part and a fast part. A checkpoint inside a
  long gap between two TomTom times. Trips just under,
  exactly at and just over 11 hours. The place and start time of each rest.
- **Forecast hour:** arriving at 2:20 uses 3:00, and exactly 3:00 uses 3:00. A
  checkpoint in a different time zone from the origin uses the right hour. The
  forecast values differ from hour to hour, so rounding down fails the test.
- **Saved forecasts:** 1,151 can be saved and all read back, and they last 2 hours.
  Changing the departure day makes no new weather calls. 16 days are always
  fetched.
- **Weather limits:** a partly fetched batch gives no levels, average or recommendation,
  and the heatmap does not start. When the service says a limit is hit, the app waits and
  retries, and after 3 waits it says the service is busy. The page asks again after the
  wait the server sent, and stops when the weather is complete, failed or cancelled.
- **Looking for another route:** the routes reply says if it is needed and gives the
  departure time used. The second request sends TomTom that same time, even if it has now
  passed. Its reply has the full new list of heatmap points, including when a new route
  changes the spacing. The weather waits for it to finish or fail, and a failure keeps the
  first routes and says so. TomTom requests are never retried automatically.
- **Risk:** both sides of every boundary, both load rules, and 0.01 rain plus 0.09
  showers is Moderate. Missing readings, alone and with a No Travel reading.
- **Totals:** miles add up to the route's length. With all weather missing, or just
  over 25%, the average reads "Not enough weather data". At exactly 25% it shows the
  average and the unknown miles counted as Severe.
- **Recommendation:** each rule with the earlier ones tied. 0 beats 0.3, and 0.3
  beats 1. 0.3 No Travel miles rules a route out. Exactly 25% unknown is allowed and
  just over is not.
- **Recommendation message**, one test each:
  - the recommended route is the fastest;
  - it uses the rounded miles, including a "<1" count;
  - only Low miles differ, and Low is not named;
  - the fastest route was ruled out for missing weather, and again with No Travel miles
    as well;
  - the recommended route has more miles at a worse level than the one named;
  - the fastest route has more unknown miles;
  - the recommended route has unknown miles and is not the fastest: 0 Severe and 25
    unknown against 50 Severe and 0 unknown gives both "avoids 50 Severe miles" and
    "Weather is missing for 25 miles of this route";
  - the recommended route has unknown miles and is also the fastest;
  - no bad miles are avoided, with the same Moderate miles and with more.
- **Marker:** before departure, partway and after arrival. During a rest that falls
  between two checkpoints, it is at the same place at the start, middle and end.
- **Slider and buttons:** no network calls, and the recommendation and route colours
  do not change.
- **Map:** the drawing order, with routes under the place names. No checkpoint circle is
  wider than a grid square, at every interval on both grids. With the background blocked,
  the routes and heatmap are still drawn, the message shows and Retry works. The TomTom
  and Open-Meteo credits show on both backgrounds.
- **Recommended tag:** it is where the route is furthest from the others, and at the middle
  of a single route. It stays when another route is selected, and is not there when nothing
  is recommended. The selected route is drawn last and is wider than the others.
- **Checkpoint card on the map:** it shows the level, cause and arrival time in the same words
  as the list. A near miss opens the nearest checkpoint, and an equal distance opens the
  selected route's. A checkpoint on another route selects that route. Before the weather is
  ready it says "Checking weather". It closes in each of the four ways, and the slider does not
  change it.
- **Summary on the map:** it matches the selected route's full summary, and changes when
  another route is selected. It reads "Checking weather" and "Not enough weather data" at the
  right times.
- **Missing weather:** with some or all of it missing there is no Retry. Leaving earlier is
  suggested when the trip runs past the forecast, and not for a gap in a reply.
- **Weather Worker:** a missing or wrong secret, any other address, and anything but GET are
  refused with nothing sent on. The secret is never sent on, and the reply comes back unread.
- **Weather address:** changing the setting switches between the Worker and Open-Meteo. The
  secret goes only to the Worker, and the TomTom key is in neither request. When the Worker
  fails, no request goes to Open-Meteo directly, and the page shows the weather-busy message.
- **Visitor limits:** two visitors get separate limits. A faked X-Forwarded-For header
  does not get around them.
- **Feedback:** every loading, empty, partial and error state.

Then check real trips in the running app, at 375 px and 1280 px, with 3 routes. While panning,
pinch zooming and dragging the slider, the map must hold at least 50 frames a second and the heatmap must update
within 0.1 seconds, with the browser slowed to act like a mid-range phone. Then repeat it on a real phone.
Take phone-size screenshots of Los Angeles–New York and Denver–Salt Lake City to check the
line width, outline and colours, also through a colour-blindness simulator.

## 14. Known limits (explained in the README)

- Weather while the truck is parked for rest is not scored.
- Rest is an estimate and leaves out shorter breaks.
- Following the fixed order can mean a longer drive to avoid mild weather.
- A longer route can win without avoiding any bad miles, because extra Low miles pull
  its average risk down. On Dallas–Austin, a route 1.6 hours longer won with the same
  112 Moderate miles, averaging 1.4 instead of 1.6. We keep the assignment's order,
  and the message says when this happens.
- Light, fluffy snow can be deeper than the forecast suggests.
- On long trips the heatmap points are further apart, so it is approximate. On a phone it
  is a narrow strip until the driver zooms in.
- The map background is a free service with no promise to stay up. Without it, the routes
  and heatmap still show.
- Weather comes from Open-Meteo's free plan, so only a few new long searches fit in an
  hour. The README gives the numbers.
- Some trips do not have 3 clearly different truck routes.
- The free host sleeps after 15 minutes without visitors, so the first visit may take about
  a minute. Saved forecasts and visitor limits start again after each sleep.
- TomTom does not know about our rest stops, so its traffic after the first rest is
  for an earlier hour than the truck will really be there.

## 15. What we tested

All of this was run against the real TomTom service, from a Mac. The early Render check in
[architecture.md](../../architecture.md) tries it from Render.

- **Number of routes:** 3 truck routes on 4 of 6 trips and 2 on the others. The number
  can change: Los Angeles–New York gave 2 the first time and 3 very different ones
  later. So the backup rule stays, even for trips that gave 3 before.
- **Backup routes:** with the settings in section 3, a created third route for Los
  Angeles–New York, but none for Chicago–Milwaukee. Going out 20% instead of 12% did
  not help there.
- **Borders, first request:** on Detroit–Buffalo, avoiding borders kept all 3 routes in
  the US.
- **Borders, backups:** avoiding borders is not enough. One Detroit–Buffalo backup still
  went 220 miles through Canada, because its circle is in Ontario. The rule that drops
  routes leaving the US must run on backups too.
- **Travel times along the route:** included for every route, first requests and backups,
  and they match the totals. The gaps between them were up to 69.5 miles, so section 4
  says how to fill them.
- **Departure time:** a time up to 10 days ahead is accepted and used. Dallas–Austin took
  2.74 hours at 3 AM and 2.89 at 5 PM.
- **Departure time already passed:** accepted up to 30 minutes late, the most we tried,
  so one time can be used for the whole search.
- **Size and speed:** Los Angeles–New York with 3 routes took 14.4 seconds and was 5.1 MB,
  with about 115,000 route points. Two requests at the same time were accepted.

- **Place search:** 8 texts, including typos and half-typed words. Fuzzy Search had the
  right place in its top 5 for all 8, and Geocoding for 4. Nonsense text found nothing in
  either, and "Washington DC" came back with the state code DC.

## 16. What is still open

Nothing. The second weather test on Render passed on 26 December 2026. The results are in
Q31 in [requirements.md](../../requirements.md).

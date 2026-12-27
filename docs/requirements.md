# Requirements

Tick an item only after its proof has been run and the result shown.
`Q` numbers point to the decisions at the end. The full behaviour is in the
[design spec](superpowers/specs/2026-12-27-weather-aware-truck-routing-design.md).

## Inputs

- [x] **IN-1** The user enters an origin and a destination. (Q19, Q28)
  - Proof: form test, plus a real trip planned in the running app.
  - Proof: unit tests on made-up TomTom replies that whole states, counties and countries are left out, that every lower 48 state code and DC is allowed, and that Alaska, Hawaii, Puerto Rico and a missing state code are not.
  - Proof: unit tests that a reply whose first results are not allowed or repeated still gives 5 matches when enough good ones follow, that two results with the same text show once when close together and both with their county when far apart, and that the search goes to TomTom with business names off, US only and 20 results. A page test that a failed search is sent once and only sent again when the driver retries or types.
- [x] **IN-2** The user enters a departure date and time. (Q7, Q17, Q29)
  - Proof: form test, plus an API test that the value sets the first ETA, and tests just inside and outside both limits: 1 hour ago and 10 days ahead.
  - Proof: unit tests that the time as typed becomes the right UTC time for the origin's zone, that 2:30 AM on 14 March 2027 in Dallas asks for another time but is fine in Phoenix, and that 1:30 AM on 7 November 2027 uses the first one.
- [x] **IN-3** The user enters a load weight. (Q18)
  - Proof: form test, plus an API test that the value reaches the load rules.

## Routes

- [x] **RT-1** Generate 3 route options using a routing API. (Q8, Q19, Q25, Q27)
  - Proof: unit tests on made-up TomTom replies that copy its format and the awkward parts we saw (long gaps between times, a route with miles in Canada, and fewer than 3 routes), including that a route with miles in Canada or Mexico is dropped, that a backup route through Canada is dropped too, that every request avoids borders and sends the one departure time chosen when the search starts, that this is now if the driver's time has passed, and that the backup circle has the right centre and radius, plus 3 routes shown for a real trip.
  - Proof: unit tests that the routes reply says whether backups are needed and gives the departure time it used, that the backups request sends TomTom that same time even if it has now passed, and that the backups reply has the full new list of heatmap points, including when a new route moves the grid from 0.2 to 0.4 degrees.

## Weather

- [x] **WX-1** Place checkpoints every 10, 25 or 50 miles along each route. (Q4, Q11)
  - Proof: unit test of checkpoint distances at all three intervals.
- [x] **WX-2** Work out the truck's estimated arrival time at each checkpoint. (Q16, Q29)
  - Proof: unit test of ETAs on a route with known leg times, with a slow part and a fast part, with a checkpoint inside a long gap between two TomTom times, and with trips just under, exactly at and just over 11 hours of driving. Also the place and start time of each rest.
  - Proof: unit tests that the time zone function gives the right zone for places in each US zone, that swapped coordinates raise an error for both Denver (empty answer) and Miami (an Antarctica zone), and that 10 hours after 8 PM on 13 March 2027 in Dallas is 7 AM, not 6 AM.
- [x] **WX-3** Use the forecast for each checkpoint's arrival time. (Q6, Q7, Q15, Q26)
  - Proof: unit tests that a checkpoint gets the forecast for its ETA, not for departure, that 2:20 uses 3:00, that exactly 3:00 uses 3:00, and that a checkpoint in a different time zone from the origin uses the right hour. The test forecast changes every hour, so rounding down fails.
  - Proof: unit tests that 1,151 forecasts can be saved and all read back, that a forecast is still there after 2 hours, that changing the departure day makes no new weather calls, that 16 days are always fetched, that a partly fetched batch returns no levels, averages or recommendation, and that when Open-Meteo says a limit is hit the app waits and retries, then says the service is busy after 3 waits.
  - Proof: page tests that it asks again after the wait the server sent, and stops asking when the weather is complete, has failed or is cancelled.

## Risk

- [x] **RISK-1** Classify wind by the thresholds. (Q2, Q3)
  - Proof: unit test of every band and both sides of every boundary.
- [x] **RISK-2** Classify rain by the thresholds. (Q1)
  - Proof: unit test of every band and both sides of every boundary, and that 0.01 rain plus 0.09 showers is Moderate.
- [x] **RISK-3** Classify snow by the thresholds. (Q1, Q14)
  - Proof: unit test of every band and both sides of every boundary.
- [x] **RISK-4** Wind of 55 mph or more is No Travel for any load.
  - Proof: unit test at 55 mph with a light and a heavy load.
- [x] **RISK-5** Wind of 45–54 mph with a load over 30,000 lb is No Travel.
  - Proof: unit test at 30,000 lb and 30,001 lb, and with 45,000 lb: 44 mph is Severe, 45 mph is No Travel.
- [x] **RISK-6** Wind of 35–44 mph with a load over 40,000 lb is Severe.
  - Proof: unit test at 40,000 lb and 40,001 lb, and with 45,000 lb: 34 mph is Moderate, 35 and 44 mph are Severe.

## Recommendation

- [x] **REC-1** Prefer the route with the fewest Severe miles. (Q5, Q10, Q12)
  - Proof: unit test where only Severe miles differ, one where later rules disagree, and one where 0 beats 0.3 and 0.3 beats 1.
- [x] **REC-2** Then prefer the fewest High miles. (Q10)
  - Proof: unit test with Severe miles tied, and one where 0 High miles beats 0.3 and 0.3 beats 1.
- [x] **REC-3** Then prefer the lowest average risk. (Q13)
  - Proof: unit test with Severe and High miles tied, and one where a longer route wins with the same Moderate miles and the message says so.
- [x] **REC-4** Then prefer the shortest travel time. (Q12, Q16)
  - Proof: unit test with the first three tied, and one for each trade-off message case listed in section 13 of the spec.

## Map

- [x] **MAP-1** Show all routes on a map, with the recommended one clear. (Q30, Q32)
  - Proof: screenshot of a real trip, and unit tests that the line has one piece per checkpoint, that the pieces meet at the halfway points, and that simplifying keeps every cut point. Also, for Q30: a test of the drawing order, with the route lines under the place names; tests that with OpenFreeMap's style blocked the routes and heatmap are still drawn, the message and Retry show, and Retry brings the background back; a test that the TomTom and Open-Meteo credits show on both the normal and the plain background; and 390 px screenshots of Los Angeles–New York and Denver–Salt Lake City showing the line width, dark outline and light edge.
  - Proof: tests that the "Recommended" tag is on the recommended route where it is furthest from the others, that it stays there when another route is selected, that there is no tag when no route is recommended, and that the selected route is drawn last and wider than the others.
- [x] **MAP-2** Show checkpoints with their risk levels and ETAs. (Q9, Q17, Q20, Q35)
  - Proof: component test that includes the cause of the level, plus a screenshot checked against the API response.
  - Proof: tests that tapping a checkpoint on the map shows its level, cause and ETA there, with the same words as the list below; that a near miss still opens the nearest one; that tapping another route's checkpoint also selects that route; that moving the slider doesn't change what it shows; and that it makes no network calls. A 375 px screenshot with it open.
- [x] **MAP-3** Show a summary for each route. (Q6, Q13, Q35)
  - Proof: component test, unit tests that the average reads "Not enough weather data" with all weather missing and just over 25%, and shows the unknown miles at exactly 25%, plus a screenshot checked against the API response.
  - Proof: tests that the selected route's total time, miles and average risk show on the map, match its full summary below, change when another route is selected, and read "Checking weather" and "Not enough weather data" when they should. A 375 px screenshot showing it doesn't cover the legend or controls.

## Heatmap

- [x] **HEAT-1** Show a weather heatmap along the trip corridor. (Q20, Q21)
  - Proof: screenshot of a real trip, with sample points checked against the forecast data, and a test that a checkpoint has the same level on the route line and the heatmap at the same place and hour. Also, for Q30: a test that no checkpoint circle is wider than a grid square, at 10, 25 and 50 miles on both grids, and the same two screenshots viewed through a colour-blindness simulator, with some Unknown squares.
- [x] **HEAT-2** A 0–48 hour slider changes the forecast hour shown. (Q4, Q22)
  - Proof: test at hours 0, 24 and 48, a test that the recommendation and route colours do not change when it moves, and a screen recording showing both labels and the day and time.

## Deliverables

- [x] **DEL-1** GitHub repository.
  - Proof: the link opens in a logged-out browser.
- [x] **DEL-2** Hosted application.
  - Proof: a full trip planned on the live link, from a phone and a laptop. (Q31)
  - Proof: tests that the Worker refuses a missing or wrong secret, any other address and anything but `GET`, sends nothing on when it refuses, never sends the secret on, and returns the reply unread.
  - Proof: a unit test that changing `WEATHER_URL` switches between the Worker and Open-Meteo, and that the secret goes only to the Worker. A test that the TomTom key is never in a weather request.
  - Proof: tests that when the Worker fails (an error, no answer, or its own daily limit), every request still goes only to the Worker and none to Open-Meteo, and a page test that "The weather service is busy" and Retry show, with the routes still there and no recommendation.
  - Proof: tests that two visitors get separate limits and that a faked `X-Forwarded-For` header can't get around them, then the same check on the live link from a laptop and a phone on mobile data.
- [x] **DEL-3** Loom walkthrough of 5–10 minutes.
  - Proof: the link opens in a logged-out browser and the length is in range. Checked on 27 December 2026: [the video](https://www.loom.com/share/187515c8051540efbe00f6b522c23ce6) played in a new browser with no login, and it is 6 minutes 42 seconds long.

## Evaluation

- [x] **EVAL-1** The UI, map and heatmap are smooth and fast. (Q23)
  - Proof: browser performance recording of the finished app with 3 routes, with the processor slowed, while panning, pinch zooming and dragging the slider, then the same on a real phone. The test page in Q30 does not count, so don't tick this before then.
- [x] **EVAL-2** The code is clean.
  - Proof: tests and production build pass, and a final code review has no open findings.
- [x] **EVAL-3** The documentation is clear.
  - Proof: the app runs from a fresh clone using only the README.

## Project rules (ours, not from the assignment)

- [x] **PROJ-1** Mobile responsive, designed phone first.
  - Proof: screenshots at 375 px and 1280 px with nothing cut off.
- [x] **PROJ-2** Unit tests for all logic, written first.
  - Proof: full test run output.
- [x] **PROJ-3** No secrets in the repository.
  - Proof: search of the full git history before publishing.
- [x] **PROJ-4** Every wait and every failure gives the user clear feedback: what is happening, what went wrong and what to do next. (Q27)
  - Proof: component test of each loading, empty, partial and error state, plus phone screenshots with slow and failing services.
  - Proof: page tests that the weather starts straight away when no backups are needed, that otherwise it waits until the backups finish or fail, that failed backups keep the first routes and say so, and that TomTom requests are never retried automatically.
  - Proof: page tests that missing weather, some or all of it, offers no Retry, and that leaving earlier is suggested only when the trip runs past the forecast.

## Our own additions (not asked for by the assignment)

These are part of the build, not optional. Build them after the assignment's own
requirements. Ask before adding any other extras.

- [x] **ADD-1** Switch the heatmap between Overall, Wind, Rain and Snow, after HEAT-1 and HEAT-2 work. (Q20)
  - Proof: unit test that Overall is the worst of the three and that 40 mph gusts with a 45,000 lb load is Severe in both Wind and Overall, unit tests for missing readings, a test that switching makes no network calls, and a 375 px screenshot showing the buttons in one row and the legend.
- [x] **ADD-2** A truck marker shows where the truck would be on the selected route at the slider's hour, after HEAT-1 and HEAT-2 work. (Q22)
  - Proof: unit tests of its position before departure, partway and after arrival, and that it does not move during a rest that falls between two checkpoints, a test that it uses the same time as the heatmap, and a test that moving the slider makes no network calls.

## Decisions

- **Q1** A value on a shared edge takes the worse level: rain at 0.25 is High and 0.50 is Severe, snow at 1.0 is High and 2.0 is Severe. Rain at exactly 1.00 and snow at exactly 3.0 stay Severe. Round rain plus showers to 3 decimals before comparing.
  - Why: the worse level is safer, and No Travel is "more than" those limits. In code, 0.01 + 0.09 comes out just under 0.10 and would wrongly be Low.
- **Q2** Do not round wind. A band starts at its lower number, so 34.6 mph is Moderate and 54.6 is Severe. Show the decimal.
  - Why: it follows the table's own limits, and the decimal explains the level.
- **Q3** Use gusts for risk. Show sustained wind next to it in the checkpoint details, and explain the choice in the README.
  - Why: gusts are what tip a trailer, and sustained wind almost never left Low in our test.
- **Q4** The driver picks 10, 25 or 50 miles, starting on 25. Slider hour 0 is departure. Each step uses the same rule as Q15, so leaving at 2:20 uses the 3:00 forecast. The heatmap and the truck marker use the same time.
  - Why: a slider starting now could end before the truck leaves.
- **Q5** A route with any No Travel miles is never recommended. If no route qualifies, recommend none, give the reason for each and suggest a different departure time. Say "No safe route for this departure time" only when every route has No Travel miles, otherwise "No route can be recommended" and why. Still list them with the fewest No Travel miles first.
  - Why: recommending a route marked No Travel contradicts the label, but the driver should still see which is least bad.
- **Q6** A checkpoint is Unknown when a reading is missing from the reply, or when its time is past the end of the forecast. There is no Retry for these, because the saved forecast would give the same gaps for 2 hours. The driver can carry on. If the trip runs past the forecast, suggest leaving earlier. A request that fails is different: see Q31. Unknown miles count as Severe when ranking, but the summary shows them separately. A route with more than 25% unknown miles cannot be recommended, and shows "Not enough weather data" instead of an average. If only some readings are missing, the checkpoint is Unknown unless the others already make it No Travel.
  - Why: missing data must never make a route look safer, and an average built mostly on missing data means nothing. With all weather missing it would read "4.0 of 5, Severe".
- **Q7** Allow departures up to 10 days ahead. Anything still past the end of the forecast is Unknown, as in Q6.
  - Why: with rest, Seattle–Miami takes almost 4 days, and the forecast can end about 15 days from now.
- **Q8** TomTom is the main routing service, in truck mode with 2 alternatives. Choose the departure time once, when the search starts: the driver's time, or now if that has passed. Send that same time with every request. Keep every route it returns, even a long detour, and show the extra time clearly. The one exception is a route that leaves the US, which is dropped (Q19). If fewer than 3 are left, create the missing ones with TomTom by routing through a circle off to one side: one try on each side and no more. The circle's centre is 12% of the straight-line trip length out from the midpoint, and its radius is 4% of that length, between 2 and 135 km. A created route must be at least 20% different from every other route, and no more than 50% or 6 hours longer than the fastest in driving time, whichever is less. If there are still fewer than 3, show what we have, say why, and explain this in the README.
  - Why: TomTom gave 3 truck routes on 4 of 6 test trips. The backup added a third for Los Angeles–New York, but every try for Chicago–Milwaukee was at most 11% different, and wider tries did not help. The number can change: Los Angeles–New York gave 2 routes once and 3 later. Without the departure time, TomTom assumes the truck leaves now and uses the wrong traffic. One time for the whole search means all the routes start together, and TomTom accepted times up to 30 minutes in the past.
- **Q9** A checkpoint takes the worst of its wind, rain and snow levels. Apply the load rules to wind first, then compare. Example: a 45,000 lb load with 40 mph gusts and light rain is Severe.
  - Why: one dangerous condition is enough to make a stretch dangerous.
- **Q10** Each checkpoint covers halfway to each neighbour. The first and last cover only the half on their side, and the miles must add up to the route's length. Colour the route line the same way.
  - Why: every mile takes the level of its nearest checkpoint, and the map matches the totals.
- **Q11** The origin and destination both count as checkpoints. Example: 90 miles at 25 gives 0, 25, 50, 75 and 90.
  - Why: the driver meets the weather there too.
- **Q12** Follow the assignment's order strictly. Compare Severe and High miles in the order we show them: 0 is best, then "<1", then whole miles 1, 2, 3 and so on. Compare average risk to one decimal. Show the trade-off next to the recommendation, like "1.5 hours longer than the fastest route, avoids 10 Moderate miles". Use the rounded miles on screen, and name only No Travel, Severe, High or Moderate, never Low. Also say if the recommended route has more miles at a worse level than the one named, or if the fastest route has more unknown miles. If the fastest route was ruled out for missing weather, say that instead. If no bad miles are avoided, say so, like "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs 1.6)". If the recommended route is also the fastest, say that instead. Whenever the recommended route has unknown miles, even if it is the fastest, also say "Weather is missing for 25 miles of this route". The exact rules are in section 8 of the spec. Safety checks use exact miles: any No Travel miles at all, even 0.3, rule a route out, and so does more than 25% unknown. Show "<1" instead of 0 when a route has less than 1 mile of something. Explain in the README that we follow the listed order, and that this can mean a longer drive to avoid mild weather, or a longer route winning only because extra Low miles pull its average down.
  - Why: it matches the assignment, and anyone can check the result from the numbers on screen. The old message could say "avoids 38 Low miles" or "avoids 0 miles", or hide extra Severe miles. On Dallas–Austin, a route 1.6 hours longer won with the same 112 Moderate miles, so the message has to be honest about that.
- **Q13** Low is 1, Moderate 2, High 3, Severe and Unknown 4, No Travel 5. The average is weighted by miles. Never show the number on its own: write it with words, like "Average risk 1.5 of 5, between Low and Moderate". If it includes unknown miles, say how many were counted as Severe. Above 25% unknown, show "Not enough weather data" instead (Q6).
  - Why: it uses the same miles as the Severe and High totals, and a driver would not know what 1.5 means.
- **Q14** Snow in/hr is the depth of fallen snow, using Open-Meteo's snowfall value in inches. Keep snow and rain separate: rain is only rain plus showers, so the same snow is never counted as rain too. Say in the README that light, fluffy snow can be deeper than the forecast suggests.
  - Why: people measure snow by depth, and as melted water a heavy snowstorm would score Low.
- **Q15** Use the first forecast hour at or after the arrival time, so 2:20 uses 3:00. Rain is rain plus showers.
  - Why: gust, rain and snow values cover the hour before their timestamp, and showers are reported separately from rain.
- **Q16** Use TomTom's own truck travel times along the route, not one average speed for the whole trip. Between two of its times, fill in a straight line by distance along the route points. Then add 10 hours off after every 11 hours of driving. Show both numbers, like "41 h driving + 30 h rest", and say it is an estimate that leaves out shorter breaks. Rank by total time, but use driving time for the limits in Q8. Keep the place and start time of each rest, because the truck marker stays there (Q22).
  - Why: without rest, long trips would use weather from up to 30 hours too early. In a test with car speeds on Los Angeles–New York, one average speed was up to 56 minutes off, and about half the checkpoints used the wrong forecast hour. TomTom's times can be up to 69.5 miles apart, and its docs say to fill the gaps this way.
- **Q17** Departure and the slider use the origin's local time. Each ETA uses the checkpoint's local time, with the day and the zone shown, like "Tue 12:24 AM CST". Show hours after departure on both. Past departures are not allowed, but one within the last hour is treated as now.
  - Why: the two can be in different time zones, a trip can last several days, and a slow form should not be rejected.
- **Q18** Load weight is the cargo alone, from 0 to 50,000 lb. A comma is fine, like "12,000".
  - Why: an empty truck and trailer already weigh over 30,000 lb, so total weight would always trigger that load rule.
- **Q19** Every route uses one standard truck: 13'6" high, 8'6" wide, 70 ft long and 80,000 lb. Trips start and end in the lower 48 states or Washington DC. Every request, including the backups, asks TomTom to avoid border crossings and to list the countries on the route. Drop any route with miles in Canada or Mexico, then use the backup rule in Q8 if fewer than 3 are left. If none are left, say there is no truck route that stays in the US.
  - Why: the routes suit a full-size loaded truck, and a domestic trip should not need customs.
  - Tested on Detroit–Buffalo: the normal first route had 271 miles in Canada. Avoiding borders gave 3 routes, all in the US. TomTom only tries to avoid borders, so we still check. One backup went 220 miles through Canada even with borders avoided, so the check covers backups too.
- **Q20** The heatmap opens on overall risk with the load rules included. The driver can switch to Wind, Rain or Snow with one small row of buttons that fits on a phone, and there is a clear legend. Wind includes the load rules too, and Overall is the worst of the three. Missing readings follow Q6: with wind missing and Low rain, Overall and Wind show Unknown while Rain still shows Low, but if a reading we have is already No Travel, Overall shows No Travel. Use the same colours and the same risk code as the route line. Switching only recolours data we already have, with no network calls. Checkpoint details still say what caused the level, like "Severe: 40 mph gusts with a 45,000 lb load".
  - Why: the driver can see what is causing the danger. The switch is our own addition (ADD-1), built after the overall heatmap and slider work.
- **Q21** The heatmap covers 25 miles on each side of all 3 routes. Long trips use more widely spaced points.
  - Why: the driver can compare the routes, and long trips need fewer places.
- **Q22** The slider changes the heatmap and moves a truck marker along the selected route. The checkpoint circles follow the slider too, because they are part of the heatmap. The route line, checkpoint card, lists and recommendation do not change. The marker waits at the start before departure and stays at the destination after arrival. During a rest it stays at the place the rest starts. Its position comes from the arrival times and the place and start time of each rest, which we already have, with no network calls. Keep two labels visible, "Weather at 2 PM" and "Risk when you arrive", and show the actual day and time on the slider.
  - Why: the heatmap and route line can show different times, and the marker makes that clear. With arrival times alone, it crept forward during a rest between two checkpoints: up to 19 miles off with 25-mile checkpoints and 41 with 50-mile ones. The marker is our own addition (ADD-2), built after the basic heatmap and slider work.
- **Q23** Smooth means at least 50 frames a second while panning or dragging, and heatmap updates within 0.1 seconds, with the browser slowed to act like a mid-range phone.
  - Why: the assignment gives no target, and this one can be measured.
- **Q24** The back end does all the calculations and the front end only shows the results. The back end calls TomTom and Open-Meteo, and works out checkpoints, arrival times, risk, totals, rounding, the recommendation and its wording, the heatmap levels for every slider hour, and the truck marker's position at each hour. The front end has the form, map, slider, buttons and messages. It does simple form checks, but the back end has the final say.
  - Heatmap: send only the risk level for each point, hour and button, not the wind, rain and snow numbers. Checkpoints do include their numbers, because the driver sees those.
  - Route lines: do every calculation on the full route, then send the phone a simplified line that stays within 100 m of the full one. Two exceptions:
    - The backup comparison may use the simplified lines (Q27).
    - The heatmap points in the backups reply may use the simplified lines of the routes already on the page, because the server stores none (Q25). In 60 made-up routes this changed 5 of about 22,000 points.
  - Unexpected errors: log the kind of error, the file name and the line number. Never log the error's text, which can hold the TomTom key or a place.
  - The TomTom key stays on the server.
  - Why: each rule is written once, in Python, and the phone has nothing to calculate when the slider moves. On Los Angeles–New York with made-up weather, compressed, the heatmap levels were about 43 KB and the numbers would add about 328 KB. The route lines were about 51 KB simplified and 663 KB in full.
  - Main risk: every weather request comes from our server's address, so Open-Meteo's limits are shared by all our users, and maybe by other apps on the same host. Q31 answers the second part with a Cloudflare Worker.
- **Q25** The page keeps the routes and the server stores none. Planning a trip is separate requests, and a retry repeats only the one that failed.

  | Request | The page sends | The back end returns |
  |---|---|---|
  | Routes | Places, departure, load and interval | Route lines cut into one piece per checkpoint, checkpoints with their mile and arrival time, each route's length, driving time and rest time, rests, the truck's position at each hour, the heatmap points, whether backups are needed, and the departure time used |
  | Backups, only if needed | That same departure time, the places, the interval, the kept routes' lines and the fastest driving time | Any new routes, with the same details as above, and the full new list of heatmap points |
  | Weather | Load, each checkpoint's place, mile and arrival time, and each route's length, driving time and rest time | Risk levels and weather numbers for the checkpoints, summaries and the recommendation |
  | Heatmap | Load, departure, the heatmap points and the checkpoints | A risk level for each point, hour and button |

  - The backups reply replaces the whole list of heatmap points, because the grid spacing depends on all the routes. If backups fail, use the list from the routes reply.
  - Weather and heatmap requests use the same saved forecast for a place, so the route line and heatmap can't disagree.
  - Each simplified line is already cut at the halfway points between checkpoints. Simplifying must never remove a cut point.
  - The page keeps routes in memory only. Never put them in localStorage, on the server or in logs. Open-Meteo forecasts can be saved and reused on the server.
  - The back end checks every value the page sends back and limits the number of points.
  - Tests use made-up TomTom replies, never recorded ones.
  - Why: TomTom's [terms](https://docs.tomtom.com/legal/terms-and-conditions), section 11.4, forbid storing its results, except in the user's browser for as long as the reply's cache headers allow. Routes show before the weather, a weather retry never asks TomTom again, and a server restart loses nothing.
- **Q26** We stay on Open-Meteo's free plan and accept its limits. The app shares and reuses forecasts, and fetches in parts when a trip needs more than the limit allows.
  - **Places:** checkpoints use their exact place. Heatmap points sit on one fixed grid for the whole country, so different trips reuse the same places. The grid is 0.2 degrees whenever that stays under about 450 places, and 0.4 for longer trips. On 0.4, say on the screen that the heatmap is approximate.
  - **Reuse:** each search notes the hour it started, and its weather and heatmap requests both send it, so they read the same saved copy.
  - **Days:** always fetch 16 days for every place, so changing the departure day reuses the forecasts. Open-Meteo's published code still counts this as one call with our 5 values.
  - **Saving:** Django's memory cache with room for 10,000 forecasts, stored compactly and kept at least 2 hours. Its default is only 300 items.
  - **Hosting rule:** run one server process with several threads, because this cache is not shared between processes. If we ever need more processes, switch to Django's database cache.
  - **Fetching in parts:** the back end fetches what the limit allows, saves it, and replies "still fetching, ask again in 40 seconds". The page counts down and asks again by itself. "Still fetching" is not "missing": never score or recommend from a partial batch. The heatmap starts only after the checkpoint weather is finished.
  - **Limits we can't see coming:** our own count can't see other apps on the same address. If Open-Meteo says a limit is hit, wait and retry too. After 3 waits, say the weather service is busy. For an hourly or daily limit, say so straight away.
  - **One request at a time:** Open-Meteo's published code also limits how many requests one address can have open at once, so send batches one after another.
  - Why: rounding checkpoints to about 7 miles only cut Los Angeles–New York from 704 places to 678, and changed the level 7% of the time on Denver–Salt Lake City. Saving 1,151 forecasts in the default cache left 251. Counted on the live app on 27 December 2026 with real truck routes and the final grid: Los Angeles–New York with 2 routes and 10-mile checkpoints needs 1,010 places, and Chicago–Nashville with 3 routes and 25-mile checkpoints needs 438. The README's searches per hour come from these.
- **Q27** Finding routes is two normal requests, Routes and then Backups if needed. The front end uses RTK Query for all requests, so Redux Toolkit and React Redux are approved dependencies.
  - **Order:** routes, then backups if needed, then weather, then the heatmap. Weather starts only after the backups finish or fail. If they fail, carry on with the routes we have and say so. The Backups request sends both tries to TomTom at the same time.
  - **RTK Query** handles loading, errors, retry and cancel for each request. Never retry TomTom requests automatically, and never save its store to localStorage. Name each saved reply by a search number, not by everything the request sent, because that includes whole route lines.
  - **Asking again:** use its polling with the wait the server sends. Stop when the weather is complete or has failed.
  - **Steps shown:** Finding truck routes, Looking for another route, Checking the weather. "Comparing routes" is now part of "Checking the weather", because it takes almost no time. "Long trips can take 30 seconds or more" is a timer on the page.
  - **Cancel** stops the page waiting. The server may still finish the TomTom request it has started.
  - **Failed backups** show a message with no Retry. The driver can press Plan again.
  - **Editing the form** during a search or after a failure counts at the next Plan. Retry sends the trip as it was planned.
  - Why: on 12 pairs of car routes, comparing simplified lines (about 50 to 200 m tolerance) instead of full ones moved the "20% different" result by at most 0.6 points, and none changed between pass and fail. So we don't need streaming, or a host that passes updates on immediately. In a small test with Redux Toolkit 2.17, polling used the server's wait, stopped when complete and after an error, and cancel reached the request.
- **Q28** Place search uses TomTom Fuzzy Search with "typeahead" on, business names off and US only. It goes through our back end, so the TomTom key stays on the server. It searches after 3 letters and a short pause in typing. The box hint says "Address, city or ZIP".
  - **Five matches:** ask TomTom for 20, as the test did. Remove the places we don't allow, then the repeats, then show the first 5. Asking for only 5 could leave a short list.
  - **Start points:** leave out whole states, counties and countries. "Texas" is not a start point.
  - **Where:** check the state code in the reply, not a box on the map. Allow the lower 48 states and Washington DC.
  - **Saving:** never save place results on the server, because of TomTom section 11.4.
  - **Repeats:** "Dallas TX" returned "Dallas, TX" twice. If two results have the same text and are within 5 miles, show only the first. If they are further apart, show both with the county, like "Dallas, TX (Dallas County)", or "Parish" in Louisiana.
  - **Failed searches:** never retry one automatically, because each try can use up a lookup. Coming back to the tab or back online doesn't resend it either. The driver can press Retry or keep typing.
  - **Limit:** the free allowance is 2,500 lookups a month, about 500 trips at 5 lookups each (our estimate). Each visitor can only do so many place searches, so one person can't use up the month. The number is in Q31.
  - **When the free lookups run out:** TomTom blocks more requests until the next monthly cycle. It only charges if the account has prepaid credit, so don't add credit or turn on recurring payments. The app then says "Can't search places right now".
  - Why: we sent 8 texts to both services. Fuzzy Search had the right place in its top 5 for all 8, and first for 7. Geocoding managed 4 of 8, and failed on every half-typed one: "Dal", "Dall", "Chic" and "1500 Maril". Its docs say it is for machines, not for people typing. It has 20,000 free lookups a month, but that doesn't help if it can't find Dallas.
- **Q29** Time zones come from `tzfpy`, a small Python library that works offline, so arrival times still show if the weather service is down. It is an approved dependency.
  - **One function:** `tzfpy` takes longitude first, so call it in one place only. Treat any answer that doesn't start with "America/" as an error. An empty answer is not enough of a check: with the coordinates swapped, Denver gives an empty answer but Chicago, Miami and New York give an Antarctica zone.
  - **UTC:** the page sends the time as typed. The back end turns it into UTC using the origin's zone, and does all arrival time sums in UTC.
  - **Clock changes:** if the typed time doesn't exist, like 2:30 AM on 14 March 2027, ask for another time. If it happens twice, like 1:30 AM on 7 November 2027, use the first one.
  - **Host:** Render has time zone data (Q31), so we don't need the `tzdata` package.
  - Why: on about 16,000 random points across the US area, it never gave a different clock time from `timezonefinder`, which adds about 67 MB instead of 4. Adding 10 hours in local time across a clock change comes out an hour wrong.

- **Q30** The map uses MapLibre (`maplibre-gl`, approved, with no React wrapper) and OpenFreeMap's Positron background, which needs no key.
  - **Heatmap:** solid squares for the grid points, with checkpoints as solid circles on top. A circle's radius is half the checkpoint interval, but it is never wider than one grid square, so it can't cover squares that have a closer forecast. The slider only changes colours (`setFeatureState`).
  - **Drawing order:** background, squares, circles, roads, routes, place names, truck marker.
  - **Route line:** 1.2 px wide (2.5 with its outline, 3.3 with its light edge) at zoom 3 and below, growing to 4 px (7 and 8.6) at zoom 6 and above. The outline is dark (`#1f2933`), because white barely shows on some level colours and the line often matches the square under it. Outside it is a thin white edge, because the dark outline is hard to see over No Travel squares (contrast 1.16). Every route has both.
  - **Colours**, the same for the heatmap and route line: Low `#75bf87`, Moderate `#fbcc33`, High `#f78902`, Severe `#c01a1e`, No Travel `#4f214c`, Unknown `#74787d`. The legend always shows the words too.
  - **Long trips:** the message is "The heatmap is approximate on long trips. Zoom in for more detail."
  - **Background fails:** if OpenFreeMap's style fails or takes over 10 seconds, use a plain background so the routes and heatmap still show, with "Map background failed" and Retry. Show the same message if only its map tiles fail. Layers can't rely on the background's own layers being there.
  - **No WebGL2:** MapLibre can't draw at all, so the map area says "Your browser can't draw the map. The routes are still listed on this page." and the summaries stay.
  - **Moving the map:** on phones and other devices where a finger is the main pointer, one finger scrolls the page and two fingers move the map. A tap with one finger still selects a route. Laptops keep plain dragging and wheel zoom. MapLibre's `cooperativeGestures` does this, but it also makes a laptop hold Cmd or Ctrl to zoom, so turn it on only for touch-first devices.
  - **Loading:** load the map code separately, so the form appears without waiting for its 425 KB.
  - **Credits:** "©TomTom" and "Weather data by Open-Meteo.com" sit in our own line under the map, so they stay visible on the plain background too. MapLibre adds OpenFreeMap, OpenMapTiles and OpenStreetMap by itself.
  - Why: place names stay readable above the heatmap. Leaflet is smaller (about 43 KB) but its names are part of the picture, so the heatmap would cover them. A TomTom background would show our key in the browser. See-through colours mixed green and red into orange, a level that wasn't there, and MapLibre's built-in heatmap adds nearby points together, so many Low points could look like High.
  - Tested on a throwaway page with made-up weather, 390 px wide. **Speed** (before the line changes): Los Angeles–New York, 2 routes and 984 heatmap points with the processor slowed 6 times held 60 frames a second, and the slowest slider update took 0.04 seconds. The graphics chip was not slowed. **Colours:** every pair stays apart under the three common kinds of colour blindness (smallest difference 10.9, where 8 is the target). The first pale set scored 2.5, with Low and Unknown almost the same. **Background:** blocking the style, blocking only the tiles, and a style that never answers all kept the routes and heatmap, and Retry worked.
  - Downside: OpenFreeMap runs on donations, with no promise to stay up.

- **Q31** The app is hosted on Render's free plan, with Django also serving the built React page, so there is one link and no cross-site setup. A small Cloudflare Worker (free plan) passes on the weather requests. `gunicorn` and `whitenoise` are approved. Tested on Render on 26 December 2026 with a throwaway app (results below). A second weather test, a little over 2 hours after the first, passed too. If the Worker is ever limited or fails on Render, stop and ask. Oracle's free server is next.
  - **Worker:** it only forwards `GET` requests to Open-Meteo's forecast address, and only with a secret header from our back end. It never sends that header on, and the TomTom key never goes through it. It passes the reply back unread, because the free plan allows 10 ms of processor time per request. Waiting for Open-Meteo doesn't count.
  - **Settings:** `WEATHER_URL` is the weather address, so we can switch between the Worker and Open-Meteo without changing code. **On Render it must be the Worker.** Going direct is only for your own computer. The real Worker address stays out of the repository. `WORKER_SECRET` has the same value on Render and Cloudflare. Never send it to Open-Meteo's own address.
  - **Server:** one Gunicorn process with 8 threads (Q26). Deploys are by hand, to save build minutes. WhiteNoise serves the page's files.
  - **Limits per visitor, per day:** 100 place lookups, 40 route requests (including backups) and 200 weather requests, counted in their own cache.
  - **Telling visitors apart:** set Django REST Framework's `NUM_PROXIES` to 3 on Render. We measured it, because Render doesn't document its `X-Forwarded-For` header. Left unset, a visitor could get around the limits by faking that header.
  - **Sleep:** Render's free plan sleeps after 15 minutes without visitors, takes about a minute to wake, and can restart at any time. Saved forecasts and limit counts are then lost. We accept that. Our 60-second limit on routing is counted on the back end from when it asks TomTom, so waking up doesn't use it up.
  - **Health address:** a very light one that calls no other service. **Don't point an uptime checker at it yet:** Render's docs don't say this is allowed, and its [rules](https://render.com/acceptable-use) forbid getting around usage restrictions. Ask Render support first.
  - **If the Worker fails:** never fall back to Open-Meteo directly on Render. Show "The weather service is busy" with Retry. The routes still show, without a recommendation. A failed request is retried once before this message shows. It never makes a checkpoint Unknown (Q6).
  - **Money:** Render asked for a card to verify the account, even on Free. With a card saved, going over 5 GB of outgoing traffic ($0.15 per GB) or 500 build minutes a month [can be charged](https://render.com/docs/outbound-bandwidth) instead of stopping. The build spend limit is $0, and Render accepts that: the workspace settings show "$0 monthly spend limit". Render's docs show no spend limit for traffic, only a warning email. The 750 hours a month still just stop the service, and all free services share them.
  - **Small replies:** compress every reply and let browsers keep the page's code files for good, because their names change when their contents do.
  - **Python and Node versions:** both pinned, so Render can't change them later (Q34).
  - **TomTom from Render:** it works. Place search and Los Angeles–New York were checked on Render on 26 December 2026 with the real app (results below). The key goes only in Render's environment variables.
  - **Worker secret:** don't change it, or delete the test app or test repository, until the final deploy.
  - **Worker code:** `worker.js`, `wrangler.toml` and its tests are in `worker/`. Never add `.dev.vars`.
  - **Slow calculations:** the stand-in took about 6 seconds on Render, under our limit of 10. The real route code took 5.6 seconds there. The weather and heatmap add to it, so estimate all three on the Mac during the build, with a made-up trip, and time them on Render at the full deploy.
  - Why: it is free. Open-Meteo's [terms](https://open-meteo.com/en/terms) say apps on Render may be limited early, and suggest Workers because "we apply limits per Cloudflare user". Fly.io was turned down because it costs money.
  - Risk: Render [may suspend](https://render.com/docs/free) a free service that sends an unusually high amount of traffic to outside services.
  - Tested on Render's free plan with a throwaway app and made-up routes, so it doesn't prove any requirement:

    | Check | Result |
    |---|---|
    | 60-second request | Passed, 60.4 s |
    | 300 places through the Worker | 300 of 300 in 1.5 s |
    | 300 places directly | 0 of 300, all "Daily API request limit exceeded". So the Worker is required |
    | Second weather test, 3:58 AM PKT: 300 places through the Worker | 300 of 300 in 1.8 s |
    | Second weather test: 300 places directly | 0 of 300, "Daily API request limit exceeded" |
    | Worker without the secret | Refused (403) |
    | Calculations, Los Angeles–New York size with 3 routes | 6.1 s and 6.2 s |
    | Memory with 10,000 saved forecasts | 177 MB of 512 MB |
    | Time zone data | Right for Denver, Phoenix and New York, so `tzdata` isn't needed |
    | Visitor limits with `NUM_PROXIES` at 3 | A limit of 5 blocked the 6th visit, and 3 faked headers were still blocked |
    | Two visitors | A phone on mobile data was allowed while the laptop was blocked |

  - Tested on Render's free plan with the real app, before the weather was built, on 26 December 2026:

    | Check | Result |
    |---|---|
    | Build | Finished the first time, in about a minute |
    | Place search | Worked |
    | Los Angeles–New York, 40,000 lb, 25 miles | 3 routes. 6.0 s waiting for TomTom, 5.6 s calculating |
    | Denver–Salt Lake City, same settings | 3 routes, after asking for backups. 1.4 s waiting and 0.7 s calculating, then 0.6 s and 0.7 s for the backups |
    | Application log | Only the two times for each search. No line for each request |
    | Visitor limit, 100 place searches | The 101st was refused, and a faked header was still refused |
    | Two visitors | A phone on mobile data could search while the laptop was blocked, before and after |
    | Restart | Cleared the block |
    | Highest memory | Not known. The Free plan doesn't show it. On a Mac, about 6 coast-to-coast searches at the same moment would pass Render's 512 MB and could restart the app |

  - Tested on Render's free plan with the finished app, on 27 December 2026. Los Angeles–New York, 40,000 lb, 2 routes:

    | Our own calculations | Routes | Backups | Weather | Heatmap | All |
    |---|---|---|---|---|---|
    | 25-mile checkpoints | 2.1 s | 1.7 s | 0.5 s | 0.8 s and 0.5 s | 5.6 s |
    | 25 miles again, with forecasts already saved | 2.1 s | 1.3 s | 0.1 s | 0.3 s | 3.8 s |
    | 10-mile checkpoints, heatmap forecasts already saved | 1.3 s | 1.7 s | 1.2 s | 0.6 s | 4.8 s |

    | Check | Result |
    |---|---|
    | Our limit of 10 s | Met. With nothing saved, the 10-mile trip would take about 5.5 s, by estimate |
    | Waiting | TomTom 8.0 to 8.6 s, then 6.6 to 7.0 s for backups. Open-Meteo 0.9 to 1.3 s for the weather, and 1.0 s and 0.2 s for the heatmap |
    | Full trip on a laptop and on a phone | Worked on both |
    | Worker without the secret, and with it | Refused (403), and 200 |
    | Application log | No line with a place or a request address |
    | Visitor limit, 100 place searches | Refused after 100, counting that day's earlier searches. A faked header was still refused |
    | Two visitors | The owner's phone on mobile data could search while the laptop was blocked |

  - **Client name:** the first weather requests from Render failed. Cloudflare refuses Python's own client name with "error code: 1010" before the Worker sees the request. Our requests to the Worker now call themselves `weather-client`.

- **Q32** The recommended route has a small "Recommended" tag on the map, where that route is furthest from the others. It stays there when the driver selects another route. There is no tag when no route is recommended. Separately, the selected route is drawn on top at full width, and the others are thinner.
  - Why: "recommended" and "selected" are different things, and the driver can select any route. On long trips the lines are only 1.2 px wide, so width alone is too hard to see. Another outline colour would be one more to learn, and fading the other routes would mix their risk colours with the heatmap.
- **Q33** The app is called haulweather. That is also its name on Render.
  - Why: it says what the app does, and it still looked free on 26 December 2026.
- **Q34** Development tools: Vite, Vitest, React Testing Library, jsdom and Playwright are approved, plus Ruff for Python, and ESLint with `typescript-eslint` for TypeScript, to check the code automatically. Node is pinned to 26.15.1 on the Mac and on Render, Python to 3.14.10, and TypeScript to 6.0.3.
  - **Also approved on 26 December 2026,** installed by name alongside packages already approved: `@emotion/react` and `@emotion/styled` (Material UI doesn't run without them), `@vitejs/plugin-react` (lets Vite build React), and `@types/react` and `@types/react-dom` (TypeScript types for React).
  - **One file for Node:** `.nvmrc` in the main folder. Both `nvm` on the Mac and [Render](https://render.com/docs/node-version) read it.
  - Why: jsdom 31.3.0 asks for Node 22.22.2 or later in version 22, 24.15.0 or later in version 24, or 26 and above. The Mac's default is 22.22.0.
  - Tested in a throwaway folder on Node 26.15.1: the page built, a page test passed with jsdom, and the Worker's four tests passed. Playwright installed and started, but no browser test was run.
  - Ruff 0.17.8 was tried in a throwaway folder. It caught badly named functions and variables only with its naming rules (`N`) turned on.
  - ESLint 10.17.0 failed on TypeScript by itself, so it needs `typescript-eslint`, which doesn't support TypeScript 7. With `typescript-eslint` 8.77.0 and TypeScript 6.0.3 it worked, and the small test page still built and passed its test.
  - **Render follows `.nvmrc`** for a Python service, though its docs don't say so. On 26 December 2026 the build log showed Node 26.15.1 and Python 3.14.10, so `NODE_VERSION` isn't needed.
- **Q35** The map itself shows checkpoint details and a short route summary. The full lists stay below it.
  - **Checkpoint:** tapping one opens a small card on the map with its level, cause and ETA, in the same words as the list. A tap within 22 px opens the nearest checkpoint, because the circles can be tiny on long trips. If it is on another route, that route is selected too.
  - **Route summary:** the selected route's total time, miles and average risk stay visible on the map.
  - Why: the assignment asks for these on the map, not only in a list. Everything shown is already on the page, so it needs no new request or package.
- **Q36** The form is filled in again after a refresh. The owner asked for this on 27 December 2026.
  - **What is saved:** what the driver typed in each place box, which match in the list they picked (its position only), the departure, the load and the miles between checkpoints. It is in the tab's own storage (`sessionStorage`), so it goes when the tab is closed. None of it is saved on the server.
  - **Never saved:** a place's name, address or coordinates from TomTom, or a route (Q25, Q28). After a refresh the page looks each place up again and picks the same match, which uses 2 lookups.
  - **If the match can't be found again:** the typed text stays and the driver picks from the list.
  - **Routes are not kept.** The driver presses Plan again.
  - Tried on the live link on 27 December 2026 with Denver and Los Angeles: every box was filled in again within 4 seconds.

## Notes for the architecture (all settled)

- Open-Meteo's limits are counted by internet address. Its terms warn that apps on hosts such as Render and Vercel can be limited early, because many apps share one address there. Before settling on a host, run a small test from it to see if Open-Meteo limits us. Settled in Q31: Render was refused, and the Cloudflare Worker was not.
- Long trips are slow to route. TomTom took 18.6 seconds for Los Angeles–New York and 11.6 for Seattle–Miami.
- The two backup requests took about 9 seconds each on Los Angeles–New York, on top of the first 18.6. Settled in Q27: a separate request that sends both at the same time.
- Los Angeles–New York came back as 5.1 MB with about 115,000 route points. Use the full route for the calculations, but send the phone a simplified line. Settled in Q24.
- If TomTom is considered for the map background, its key would be visible in the browser. Settled in Q30: we use OpenFreeMap, which needs no key.
- The routes request is long: about 19 seconds in our tests before any backups, and Gunicorn's default timeout is 30. Its docs say that with threads the timeout is not tied to how long one request takes, so also check the host's own limit. Render says 100 minutes, and a 60-second request worked there (Q31).
- A size limit stops one huge request but not many small ones. With hosting, suggest a simple limit per visitor using what Django REST Framework already has. Settled in Q31.
- TomTom (section 17.3, which says to get the text from its Copyrights API) and Open-Meteo (CC BY 4.0) both need a credit shown in the app. We asked TomTom's Copyrights API with our key: "©TomTom" for the older services and "©TomTom, ©OpenStreetMap" for the newer Orbis ones. Routing and Fuzzy Search are both older services, so TomTom's credit is "©TomTom". The map background adds its own. Settled in Q30.
- The app must show which step a search is on, show routes before the weather is ready, and retry only the part that failed (PROJ-4). Settled in Q27 and Q31.
- Time zones can't depend on the weather service. Settled in Q29, and Render has the data (Q31).
- The heatmap must use the checkpoints as weather points too. Otherwise the route line and heatmap can show different levels at the same place and time. With live forecasts about 12 miles apart, the level was different 22% of the time on Denver–Salt Lake City and 8% on Chicago–Nashville. Settled in Q25.
- Round miles and averages in one place and send those values to the screen. Python and JavaScript round 1.25 differently: 1.2 and 1.3. Settled in Q24: the back end does all the rounding.

## Stop 1 (26 December 2026)

**Real trips, run by the owner on the Mac.** All three worked:

- Dallas to Austin
- Denver to Salt Lake City
- Los Angeles to New York. Its two times were not noted.

No other Stop 1 check was run on the Mac. They are listed under Browser testing in the build plan.

**On Render.** The results are in Q31 and Q34. The owner also tried the live app on a Pixel 6a,
and all of these worked: the empty Departure box and its date picker, one finger scrolling the
page, two fingers moving the map, tapping a route to select it, and turning the phone sideways.
No iPhone has been tried.

**The owner's answers** to the 11 open questions:

| # | Question | Answer |
|---|---|---|
| 1 | Arrival day | Show it (Q17) |
| 2 | One finger on the map, on a phone | Scrolls the page. Two fingers move the map. Touch-first devices only (Q30) |
| 3 | Load with a comma | Accept it (Q18) |
| 4 | Failed backups | A message with no Retry, as today (Q27) |
| 5 | Editing the form during a search | Counts at the next Plan, as today (Q27) |
| 6 | Map can't be drawn | New message (Q30) |
| 7 | No other truck road at all | Keep "Other truck routes were too similar, much longer or left the US." |
| 8 | Stretches where TomTom has no truck routing | Not shown. The README lists it as a known limit |
| 9 | Unexpected errors in the log | Add the file name and line number, never the error's text (Q24) |
| 10 | Heatmap points in the backups reply | May use simplified lines (Q24) |
| 11 | New wording in Tasks 1.3 to 2.8 | Keep it |

## Stop 2 (27 December 2026)

The results of every browser test are in [browser-test-cases.md](browser-test-cases.md).

**The owner's answers** to the 7 open questions, and 2 more asked at Stop 2. All as suggested:

| # | Question | Answer |
|---|---|---|
| 1 | Arrivals before the forecast starts | "Unknown", as today. The first hour we have is a later hour's weather, and could show a false Low |
| 2 | Open-Meteo is slow | Start nothing new after 50 seconds, and the page asks again, as today. Not "busy" |
| 3 | Cancel while the weather is being checked | Clears the routes and keeps the form's text, as today |
| 4 | Extra miles at a milder level | Not in the reason, as today. The summaries show them |
| 5 | Routes that tie on screen | Keep "add up to slightly fewer before rounding" |
| 6 | Where the map's route summary sits | Along the map's top edge, as today (Q35) |
| 7 | A No Travel route over No Travel squares | Add a thin light edge to every route (Q30) |
| 8 | `rests` and `origin_time_zone` in the replies, which the page doesn't use | Keep them (Q25) |
| 9 | 10-mile checkpoints on the longest trip may take 9.9 to 10.7 seconds of our own work on Render, by estimate | Go on, and measure it on Render in Task 9.1. Over 10 seconds: stop and ask |

## Open questions

None.

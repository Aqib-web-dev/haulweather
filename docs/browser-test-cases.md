# Browser test cases

Written from the assignment, [requirements.md](requirements.md), the
[design spec](superpowers/specs/2026-12-25-weather-aware-truck-routing-design.md) and the
[build plan](superpowers/plans/2026-12-26-haulweather-build-plan.md), before reading any app code.
If the app does something else, the case fails. Don't change the case to match the app.

## Running count

Update this after every case. Check that the next case fits before starting it.

| What | Used | Limit |
|---|---|---|
| Real trips | 7 | 10 |
| Long trips, part of the 10 | 1 | 1 |
| TomTom place lookups | 25 | 40 |
| Open-Meteo places | 1959 | 3,000 |

**The rules in short**

- Use Claude in Chrome on `http://localhost:5173` only, never the live link. The owner starts Django.
- **Stop real requests at any limit.** Free cases can carry on. Retests count too.
- A trip's places are all its checkpoints plus all its heatmap points, as if none were saved.
- Service failures are faked by replacing `window.fetch` in the page, and marked "faked". Reloading the page removes the fake. Never use up a real limit to see its message.
- Write the result right after each case: pass or fail, and what was seen. If a case can't be run, write "not run" and why. Never mark a case passed without running it.
- After a failure, write it down and carry on. After a fix, keep the first result and add the new one.
- Never copy TomTom's replies here. Use our own words, levels and counts.

## What was really run

The first plan had 6 trips and 4 spare ones for retests. On 27 December 2026 the owner asked for fewer repeated
checks. The second Denver trip (T2) and Dallas to Austin (T3) were dropped, because automated tests or other
trips prove the same things. Short trips were added for rain, snow, a far-off departure and the slider recording.

| Trip | Load | Interval | Used for |
|---|---|---|---|
| T1 Denver to Salt Lake City | 45,000 lb | 25 miles | Everything in T1, and most of T3's cases |
| T4 Chicago to Milwaukee | 45,000 lb | 10 miles | T4 |
| T5 Cheyenne to Casper | 45,000 lb | 10 miles | T5, strong wind |
| T5, extra: Harrisburg to Philadelphia | 10,000 lb | 10 miles | T5, rain and snow |
| T6 Los Angeles to New York, the one long trip | 45,000 lb | 50 miles | T6 |
| R Dallas to Fort Worth | see R-01 | 50 miles | R-01, almost 10 days ahead |
| Harrisburg to Philadelphia again | 10,000 lb | 25 miles | The slider recording, T1-31 |

"Covered by" in a result means the case was not run by hand. The named automated test proves it.

## How to read a case

- **Type:** happy (it should work) or negative (it should be refused, fail safely or not happen).
- **Cost:** "real" uses the trip or lookups named in its group. "Free" sends nothing to TomTom or Open-Meteo.
- **Result:** starts as "not run".
- **Network panel:** open Chrome's developer tools, then Network, and type `/api/` in its filter.
- "Tomorrow" is the day after the test, in the starting place's time zone.
- IDs starting P need Playwright at phone size (Task B.3), H a real phone, and O the owner.

## Working out the answers by hand

Use the numbers on the screen, never the level the app gives.

**A. Level of one reading**

| | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Gusts, mph | under 25 | 25 to under 35 | 35 to under 45 | 45 to under 55 | 55 or more |
| Rain, in/hr | under 0.10 | 0.10 to under 0.25 | 0.25 to under 0.50 | 0.50 to 1.00 | over 1.00 |
| Snow, in/hr | under 0.5 | 0.5 to under 1.0 | 1.0 to under 2.0 | 2.0 to 3.0 | over 3.0 |

Don't round gusts: 34.6 is Moderate. Then change the gust level for the load:

| Gusts | 20,000 lb | 45,000 lb |
|---|---|---|
| 25 to under 35 | Moderate | Moderate |
| 35 to under 45 | High | **Severe** |
| 45 to under 55 | Severe | **No Travel** |
| 55 or more | No Travel | No Travel |

**B. Level of a checkpoint.** The worst of gusts, rain and snow. If a reading is missing it is Unknown, unless a reading we have is No Travel.

**C. Cause.** Name every condition at the worst level, in the order gusts, rain, snow. Mention the load only
if the load changed the gust level. Low says just "Low".

**D. Miles at each level.** Each checkpoint covers from halfway to the one before to halfway to the one after. The
first and last cover only their own side. Checkpoints at 0, 25, 50, 75 and 90 cover 12.5, 25, 25, 20 and 7.5 miles.
Add them up for each level. Show whole miles, halves rounded up, and "<1" for anything above 0 and under 1.

**E. Average risk.** Miles × level, added up, divided by all the miles, to one decimal. Low 1, Moderate 2, High 3,
Severe 4, Unknown 4, No Travel 5. Use the miles from D, because the ones on screen are already rounded.
If more than 25% of the miles are Unknown there is no average.

**F. Best route.** Leave out any route with No Travel miles, or with more than 25% Unknown. Then compare, moving on
only when there is a tie:

1. Severe and Unknown miles added together: the smaller number wins
2. High miles: the smaller number wins
3. Average risk, to one decimal: the lower one wins
4. Total time, rest included: the shorter one wins

Miles compare as shown: 0, then "<1", then 1, 2, 3. If two routes look tied on the first rule but one still wins, add up its miles from D before rounding.

**G. Forecast hour.** The first full hour at or after the arrival. 2:20 uses 3:00, and 3:00 uses 3:00.

**H. Slider hour that matches a checkpoint.** Leaving at 2:20 PM, slider hour 0 uses 3 PM, hour 1 uses 4 PM and so on.
Find the checkpoint's forecast hour with G, in the starting place's time zone, and count the hours after 3 PM.

**I. Rest.** 10 hours after every 11 hours of driving. Exactly 11 hours needs none. So 10.9 h has 0, 11.1 h has 10 and 41.4 h has 30.

**Colours:** Low green `#75bf87`, Moderate yellow `#fbcc33`, High orange `#f78902`, Severe red `#c01a1e`,
No Travel dark purple `#4f214c`, Unknown grey `#74787d`.

## Recorded at Stop 1

The owner ran these three trips on the Mac and said they worked. Nothing else was recorded for them.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| O-01 | RT-1 | Owner: plan Dallas to Austin | Routes appear | happy | real, before this session | passed by the owner, 26 December 2026 |
| O-02 | RT-1 | Owner: plan Denver to Salt Lake City | Routes appear | happy | real, before this session | passed by the owner, 26 December 2026 |
| O-03 | RT-1 | Owner: plan Los Angeles to New York | Routes appear | happy | real, before this session | passed by the owner, 26 December 2026 |

## V: Page and form, before any search

Free. Start with a fresh page. Keep the Network panel open.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| V-01 | PROJ-4 | Open `http://localhost:5173` | The heading "haulweather". The map area says "Enter a trip to see its routes here." The form shows | happy | free | pass: heading "haulweather", "Enter a trip to see its routes here.", form shown |
| V-02 | PROJ-4 | Open `http://localhost:5173/api/health` in another tab | `{"status":"ok"}` | happy | free | pass: `{"status":"ok"}`, asked for from the page rather than another tab |
| V-03 | WX-1 | Look at the checkpoint choice | Choices of 10, 25 and 50 miles, with 25 chosen | happy | free | Pass. 10, 25 and 50 miles, with 25 chosen |
| V-04 | IN-1 | Look at From and To | Both hints say "Address, city or ZIP" | happy | free | pass: both hints say "Address, city or ZIP" |
| V-05 | IN-2 | Look at Departure | It is empty and says "Local time at the starting place" | happy | free | pass: empty, with "Local time at the starting place" |
| V-06 | IN-3 | Look at Load | It says "Cargo only, in lb" | happy | free | pass: "Cargo only, in lb" |
| V-07 | IN-1 | Press Plan with everything empty | A message by From says "Pick a starting place from the list". To has its own message saying to pick a place. No `/api/` request | negative | free | fail, wording only: refused with no request and a message by each box, but both say "Type a place and pick it from the list", not Django's "Pick a starting place from the list" Then: Pass after the fix. Each box has Django's words: "Pick a starting place from the list", "Pick a destination from the list", "Enter the departure date and time" and "Enter a whole number from 0 to 50,000 lb". No request |
| V-08 | IN-2 | Same as V-07, look at Departure | A message by the box says to enter a date and time. No request | negative | free | pass: "Enter the departure date and time" by the box, no request |
| V-09 | IN-3 | Same as V-07, look at Load | A message by the box says how to fix it, with the limits 0 and 50,000 lb. No request | negative | free | pass: "Enter a whole number from 0 to 50,000 lb, like 42000" by the box, no request |
| V-10 | IN-3 | Load `60000`, press Plan | "Enter a load from 0 to 50,000 lb" by the box. No request. The box still says 60000 | negative | free | fail, wording only: refused with no request and the box still says 60000, but the message is "Enter a whole number from 0 to 50,000 lb, like 42000" Then: Pass after the fix. The box still says 60000 and the message is "Enter a whole number from 0 to 50,000 lb", now the same in the page and Django. It says "whole number" where the case expected "a load", because the message also has to explain why 12.5 is refused. No request |
| V-11 | IN-3 | Load `50001`, press Plan | Same message, no request | negative | free | fail, wording only: refused with no request, same message as V-10 Then: Pass after the fix, same as V-10. 50000 is accepted |
| V-12 | IN-3 | Load `-1`, press Plan | Same message, no request | negative | free | fail, wording only: refused with no request, same message as V-10 Then: Pass after the fix, same as V-10 |
| V-13 | IN-3 | Load `12.5`, press Plan | A message by Load, because only whole pounds are allowed. No request | negative | free | pass: the message asks for a whole number, no request |
| V-14 | PROJ-1 | Reload. Use only Tab, arrow keys, Space, Enter and typing to reach and change every box, then press Plan | Every box and the button can be reached and used, and you can see which one is active | happy | free | Pass. Tab reached every box in order, then Plan. Typing, arrow keys and Enter picked places, date, time and load, and Enter planned the trip. The Mac's own pop-up list for checkpoints can't be driven by the test tool, so that box was changed by typing "10" |

## L: Place list

Real: 1 lookup each, 11 in all. Type each text in From in one go, wait for the list, then clear the box.
Only our own words go in the result, such as "4 places, right one first".

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| L-01 | IN-1 | Type `dal` | 1 to 5 places, with Dallas, TX among them. No business names and no whole states | happy | real, 1 lookup | pass: 5 places, Dallas TX first, all towns |
| L-02 | IN-1 | Type `1500 Marilla St, Dallas` | That street address is in the list and can be picked | happy | real, 1 lookup | pass: 2 places, the street address first, and it could be picked |
| L-03 | IN-1 | Type `75201` | A place in Dallas, TX is in the list | happy | real, 1 lookup | pass: 5 places, all in Dallas, TX with that ZIP |
| L-04 | IN-1 | Type `Washington DC` | Washington, DC is in the list and can be picked | happy | real, 1 lookup | pass: 5 places, Washington DC first. Picking it not tried |
| L-05 | IN-1 | Type `Dallas TX` | "Dallas, TX" is not there twice with the same text. Two are allowed only if each names its county, like "Dallas, TX (Dallas County)" | negative | real, 1 lookup | fail: no two have the same text, but there are two Dallas entries and only one names its county Then: Kept as it is, on purpose. TomTom gives no county for the other Dallas, and the app doesn't make one up. Tested by test_places "test_with_no_county_the_text_stays_as_it_is". A small limit seen in the same list: two pieces of one street can show the same text, such as "Harrisburg Avenue, Lancaster, PA (Lancaster County)" twice |
| L-06 | IN-1 | Type `Texas` | The whole state is not in the list. Towns or streets with that word are fine | negative | real, 1 lookup | pass: 5 towns called Texas or Texas City, no whole state |
| L-07 | IN-1 | Type `Honolulu` | Nothing in Hawaii is in the list | negative | real, 1 lookup | pass: 5 streets, none in Hawaii |
| L-08 | IN-1 | Type `Toronto` | Nothing in Canada is in the list. Towns called Toronto in the US are fine | negative | real, 1 lookup | pass: 5 US towns, none in Canada |
| L-09 | IN-1 | Type `Walmart` | No shop is in the list. Streets with that name are fine | negative | real, 1 lookup | pass: 5 streets, no shop |
| L-10 | IN-1 | Type `qzxvkj wqpz` | "No match for 'qzxvkj wqpz'". No Retry | negative | real, 1 lookup | pass: "No match for 'qzxvkj wqpz'", no Retry |
| L-11 | IN-1 | After T3, change To to the same `Dallas, TX` as From. Press Plan | "The two places must be different" next to a place box. No "Finding truck routes" that carries on, and no new timing line in Django's terminal | negative | real, 1 lookup, no trip | Pass. "The two places must be different" by To, in 22 ms, so no search started. 1 lookup: the second one was already saved |

## T1: Denver to Salt Lake City, 45,000 lb

Real: 1 trip, 2 lookups, up to 520 places. From `Denver, CO`, To `Salt Lake City, UT`, tomorrow 2:20 PM, load `45,000`
with the comma, 25 miles. Leave the Network panel open from the start. Note the clock hour, for T2.

**Search and routes**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T1-01 | PROJ-4 | Press Plan and watch | "Finding truck routes", then "Looking for another route" only if fewer than 3 came back, then "Checking the weather". While it finds routes, the button says "Planning…" and is off, and Cancel shows. No percentage | happy | real | Pass. "Finding truck routes" (2.5 s) with "Planning…" off and Cancel, then "Checking the weather" (1.1 s), then Plan again. No percentage. TomTom gave 3 routes, so no backups were needed |
| T1-02 | IN-3 | Look at the first `/api/routes` request | It was accepted, with a load of 45000 and no comma | happy | real | Pass. Accepted (200), sent load 45000 with no comma |
| T1-03 | RT-1 | Count the routes | 3, named Route 1, Route 2 and Route 3. If fewer, a message says how many and why: "Only 2 distinct routes found. Other truck routes were too similar, much longer or left the US." | happy | real | Pass. 3 routes: Route 1, 2 and 3 |
| T1-04 | RT-1 | Look at the map | No route goes into Canada or Mexico | negative | real | Pass. All three stay in Colorado, Wyoming and Utah |
| T1-05 | IN-2 | Read the first checkpoint | Tomorrow's day, then "2:20 PM MST, 0 h after departure" | happy | real | Pass. "Mon 2:20 PM MST, 0 h after departure" |
| T1-06 | WX-1 | Select each route and read the miles in the list | 0, 25, 50 and so on, then the destination | happy | real | Pass. 0, 25, 50 … then the destination on all three, checked by the independent script |
| T1-07 | WX-1 | Read the last two miles of each list | The last one is the route's own length. The gap before it is 25 miles or less. The destination shows once and nothing is past it | negative | real | Pass. Route 1 ends 525, 535 (its own length), shown once. All three checked by the script |
| T1-08 | WX-2 | Compare the last checkpoint with the summary | Its "h after departure" equals the route's total hours. Arrival times never go backwards down the list | happy | real | Pass. Last checkpoint equals the total on all three (Route 1: 7.8 h). Times never go backwards |
| T1-09 | WX-2 | For each route, work out the rest from its driving hours (I) | A route with 11 h of driving or less has no 10-hour jump between checkpoints and total = driving. A longer one has 10 h of rest | negative | real | Pass. 7.8, 8.0 and 9.2 h of driving: no rest, total equals driving |

**Weather and risk**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T1-10 | WX-3 | Pick a checkpoint about halfway whose gusts change from hour to hour. Take its place and arrival from the `/api/routes` reply. Within the same clock hour, ask Open-Meteo for it from a terminal with the command below. Use G | The gusts, wind and snow in the list equal that hour's values. Rain equals `rain` plus `showers`. The time zone doesn't matter if you compare in UTC | happy | real, 1 place | Pass. Mile 250 of Route 3, arriving 02:32 UTC, so the 03:00 hour: 3.1 mph gusts, 3.1 mph wind, 0 rain, 0 snow in both. Weather is calm there, so T5 repeats this with stronger weather |
| T1-11 | WX-3 | In the same reply, look at the hour before, and at the hour for the departure | The app shows neither of them, where they differ from the right hour | negative | real, same reply | Pass. The hour before is 3.4 mph and the departure hour 7.8 mph. The app shows neither |
| T1-12 | RISK-1 | For every checkpoint on every route, work out the gust level (A), then B | Every level in the list matches | happy | real | Pass. All 66 checkpoints match the independent script |
| T1-13 | RISK-6 | Find gusts from 35 to under 45 | Severe, like "Severe: 40 mph gusts with a 45,000 lb load". Not High. (No Travel is right only if rain or snow is No Travel.) If there are none, "not run" and use T5 | happy | real | Not run: no gusts from 35 to 45 mph on arrival. Use T5 Then: Pass on T5. "Severe: 43 mph gusts with a 45,000 lb load" |
| T1-14 | RISK-6 | Find gusts from 25 to under 35 with Low rain and snow | Moderate, and the load is not mentioned: "Moderate: 28 mph gusts" | negative | real | Not run: no gusts from 25 to 35 mph on arrival. Use T5 Then: Pass on T5. "Moderate: 33.3 mph gusts", load not mentioned |
| T1-15 | MAP-2 | Read a Low checkpoint in the list | The level says just "Low". Gusts, sustained wind, rain and snow still show, like "18 mph wind" and "0.00 in/hr" | happy | real | Pass. Just "Low", with gusts, sustained wind, rain and snow under it |

```bash
curl -s "https://api.open-meteo.com/v1/forecast?latitude=LAT&longitude=LON&hourly=wind_gusts_10m,wind_speed_10m,rain,showers,snowfall&forecast_days=16&wind_speed_unit=mph&precipitation_unit=inch&timeformat=unixtime"
```

**Map and card**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T1-16 | MAP-1 | Look at the map when the weather is done | Every route is in view, coloured by risk with a dark outline. Place names are readable on top of the lines. The legend has 6 words: Low, Moderate, High, Severe, No Travel, Unknown | happy | real | Pass. All in view, dark outlines, names on top, 6 words in the legend |
| T1-17 | MAP-1 | Find two neighbouring checkpoints with different levels. Zoom in between them | The line changes colour halfway between them, with no gap. The colours match the two levels in the list | happy | real | Not run: all 66 checkpoints are Low. Use T5 Then: Pass on T5. Zoomed in: Severe, No Travel and Moderate meet between checkpoints with no gap. The miles per level match halfway changes |
| T1-18 | MAP-2 | Tap a checkpoint on the selected route | A small card on the map shows level, cause and arrival, like "Severe: 40 mph gusts with a 45,000 lb load" and "Mon 5:10 PM MST, 8 h after departure". The list has the same words | happy | real | Pass. "Low" and "Mon 8:32 PM MST, 6.2 h after departure" on the card and in the list. Causes are checked in T5 |
| T1-19 | MAP-2 | Close it. Zoom out until a circle is small. Click about 15 px beside it | The card for the nearest checkpoint opens | happy | real | Pass. A click about 15 px below the line opened the nearest checkpoint's card |
| T1-20 | MAP-2 | Click a spot more than 30 px from every checkpoint and route | No card opens. An open one closes | negative | real | Pass. A click far from every route closed the card and opened none |
| T1-21 | MAP-2 | Tap a checkpoint on another route | Its card opens. That route becomes the selected one on the map, in the list and in the map's summary | happy | real | Pass. Route 3 became selected on the map, in the list and in the map's summary |
| T1-22 | MAP-2 | Open a card and close it with its button. Open one and choose another route from the summaries | It closes both times | happy | real | Pass. Closed with its button, and by choosing another route |
| T1-23 | MAP-2 | Clear the Network panel. Open and close three cards | No `/api/` request | negative | real | Pass. No request while opening and closing cards |
| T1-24 | MAP-1 | With the mouse, drag the map and turn the wheel | The map moves and zooms without holding Cmd or Ctrl | happy | real | Pass. The wheel zoomed and the drag moved the map, with no key held |

**Heatmap and slider**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T1-25 | HEAT-1 | Look along all the routes | Solid coloured squares on both sides of every route, not only the selected one. Checkpoints are solid circles on top, no wider than a square. Roads, routes and names are above them | happy | real | Pass. Squares along all three routes, with roads, routes and names above them |
| T1-26 | HEAT-1 | Use the map's scale or two known towns to measure from a route to the furthest square's centre | About 25 miles or less. No squares far from every route | negative | real | Pass. By the map's scale, the furthest square near Vernal is about 24 miles from the route |
| T1-27 | HEAT-1 | Pick 3 checkpoints with different arrival times. Find each one's slider hour (H) and move there | The circle has the same colour as the route line there | happy | real | Pass. The script compared all 66 checkpoints at their own slider hour: no differences |
| T1-28 | HEAT-1 | Pick 3 points from `heatmap_grid` in the `/api/routes` reply: near the start, middle and end. Ask Open-Meteo for them with the command above. Work out their levels at slider hours 0, 24 and 48 with A, B and G | The 9 square colours match, and so do digits 1, 25 and 49 of each point's text in the `/api/heatmap` reply (1 Low to 5 No Travel, 0 Unknown) | happy | real, 3 places | Pass. All 49 hours of 3 points (147 levels) match Open-Meteo's own reply, with levels up to No Travel |
| T1-29 | HEAT-2 | Read the slider at 0, 24 and 48 | Tomorrow's date with "2:20 PM MST" and "0 h after departure". Then one day later and "24 h after departure". Then two days later and "48 h after departure" | happy | real | Pass. Mon, Dec 28, then Tue, Dec 29, then Wed, Dec 30, all 2:20 PM MST, with 0, 24 and 48 h |
| T1-30 | HEAT-2 | Look at the labels at hours 0 and 5 | "Weather at 2:20 PM", then "Weather at 7:20 PM". "Risk when you arrive" stays visible both times | happy | real | Pass. "Weather at 2:20 PM", then "Weather at 7:20 PM". "Risk when you arrive" stays |
| T1-31 | HEAT-2 | Drag the slider from 0 to 48. Record the screen | Squares and circles change at once. It moves in 1-hour steps and stops at 0 and 48 | happy | real | Pass. Dragged 0 to 48 in whole hours. It stops at 48 Then: Recorded on a later trip, Harrisburg to Philadelphia at 25 miles: 13 pictures, one every 4 hours from 0 to 48, joined into a video. The squares changed, the arrow keys moved it in whole hours, and the recommendation and route colours stayed the same. No request |
| T1-32 | HEAT-2 | Note the recommendation, summaries, list and route colours. Open a card. Drag the slider | None of them change, and the card stays open with the same words | negative | real | Pass. The results text was the same at 0, 5, 24 and 48, and the open card kept its words |
| T1-33 | HEAT-2 | Clear the Network panel. Drag the slider from end to end | No `/api/` request | negative | real | Pass. No request in any slider move |
| T1-34 | HEAT-2 | Click the slider and press the right and left arrow keys | It moves 1 hour each time | happy | real | Pass. 5 presses moved it to 5, and at 48 another press did nothing |

**Buttons and truck**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T1-35 | ADD-1 | Look at the buttons | Overall, Wind, Rain and Snow, in that order, with Overall on | happy | real | Pass |
| T1-36 | ADD-1 | Press Wind, Rain and Snow. Watch a checkpoint's circle at its own slider hour (H) | The colour is that condition's level by A. Wind includes the 45,000 lb load. Overall is the worst of the three | happy | real | Pass. The script compared wind, rain, snow and overall at all 66 checkpoints: no differences |
| T1-37 | ADD-1 | Clear the Network panel. Press all four buttons with a card open | No `/api/` request. The route line, card, list and recommendation don't change | negative | real | Pass. No request, and the results did not change |
| T1-38 | ADD-1 | Press Rain, then drag the slider | The squares follow the rain forecast, and Rain stays on | happy | real | Pass. Rain stayed on after moving the slider |
| T1-39 | ADD-2 | Drag the slider slowly from 0 to 48 | The truck starts at Denver at 0, follows the selected route and stops at Salt Lake City. It is drawn above everything else | happy | real | Pass. Seen at 0 (Denver), 5, 6, 8, 24 and 48 (Salt Lake City), on top of everything |
| T1-40 | ADD-2 | Pick a slider hour between two checkpoints' "h after departure" | The truck is between those two checkpoints | happy | real | Pass. Route 3 at hour 6: just before the checkpoint reached at 6.2 h |
| T1-41 | ADD-2 | Move to the first whole hour after the route's total time, then to 48 | The truck stays at Salt Lake City. "Arrives after the 48-hour forecast shown" does not show | negative | real | Pass. At Salt Lake City at 8, 24 and 48, with no message |
| T1-42 | ADD-2 | At a slider hour partway, select another route | The truck jumps to that route. No `/api/` request | happy | real | Pass. At hour 6 it moved from Route 3 to Route 2, with no request |

## T2: The same trip, 20,000 lb

**This trip was dropped.** Each result names what covers it.

Real: 1 trip, 0 lookups, up to 520 places. Straight after T1, change only the load to `20000` and press Plan.
Before that, write down T1's gusts and levels for one route.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T2-01 | IN-3 | Compare the same checkpoints with T1 | Where the gusts are the same, the levels differ only as in the load table in A. Rain and snow levels don't change | happy | real | Trip dropped on 27 December. Covered by back end RISK tests. A 10,000 lb trip with bad weather had 0 mismatches over 39 checkpoints |
| T2-02 | RISK-6 | Find gusts from 35 to under 45 with Low rain and snow | "High: 40 mph gusts", with no load. In T1 it was Severe | negative | real | Trip dropped. Covered by back end RISK tests. Harrisburg to Philadelphia, 10,000 lb: 44.5 mph is High, with no load named |
| T2-03 | RISK-5 | Find gusts from 45 to under 55 with rain and snow below Severe | "Severe: 50 mph gusts", with no load. Not No Travel. If there are none, "not run" | negative | real | Trip dropped. Covered by back end RISK tests. Checked on Harrisburg to Philadelphia at 10,000 lb |
| T2-04 | RISK-4 | Find every No Travel checkpoint on every route | Each has gusts of 55 mph or more, rain over 1.00 or snow over 3.0. None is No Travel for any other reason | negative | real | Trip dropped. Checked on T5 and Harrisburg to Philadelphia: 0 mismatches |
| T2-05 | RISK-1 | Find gusts just under a limit: 24.5 to 24.9, 34.5 to 34.9, 44.5 to 44.9 or 54.5 to 54.9 | The lower band, and the decimal shows. If there are none here or in T1 to T6, "not run" | negative | real | Trip dropped. Harrisburg to Philadelphia: 44.5 mph is High, and the decimal shows |
| T2-06 | HEAT-2 | Before pressing Plan, leave the slider at 20. After the new results, look at it | It is back at 0 | happy | real | Trip dropped. Covered by MapArea.test "starts at the new trip's departure, and never shows it the old hour" |
| T2-07 | PROJ-4 | Watch the page when Plan is pressed | The old routes, recommendation, card and heatmap go away at once | negative | real | Trip dropped. Covered by messages.spec "a new search clears the old results" |

## T3: Dallas to Austin, 45,000 lb

**This trip was dropped.** Its cases were run on the other trips, or are covered by the test each result names.

Real: 1 trip, 2 lookups, up to 200 places. Tomorrow 2:20 PM, 25 miles.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T3-01 | RT-1 | Press Plan and watch | "Finding truck routes", then grey routes marked "Checking weather" with a summary each, then colours | happy | real | Pass on T5: grey routes marked "Checking weather" with their summaries, then colours |
| T3-02 | WX-2 | Read the first and last checkpoints of each route | First: tomorrow's day, "2:20 PM CST, 0 h after departure". Last: the same hours as the route's total time | happy | real | Pass on T1. First "Mon 2:20 PM MST, 0 h after departure", last equal to the total |
| T3-03 | WX-2 | Read each route's driving and rest | Under 11 h of driving, so no rest is added. "Estimate. Leaves out shorter breaks." shows | negative | real | Pass on T1. No rest added. "Estimate. Leaves out shorter breaks." shows |
| T3-04 | REC-1 | Write each route's Severe, Unknown, High, average and total time. Work out the best with F | A card above the map names that route. If none can be recommended, it says so | happy | real | Pass on T1. The script's best route is Route 1, and so is the card's |
| T3-05 | REC-4 | Compare the reason with the summaries. The fastest route is the one with the shortest total time | If it is the fastest: "It is also the fastest route". If not: the extra hours, and the worst level it has fewer miles of, like "1.5 hours longer than the fastest route, avoids 10 Moderate miles". The hours and miles match the summaries | happy | real | Pass on T1. "It is also the fastest route" Then: Pass on T5 too. "1.4 hours longer than the fastest route, avoids 10 No Travel miles". Both numbers match the summaries |
| T3-06 | REC-3 | If no bad miles are avoided, read the reason | Like "1.6 hours longer, same Moderate miles, lower average risk (1.4 vs 1.6)", with both averages as in the summaries. If the reason is of another kind, "not run" | happy | real | Did not come up. Covered by test_recommendation "test_a_lower_average_is_all_that_is_better" |
| T3-07 | REC-4 | Read the whole reason | It never says "avoids … Low miles" or "avoids 0 miles". One mile is "1 Severe mile", not "miles" | negative | real | Pass on T1 |
| T3-08 | MAP-3 | Read each full summary | Name, miles, driving and rest time, total, extra time over the fastest, miles at each level, unknown miles and average risk with words, like "Average risk 1.5 of 5, between Low and Moderate" | happy | real | Pass on T1. Every part shows |
| T3-09 | MAP-3 | For each route, work out the miles at each level (D) and the average (E) | They match. The levels add up to the route's miles, give or take rounding | happy | real | Pass on T1. The script's miles per level and averages match |
| T3-10 | MAP-3 | Look for a bare number, a total under 0, or a level with a bit under 1 mile | The average never shows without words. A level with some miles never shows "0" | negative | real | Pass on T1. Always "1.0 of 5, Low" |
| T3-11 | MAP-3 | Read the summary on the map | At the top of the map: the selected route's total time, miles and average risk, like "3.4 h total, 196 miles, average risk 1.5 of 5, between Low and Moderate". Same numbers as the full summary | happy | real | Pass on T1. "7.8 h total, 535 miles, average risk 1.0 of 5, Low" |
| T3-12 | MAP-3 | Select each route in turn | The map's summary changes to that route each time | happy | real | Pass on T1, all three |
| T3-13 | MAP-1 | Look at the map before touching it | The recommended route is selected. It has a small "Recommended" tag where it is furthest from the others | happy | real | Pass on T1. The tag is on Route 1 near Cheyenne, furthest from the others |
| T3-14 | MAP-1 | Click another route's line, away from checkpoints | That line gets thicker and is drawn on top. The checkpoint list changes. The tag stays where it was | negative | real | Pass on T1. Zoomed in and clicked 60 px from any checkpoint: Route 3 selected, no card, tag did not move |
| T3-15 | REC-1 | Look at the order of the summaries | The order from F, recommended first. The names stay Route 1, 2 and 3 and may be out of order. Ruled-out routes are last | happy | real | Pass on T1. Order 1, 2, 3, the same as the script's Then: Pass on T5 too. Order 3, 1, 2: recommended first, ruled-out last |
| T3-16 | PROJ-4 | Look at Django's terminal | Two times for each search step: waiting and our own calculations. No place or address in those lines. Local Django also prints request addresses, which is expected | happy | real | Pass, read from Render's log on 27 December 2026: two times for each step, and no line with a place or a request address |

## T4: Chicago to Milwaukee, 45,000 lb

Real: 1 trip, 2 lookups, up to 100 places. 10 miles. **Departure: 30 minutes ago, in Chicago's time.**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T4-01 | IN-2 | Press Plan, then read the first checkpoint | The trip is accepted. The first arrival is the time now in Chicago, not 30 minutes ago, with "CST, 0 h after departure" | happy | real | Pass. Leaving 3:43 AM, planned at 4:13 AM. First arrival "Sun 4:13 AM CST, 0 h after departure" |
| T4-02 | RT-1 | Watch the steps | "Finding truck routes", then "Looking for another route" | happy | real | Pass. "Finding truck routes" for 2.8 s, "Looking for another route" for 0.9 s, then "Checking the weather" |
| T4-03 | RT-1 | Read the message about the number of routes | "Only 2 distinct routes found. Other truck routes were too similar, much longer or left the US." If TomTom gives 3 this time, write that and use X-14 | negative | real | Pass. 2 routes, with that exact message |
| T4-04 | WX-1 | Read the miles in each list | 0, 10, 20 and so on, then the destination | happy | real | Pass. 0, 10, 20 to 100, then 106 |
| T4-05 | HEAT-1 | Look at the circles | Each is solid, sits on top of the squares and is no wider than one of them | happy | real | Pass on T5 and the Harrisburg trip, where circles and squares had different colours. Here everything was Low |
| T4-06 | IN-2 | Afterwards, change Departure to 2 hours ago in Chicago and press Plan | "That time has passed. Pick a time from now on" by Departure. The other boxes keep their text. No new timing line in Django's terminal | negative | free, refused before TomTom | Pass. Refused in 10 ms, every box kept its text |
| T4-07 | IN-2 | Change Departure to 11 days from now and press Plan | "Pick a time in the next 10 days" by Departure. No new timing line | negative | free, refused before TomTom | Pass. Refused in 6 ms with "Pick a time in the next 10 days" |

If T4-06 or T4-07 starts a real search, press Cancel and count it as a real trip.

## T5: A trip with bad weather today, 45,000 lb

Real: 1 trip, 2 lookups, up to 250 places. 10 miles. Pick it from today's warnings on `https://www.weather.gov`: high wind first,
then heavy snow or rain. Choose two towns no more than 200 miles apart on both sides of the warning, such as Cheyenne to Casper, WY.
Leave so that the truck is there at the worst time. Write the trip and departure here.
**If a level doesn't come up, write "not run" and why. The unit tests cover it.**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T5-01 | RISK-4 | Find gusts of 55 mph or more | "No Travel: 56 mph gusts". The load is not mentioned | happy | real | Pass. Cheyenne to Casper, 27 Dec, 12:30 PM MST. "No Travel: 55.3 mph gusts" on the card and in the list. Open-Meteo: 55.3 mph for that hour, 43.8 the hour before |
| T5-02 | RISK-5 | Find gusts from 45 to under 55 | "No Travel: 50 mph gusts with a 45,000 lb load" | happy | real | Pass. "No Travel: 46.3 mph gusts with a 45,000 lb load". Open-Meteo: 46.3 mph for that hour, 36.9 the hour before |
| T5-03 | RISK-6 | Find gusts from 35 to under 45 | "Severe: 40 mph gusts with a 45,000 lb load", with any rain or snow that is also Severe named after it | happy | real | Pass. "Severe: 39.6 mph gusts with a 45,000 lb load", 14 checkpoints |
| T5-04 | RISK-2 | Find rain of 0.10 in/hr or more, here or on any trip | The level is at least the rain level from A. Rain is named only if it is at the worst level | happy | real | Pass on an extra trip: Harrisburg to Philadelphia, 28 Dec, 5:30 PM EST, 10,000 lb. 9 checkpoints with 0.10 in/hr or more, all Moderate or worse. Gusts were worse, so rain isn't named. Rain as the named cause didn't come up: covered by the back end tests |
| T5-05 | RISK-2 | Find rain above 0 and under 0.10, here or on any trip | Rain doesn't raise the level and isn't named as the cause | negative | real | Pass on Harrisburg to Philadelphia. 26 checkpoints with light rain, none raised or named |
| T5-06 | RISK-3 | Find snow of 0.5 in/hr or more, here or on any trip | The level is at least the snow level from A. Snow is named only if it is at the worst level | happy | real | Pass on Harrisburg to Philadelphia. 2 checkpoints, 0.61 and 0.66 in/hr. One compared with Open-Meteo: 0.13 rain and 0.61 snow in both. Gusts were worse, so snow isn't named |
| T5-07 | RISK-3 | Find snow above 0 and under 0.5, here or on any trip | Snow doesn't raise the level, and isn't added to rain: compare one with Open-Meteo's reply if the places allow | negative | real | Pass. 5 checkpoints with light snow, none raised. One compared with Open-Meteo: snow 0.496 in both, and 0 rain in both Then: Pass on Harrisburg to Philadelphia too, 11 more checkpoints |
| T5-08 | REC-1 | Find a route with any No Travel miles, even "<1" | It is never recommended, even if it is the fastest or has the fewest Severe miles. It is listed after the others, with its reason | negative | real | Pass. Route 1 is the fastest but has 10 No Travel miles, so Route 3 is recommended. Route 1 and 2 are last, each with "Ruled out because it has … No Travel miles" |
| T5-09 | REC-1 | If every route has No Travel miles, read the card | "No safe route for this departure time", a reason for each, and "Try another departure time". No "Recommended" tag. The routes are listed, fewest No Travel miles first | negative | real | Not run: Route 3 has no No Travel miles. Covered by X-29 and X-30, and by the back end test no_safe_route |
| T5-10 | MAP-1 | Look at the colours | Severe is red and No Travel is dark purple. You can tell them apart, and the legend names both | happy | real | Pass, with one weak spot: a No Travel stretch of route over No Travel squares is hard to see, seen here west of Cheyenne. Then: every route now has a thin light edge. Tested by mapLayers.test and looked at in pictures of made-up trips, not on this trip again |

If today has no No Travel miles, X-29 and X-30 show the page's side with made-up weather, marked "faked". They don't prove the rule.

## T6: Los Angeles to New York, the one long trip

Real: 1 trip, 2 lookups, about 1,150 places. 45,000 lb, 50 miles, tomorrow 2:20 PM. Check the running count first.
Note the two times in Django's terminal for each step.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| T6-01 | PROJ-4 | Press Plan and watch for 15 seconds | After 10 seconds, "Long trips can take 30 seconds or more" is added, if it is still finding routes | happy | real | Pass. Added after 10.0 s. Routes took 14.1 s in all |
| T6-02 | PROJ-4 | Watch until the heatmap shows | If it has to wait: "Getting the rest of the weather in 40 seconds", counting down, then it carries on by itself. The number may differ | happy | real | Pass. "Getting the rest of the heatmap in 53 seconds" counted down and it finished by itself. The routes and their weather were already on screen |
| T6-03 | WX-2 | For each route, work out the rest from the driving hours (I) | It matches, like "41.4 h driving + 30 h rest", and total = driving + rest | happy | real | Pass. "42.3 h driving + 30 h rest", "43 h driving + 30 h rest" and "45.9 h driving + 40 h rest". Totals 72.3, 73 and 85.9 h |
| T6-04 | WX-2 | Read the "h after departure" down the list | It jumps by more than 10 h across 11 h, 32 h and 53 h after departure. No checkpoint has a time inside a rest: 11 to 21, 32 to 42 or 53 to 63, ends not counted | happy | real | Pass. 10.7 to 21.3, 31.5 to 42.2 and 52.9 to 63.5 h. Nothing inside a rest |
| T6-05 | WX-2 | Read the zones down the list | They go from PST to EST, and the day is on every one. The last reads EST | happy | real | Pass. PST, MST, CST, EST, from Mon to Thu. The last is "Thu 5:37 PM EST" |
| T6-06 | WX-1 | Read the miles | 0, 50, 100 and so on, then the destination | happy | real | Pass. 0, 50 to 2,800, then 2,821 |
| T6-07 | HEAT-1 | Look by the map | "The heatmap is approximate on long trips. Zoom in for more detail." | happy | real | Pass |
| T6-08 | HEAT-1 | Zoom in on some checkpoints | No circle is wider than one square | negative | real | Pass |
| T6-09 | ADD-2 | Move the slider from 9 to 23, one step at a time | The truck moves up to 11, stays in the same place from 11 to 21, and has moved on at 22 | happy | real | Pass. Moved up to 11, same place at 11, 16 and 21, moved on by 23 |
| T6-10 | ADD-2 | Move from 31 to 43 | It stays in the same place from 32 to 42 | negative | real | Pass. Same place at 32 and 42, moved on by 44 |
| T6-11 | ADD-2 | Look at the message, then move to 48 | "Arrives after the 48-hour forecast shown". The truck is not at New York | negative | real | Pass. At 48 the truck is by Chicago, with "Arrives after the 48-hour forecast shown" |
| T6-12 | MAP-1 | Look at the whole trip zoomed out | Every line is thin with a dark outline, and the heatmap still shows on both sides. Zooming in makes the lines thicker | happy | real | Pass |
| T6-13 | MAP-3 | Read the map's summary | Total time includes rest, and miles have a comma, like "71.4 h total, 2,790 miles, …" | happy | real | Pass. "72.3 h total, 2,821 miles, average risk 1.1 of 5, between Low and Moderate" |
| T6-14 | PROJ-4 | Note the times from Django's terminal for routes, backups if any, weather and heatmap | Two times each. Write them here. They replace the ones not noted at Stop 1, so ask the owner to read them out | happy | real | Seen from the page: routes 14.1 s, weather 2.1 s, heatmap 5.3 s and then 3.2 s. Django's own two times were read from Render's log instead, on the same trip with 40,000 lb. They are in Q31 |

## C: Which rule decided

No extra cost. Use the numbers from T1 to T6. For each trip, write each route's Severe plus Unknown, High, average and total
time, then the first rule that separates the best two routes that aren't ruled out.
**If no trip was decided by a rule, write "not run" and why.**

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| C-01 | REC-1 | A trip where Severe plus Unknown miles differ | The route with fewer is recommended | happy | real, shared | Pass on Harrisburg to Philadelphia. Severe miles 83, 93 and 102: the route with 83 is recommended |
| C-02 | REC-1 | A trip where the fastest route has more Severe plus Unknown miles | The fastest is not recommended | negative | real, shared | Pass on Harrisburg to Philadelphia. Route 1 is the fastest, with 93 Severe miles, and loses to Route 3 with 83 |
| C-03 | REC-2 | A trip tied on Severe plus Unknown, where High miles differ | The route with fewer High miles is recommended | happy | real, shared | Did not come up. Covered by test_recommendation "test_then_fewest_high_miles_even_when_every_later_rule_disagrees" |
| C-04 | REC-2 | A trip where one route has fewer High miles but more Severe plus Unknown | It is not recommended | negative | real, shared | Pass on Harrisburg to Philadelphia. Route 1 has fewer High miles (13, not 23) but more Severe, so it loses |
| C-05 | REC-3 | A trip tied on both, where the averages differ | The lower average is recommended, even if it takes longer | happy | real, shared | Did not come up. Covered by test_recommendation "test_then_lowest_average_even_when_the_time_disagrees" |
| C-06 | REC-3 | A trip where one route has the lower average but more Severe or High miles | It is not recommended | negative | real, shared | Did not come up. Covered by test_recommendation "test_fewest_severe_miles_even_when_every_later_rule_disagrees" |
| C-07 | REC-4 | A trip tied on all three | Of the tied routes, the one with the shortest total time is recommended. If no other route is faster, the reason says "It is also the fastest route" | happy | real, shared | Pass on T1. All three tie on the first three rules, and the shortest time wins with "It is also the fastest route" |
| C-08 | REC-4 | A trip where the fastest route loses on an earlier rule | It is not recommended, and the reason gives the extra hours | negative | real, shared | Pass on Harrisburg to Philadelphia. "0.5 hours longer than the fastest route, avoids 10 Severe miles" |

## R: Spare trip

Only if a retest trip is left at the end.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| R-01 | IN-2 | Dallas to Fort Worth, 50 miles, leaving 9 days and 23 hours from now | Accepted. The first arrival is the time typed. The weather is there for every checkpoint | happy | real, 1 retest trip | Pass. 6 Jan 2027, 3:25 AM, 9 days and 23 hours ahead. First arrival "Wed 3:25 AM CST, 0 h after departure". Weather for all 6 checkpoints, 0 mismatches. Every step under 1 s |

## X: Faked replies

All free. **Every result here is marked "faked".** These cases show what the page does with a reply. They
don't prove a risk or ranking rule, because a faked reply already has its levels.

**Before each case:** reload the page, paste the fake kit from the end of this file into the console, and wait for `'faked'`. Then run the
line in "Fake" and fill in the form. The kit answers every `/api/` request itself, so nothing can reach Django.

**The faked trip:** type `madeup` in From and pick "Madeup Start, TX". Type `madeup` in To and pick "Madeup End, OK". Tomorrow 2:20 PM, load `20000`, 25 miles.
Unless a case says otherwise, all requests succeed: 3 routes, Route 2 recommended. `fake.count('/api/routes')` gives the number of requests so far, and
`fake.log` lists what was sent.

**Form**

| ID | Requirement | Fake and steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| X-01 | IN-1 | Type `ma` in From. Wait 2 seconds. Run `fake.count('/api/places')` | 0. Then type `deup` quickly: 1, not one for each letter | negative | free | Covered by PlaceField.test "sends nothing and shows no list" and "sends 1 request for dall typed quickly". Also seen by hand in L |
| X-02 | IN-1 | Type `madeup` in From but pick nothing. Press Plan. Then pick a place, change one letter and press Plan again | "Pick a starting place from the list" both times. `fake.count('/api/routes')` is 0 | negative | free | Covered by TripForm.test "asks for a pick when a place was typed, or edited after picking" |
| X-03 | PROJ-4 | `fake.set('/api/places', fake.slow(4, {body: {places: []}}))`. Type `madeup` | "Searching…", then "No match for 'madeup'" | happy | free | Covered by messages.spec "each step of a search says so" |
| X-04 | PROJ-4 | Places: 502. `fake.set('/api/places', fake.fail(502, 'places_failed', "Can't search places right now"))`. Type `madeup`. Wait 10 seconds, go to another tab and come back. Then press Retry | "Can't search places right now" with Retry. The count stays 1 until Retry, then 2 | negative | free | Covered by messages.spec "the place search is down", PlaceField.test "sends a failed search once, and once more on Retry" |
| X-05 | PROJ-4 | `fake.offline(true)`. Type `madeup`. Then `fake.offline(false)`, wait 5 seconds and press Retry | "You're offline" with Retry. Nothing is sent by itself. Retry shows the two places | negative | free | Pass, faked. Nothing sent by itself in 3 seconds, 1 request on Retry, both places listed |
| X-06 | PROJ-4 | Places: 429. `fake.set('/api/places', fake.fail(429, 'limit_reached', "You've reached today's limit. Try again in about 3 hours."))`. Type `madeup` | "You've reached today's limit. Try again in about 3 hours." No error number | negative | free | Covered by messages.spec "the daily limit has no Retry" (routes, same message), PlaceField.test for a failed search |
| X-07 | IN-3 | Load `12,000`. Press Plan. Look at the `/api/routes` entry in `fake.log` | Accepted. It sent `load_lb` 12000 | happy | free | Pass, faked. Sent 12000 |
| X-08 | IN-3 | Plan with load `0`. Then plan with `50,000` | Both accepted. They sent 0 and 50000 | happy | free | Pass, faked. Sent 0 and 50000 |
| X-09 | IN-2 | Look at the `/api/routes` entry in `fake.log` after a Plan | `departure_local` is the time as typed, like `2026-12-28T14:20`, with no zone | happy | free | Pass, faked. Sent "2026-12-28T14:20" |
| X-10 | IN-2 | Routes: 400. `fake.set('/api/routes', fake.fail(400, 'invalid', "2:30 AM doesn't exist on March 14, because the clocks go forward", 'departure_local'))`. Press Plan | That sentence shows by Departure. Every box keeps its text | negative | free | Covered by messages.spec "a time that the clocks skip" |

**Finding routes**

| ID | Requirement | Fake and steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| X-11 | PROJ-4 | `fake.set('/api/routes', fake.slow(14, fake.routes()))`. Press Plan twice. Watch at 9 and 11 seconds | One request. "Planning…" is off, Cancel shows, and the step is "Finding truck routes". "Long trips can take 30 seconds or more" is not there at 9 seconds, and is at 11 | happy | free | Covered by SearchProgress.test "says that long trips take a while at 10 seconds, not 9", App.test "sends one request when Plan is pressed twice". Also seen on T6 |
| X-12 | RT-1 | Default fakes. Press Plan | "Looking for another route" never shows. `fake.count('/api/routes/backups')` is 0 | negative | free | Pass, faked. 0 backup requests in 3 searches |
| X-13 | RT-1 | `fake.set('/api/routes', fake.routes(['route-1', 'route-2'], {needs_backups: true}))` and `fake.set('/api/routes/backups', fake.slow(4, fake.backups(['route-3'], null)))`. Press Plan | "Looking for another route" for 4 seconds, with `fake.count('/api/weather')` at 0. Then 3 routes and the weather | happy | free | Covered by useTripSearch.test "shows the first routes while it asks for backups, then joins the new ones", useTripSearch.weather.test "waits for the backups, and covers theirs too". Seen for real on T4 |
| X-14 | RT-1 | As X-13, but the backups answer is `fake.backups([], 'Only 2 distinct routes found. Other truck routes were too similar, much longer or left the US.')` and the weather is `fake.weather('good', ['route-1', 'route-2'])` | That sentence shows with 2 routes. The recommendation still comes. No Retry | negative | free | Covered by messages.spec "only 2 of 3 routes". Seen for real on T4 |
| X-15 | PROJ-4 | As X-14, but the backups fail: `fake.fail(502, 'routes_failed', "Couldn't get routes")` | "Couldn't look for another route. Showing the 2 we found." No Retry. The weather and recommendation follow. The backups were asked for once | negative | free | Covered by messages.spec "the search for another route failed", form.spec "keeps the first routes when the backups fail, and says so" |
| X-16 | RT-1 | Routes: 422. `fake.set('/api/routes', fake.fail(422, 'no_route', 'No truck route between these places'))` | That sentence, no Retry, no routes. The form keeps its text and Plan works again. This stands in for the "no truck road" check | negative | free | Covered by messages.spec "no truck route has no Retry" |
| X-17 | RT-1 | Routes: 422. `fake.fail(422, 'leaves_us', 'No truck route that stays in the US')` | That sentence, no Retry, no routes | negative | free | Covered by messages.spec "every route leaves the US has no Retry" |
| X-18 | PROJ-4 | Routes: 502, then good. `fake.set('/api/routes', fake.fail(502, 'routes_failed', "Couldn't get routes"), fake.routes())`. Press Plan. Wait 10 seconds. Change the load to `30000`, then press Retry | "Couldn't get routes" with Retry. The count stays 1 until Retry. Retry sends the trip as planned, with `load_lb` 20000, and works | negative | free | Pass, faked. 1 request until Retry, 2 after. The Retry sent 20000, not the new 30000 |
| X-19 | PROJ-4 | Routes: 429, with the same message as X-06 | The limit message shows, with when to try again. The form keeps its text | negative | free | Covered by messages.spec "the daily limit has no Retry" |
| X-20 | PROJ-4 | Routes: 500. `fake.fail(500, 'server_error', 'Something went wrong on our side')` | That sentence with Retry. No code or number | negative | free | Covered by messages.spec "something unexpected, and Retry asks for the routes again" |
| X-21 | PROJ-4 | `fake.set('/api/routes', fake.never)`. Press Plan, wait 3 seconds, press Cancel | The search stops, the request is marked `cancelled` in `fake.log`, no error shows, and every box keeps its text. Plan works again | happy | free | Pass, faked. Stopped, marked cancelled, no error, boxes kept, Plan on |
| X-22 | PROJ-4 | `fake.set('/api/routes', fake.slow(6, fake.routes()))`. Press Plan, press Cancel at 2 seconds, wait until 10 | No routes appear late | negative | free | Pass, faked. No routes came late |
| X-23 | PROJ-4 | `fake.set('/api/routes', fake.slow(6, fake.routes()))`. Press Plan, then change the load to `30000` while it searches. When it finishes, press Plan again | The first search carries on, and its weather request has `load_lb` 20000. The second sends 30000 | happy | free | Pass, faked. First sent 20000, second sent 30000 |
| X-55 | WX-1 | Default fakes. After the results, note the checkpoint list. Change the checkpoint choice to 50 miles and wait 3 seconds. Then press Plan | Nothing is sent and the list stays the same until Plan. Then the new `/api/routes` entry in `fake.log` has `interval_miles` 50. (The kit always answers with 25-mile checkpoints, so check only what was sent.) | negative | free | Pass, faked. Nothing sent in 3 seconds and the same list. Then 50 was sent |

**Weather and recommendation**

| ID | Requirement | Fake and steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| X-24 | MAP-3 | `fake.set('/api/weather', fake.slow(20, fake.weather('good')))`. Press Plan. Tap a checkpoint and read the map's summary | "Checking the weather". Routes are grey. The full summaries, map summary and card say "Checking weather", and the card has the arrival time. No recommendation and no tag | negative | free | Covered by messages.spec "each step of a search says so", MapArea.test "says Checking weather until the weather is there". Seen for real on T5 |
| X-25 | MAP-1 | As X-24. While it waits, select Route 3. Then let it finish | Route 3 stays selected. The "Recommended" tag is on Route 2 | negative | free | Covered by recommendation.spec "keeps ... when chosen before the weather" |
| X-26 | WX-3 | `fake.set('/api/weather', fake.waiting(8), fake.weather('good'))`. Press Plan and touch nothing | "Getting the rest of the weather in 8 seconds", counting down. No levels, average, recommendation or heatmap request. Then it asks again by itself and finishes | happy | free | Pass, faked. Counted down, no recommendation or heatmap request, then finished by itself with the 2nd request |
| X-27 | WX-3 | Four refusals: `fake.set('/api/weather', fake.waiting(3, true), fake.waiting(3, true), fake.waiting(3, true), fake.waiting(3, true))` | After 3 waits, "The weather service is busy" with Retry. Exactly 4 weather requests, then no more. Repeat with 3 refusals and then `fake.weather('good')`: it finishes with no message | negative | free | Covered by messages.spec "the weather is still refused after 3 waits", useWaitingQuery.test "gets there after three refusals" |
| X-28 | PROJ-4 | `fake.set('/api/weather', fake.busy('Try again in about 40 minutes'), fake.weather('good'))`. Press Plan. Then press Retry | "The weather service is busy" and "Try again in about 40 minutes". Routes stay, grey. No recommendation, no heatmap request. Retry sends only the weather: the routes count stays 1 | negative | free | Pass, faked. Routes stay, no recommendation, no heatmap request. Retry finished it |
| X-29 | REC-1 | `fake.set('/api/weather', fake.weather('noSafe'))` | "No safe route for this departure time", a reason for each route and "Try another departure time". List order: Route 3, 2, 1. Route 3 is selected. No tag | negative | free | Pass, faked. Route 3, 2, 1, Route 3 selected, no tag |
| X-30 | REC-1 | `fake.set('/api/weather', fake.weather('mixed'))` | "No route can be recommended", not "No safe route". A reason for each. Route 1, with No Travel miles, is last. No tag | negative | free | Pass, faked. Route 2, 3, 1, no tag |
| X-31 | REC-4 | `fake.set('/api/weather', fake.weather('fastest'))` | Route 1 is recommended and "It is also the fastest route" shows | happy | free | Pass, faked. |
| X-32 | REC-1 | `fake.set('/api/weather', fake.weather('someMissing'))` | Route 2 is recommended, with "avoids 75 Severe miles" and "Weather is missing for 25 miles of this route". Its summary has "Average risk 1.7 of 5, between Low and Moderate. 25 unknown miles counted as Severe" and "Weather missing for 25 of 110 miles". Severe and unknown miles are separate | happy | free | Pass, faked. Both reasons and "between Low and Moderate" |
| X-33 | WX-3 | As X-32. Open Route 2's checkpoint at mile 50 | Grey, with "Unknown: no wind, rain or snow forecast". Its readings say "Missing". No Retry, and no "Try leaving earlier" | negative | free | Pass, faked. Grey, 4 readings say "Missing", no Retry |
| X-34 | MAP-3 | `fake.set('/api/weather', fake.weather('allMissing'))` | Every route, and the map's summary, says "Not enough weather data" and never an average. No recommendation, tag or Retry. All lines are grey | negative | free | Pass, faked. 3 summaries and the map say "Not enough weather data" |
| X-35 | WX-3 | Stands in for Seattle to Miami leaving in 10 days. Departure 9 days and 23 hours from now. `fake.set('/api/weather', fake.weather('pastForecast'))` | The last checkpoints are grey with "Unknown: no wind, rain or snow forecast". "The forecast doesn't reach the end of this trip. Try leaving earlier." shows. No Retry | negative | free | Pass, faked. The sentence shows, 1 grey checkpoint on Route 1 |
| X-36 | PROJ-4 | `fake.set('/api/weather', fake.slow(6, fake.broken), fake.weather('good'))`. Press Plan. When the routes appear, run `fake.offline(true)`. After the message, run `fake.offline(false)` and press Retry | "You're offline" with Retry. The routes stay, with no recommendation. Retry sends only the weather, and it finishes | negative | free | Pass, faked. Routes stay. Retry sent only the weather |
| X-37 | PROJ-4 | Weather: 500. `fake.set('/api/weather', fake.fail(500, 'server_error', 'Something went wrong on our side'))` | That sentence with Retry. The routes stay. No recommendation | negative | free | Covered by checkpointCard.spec "shows only the arrival when the weather failed", errorMessage.test "uses the server's message" |
| X-38 | PROJ-4 | `fake.set('/api/weather', fake.never)`. Press Plan. When the routes show, press Cancel | The routes are cleared and the form keeps its text. | happy | free | Pass, faked. Routes cleared, boxes kept, Plan on |
| X-39 | MAP-2 | Default fakes. Open a card, then press Plan again | The card closes | negative | free | Covered by MapArea.test "closes with a new search" |

**Heatmap**

| ID | Requirement | Fake and steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| X-40 | HEAT-1 | `fake.set('/api/heatmap', fake.slow(10, fake.heatmap()))`. Press Plan | The recommendation shows first. "Loading the heatmap…" shows with the slider and buttons off. You can still select routes and open cards. Then squares appear and the controls turn on | happy | free | Covered by messages.spec "each step of a search says so", MapArea.test "is there with the map, and off until the heatmap is" |
| X-41 | HEAT-1 | `fake.set('/api/heatmap', fake.broken, fake.heatmap())`. Then press Retry | "Couldn't load the heatmap" on the map with Retry. The results stay. Retry sends only the heatmap: the weather and routes counts stay 1. Then squares appear | negative | free | Covered by heatmap.spec "keeps the results when it fails, and Retry asks only for the heatmap" |
| X-42 | HEAT-1 | `fake.set('/api/heatmap', fake.slow(6, fake.broken), fake.heatmap())`. During "Loading the heatmap…", run `fake.offline(true)`. Then `fake.offline(false)` and Retry | "You're offline" with Retry for the heatmap. The results stay. Retry works | negative | free | Pass, faked. Results stay, slider off. Retry sent only the heatmap |
| X-43 | HEAT-1 | `fake.set('/api/heatmap', fake.busy('Try again in about 40 minutes'))` | "The weather service is busy" and the time, with Retry. The recommendation and routes stay | negative | free | Pass, faked. Recommendation and routes stay |
| X-44 | HEAT-1 | `fake.set('/api/heatmap', fake.waiting(8), fake.heatmap())` | A countdown from 8 with the slider off, then squares, with nothing pressed | happy | free | Covered by MapArea.test "counts down a wait". Seen for real on T6 |
| X-45 | HEAT-1 | `fake.set('/api/routes', fake.routes(undefined, {heatmap_grid: fake.grid(true)}))`. Compare with the default fakes | "The heatmap is approximate on long trips. Zoom in for more detail." shows. With the default fakes it doesn't | negative | free | Covered by heatmap.spec "says it is approximate, and moves nothing". Seen for real on T6 |
| X-46 | HEAT-2 | Default fakes. Move the slider to 0, 8, 24, 40 and 48 on Overall | All squares and circles turn Moderate, High, Severe, Unknown, Moderate | happy | free | Covered by heatmap.spec "the slider changes the squares and circles, and not the lines" |
| X-47 | ADD-1 | The same hours on Wind, Rain and Snow | Wind: Low, Low, Severe, Unknown, Low. Rain: Low, High, Low, Low, Low. Snow: Moderate every time | happy | free | Covered by heatmap.spec "each button shows its own levels at the hour, and not on the lines". Seen for real on Harrisburg to Philadelphia |
| X-48 | ADD-1 | `fake.set('/api/heatmap', fake.never)`. Click Wind | The buttons are off and nothing changes | negative | free | Covered by HeatmapButtons.test "is off until the heatmap is ready" |
| X-49 | ADD-2 | Default fakes, Route 2 (2.5 h). Slider at 0, 1, 2, 3 and 48. Then select Route 1 at hour 1 | At the start, then 40% and 80% of the way, then at the end for 3 and 48. On Route 1 it is halfway. No request | happy | free | Covered by truckMarker.spec "drives along the selected route with the slider, and asks for nothing". Seen for real on T1 and T6 |

**Map**

| ID | Requirement | Fake and steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| X-50 | MAP-1 | `fake.background('fail')`. Press Plan. Then `fake.background('ok')` and Retry | "Map background failed" with Retry, on a plain background. Routes, squares and circles are still drawn in the right colours. "©TomTom" and "Weather data by Open-Meteo.com" show under the map. Retry brings the background back and the colours stay | negative | free | Covered by messages.spec "the map background failed", heatmap.spec "draws the heatmap when the background is blocked" |
| X-51 | MAP-1 | `fake.background('never')`. Press Plan and time it | The same message after about 10 seconds, with the routes drawn | negative | free | Covered by map.spec "draws the routes at once while the style takes over 10 seconds" |
| X-52 | MAP-1 | `fake.noWebgl()`. Press Plan | "Your browser can't draw the map. The routes are still listed on this page." The recommendation, summaries and checkpoint list still work | negative | free | Covered by map.spec "says so without WebGL2, and the rest of the page still works" |
| X-53 | MAP-1 | Default fakes. Look under the map | "©TomTom" and "Weather data by Open-Meteo.com" are visible, plus the background's own credits | happy | free | Pass. Seen on every trip |
| X-54 | MAP-1 | One route: `fake.set('/api/routes', fake.routes(['route-1'], {needs_backups: true}))`, `fake.set('/api/routes/backups', fake.backups([], 'Only 1 distinct route found. Other truck routes were too similar, much longer or left the US.'))` and `fake.set('/api/weather', fake.weather('fastest', ['route-1']))` | One route, with the tag at its middle, and the message about 1 route | happy | free | Covered by messages.spec "only 1 of 3 routes" |

## P: Playwright at phone size (Task B.3)

All free, with made-up replies. 375 px wide unless it says otherwise.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| P-01 | PROJ-1 | Open the page before a search, at 375 and 1280 px | Every box is visible, nothing is cut off, and the page doesn't scroll sideways | happy | free | Pass. sizes.spec "everything fits from an empty form to an open card" at 375 and 1280 px, with a picture of each |
| P-02 | PROJ-1 | Results at 375 px | From top to bottom: form, recommendation, map with its controls, full summaries, checkpoints. No sideways scrolling | happy | free | Pass. sizes.spec at 375 px and results.spec "puts the map above the lists". The picture shows the order: form, recommendation, map with its controls, summaries, checkpoints |
| P-03 | PROJ-1 | Results at 1280 px | The map sits beside the rest. Nothing is cut off | happy | free | Pass. sizes.spec at 1280 px and results.spec "puts the map beside the lists". One picture showed the map in a corner of its box. That was the picture-taking: Chrome made the window 1 px wide for about 15 ms, and the map was right again within 60 ms. Measured 12 times |
| P-04 | PROJ-1 | Long texts: the longest reasons, a card with three causes, nothing recommended | Text wraps. Nothing is cut off or covers something else | negative | free | Pass. recommendation.spec "nothing on the map covers anything" with the longest reason and cause, checkpointCard.spec "covers nothing" with a card of three causes, and sizes.spec "everything fits with nothing recommended" |
| P-05 | PROJ-1 | Measure every button | At least 44 px tall. The Clear (×) in the place boxes was 28 px in Run 1 | negative | free | Pass, after a fix in Feature 8. Every button is at least 44 px tall, and Clear is now 44 by 44 px (was 28). sizes.spec measures all of them |
| P-06 | MAP-2 | Open a card. Also tap 22 px and 23 px from a checkpoint | The card fits, and doesn't cover the legend or controls. 22 px opens it and 23 px doesn't | happy | free | Pass. checkpointCard.spec "reaches 22 px and no further" and "covers nothing at 375 x 667 px" |
| P-07 | MAP-3 | Look at the map's summary with a card open | It doesn't cover the legend, the map buttons or the card | negative | free | Pass. recommendation.spec "nothing on the map covers anything", with a card open |
| P-08 | ADD-1 | Press each of the four buttons, one screenshot each | The buttons fit in one row, and the legend is visible | happy | free | Pass. heatmap.spec "each button shows its own levels at the hour" and "the buttons and slider fit, and move nothing" |
| P-09 | HEAT-2 | Drag the slider by touch | It moves. Both labels, the day and time, and the hours after departure are visible | happy | free | Pass. truckMarker.spec "follows a finger or a mouse along the slider", and the labels in heatmap.spec |
| P-10 | PROJ-4 | One screenshot for every loading state and all 16 error rows in the spec, sections 11 and 12 | The words match the spec. Retry is there only where the spec has it. Messages have `role="alert"` or `role="status"` | negative | free | Pass. messages.spec: all 16 rows and every loading state at 375 px, with the words, Retry and announcement checked and a picture of each |
| P-11 | MAP-1 | Block only the background's tiles, then allow them and press Retry | "Map background failed" with Retry. The routes and heatmap are still drawn. Retry brings the map back. The console fake can't do this, because the map loads tiles outside the page | negative | free | Pass. map.spec "keeps the routes when the tiles are blocked, and Retry brings the background back" and heatmap.spec "draws the heatmap when the background is blocked" |
| P-12 | MAP-1 | Slow the map's code down | The form can be used before the map arrives. "Loading the map…" shows in the map area | happy | free | Pass. map.spec "shows the form before the map code arrives" and messages.spec "the map is loading" |
| P-13 | MAP-1 | 390 px, trips shaped like Los Angeles–New York and Denver–Salt Lake City | Zoomed far out, the line is about 1.2 px, or 2.5 with its dark outline. Close in, about 4 and 7. The other routes are thinner than the selected one | happy | free | Pass. Pictures at 390 px, looked at by eye. The widths are tested in mapLayers.test |
| P-14 | HEAT-1 | The same two in red, green and blue colour-blindness modes, with some Unknown squares | All six colours can be told apart, on the squares and the line. The legend has the words | happy | free | Pass, by eye. All six can be told apart on the squares and the line in the three modes. Low and Unknown are the closest pair without red or green. The legend has the words |

## H: Real phone

For the owner, after the launch deploy, because `localhost` isn't on the phone. These count against the live app, not this session.

The owner ran all of them on 27 December 2026 on a Pixel phone, on the live app, with a Los Angeles to New York trip open. No recording was kept. No iPhone has been tried.

| ID | Requirement | Steps | Expected result | Type | Cost | Result |
|---|---|---|---|---|---|---|
| H-01 | PROJ-1 | Owner: drag one finger up and down on the map | The page scrolls, the map doesn't move, and "Use two fingers to move the map" shows | negative | real, live app | Pass, 27 December 2026: the page scrolled and the message showed |
| H-02 | MAP-1 | Owner: use two fingers to move and pinch the map | The map moves and zooms | happy | real, live app | Pass, 27 December 2026: moved and zoomed smoothly |
| H-03 | MAP-1 | Owner: tap a route with one finger | It is selected | happy | real, live app | Pass, 27 December 2026: the other route was selected |
| H-04 | MAP-2 | Owner: tap near a small checkpoint with a thumb | The nearest one's card opens | happy | real, live app | Pass, 27 December 2026: the card opened |
| H-05 | IN-2 | Owner: open the empty Departure box | The phone's date and time picker opens and fills the box | happy | real, live app | Pass, 27 December 2026: the picker opened and filled the box |
| H-06 | PROJ-1 | Owner: turn the phone sideways with results open | Nothing is cut off and the map still works | happy | real, live app | Pass, 27 December 2026: nothing cut off, and the map still worked |
| H-07 | HEAT-2 | Owner: drag the slider with a thumb | It moves smoothly and the page doesn't scroll instead | happy | real, live app | Pass, 27 December 2026: smooth, and the page stayed still |

## Where each check is covered

**Cases for each requirement**

| Requirement | Happy | Negative | Total | On real trips or lookups |
|---|---|---|---|---|
| IN-1 | 5 | 10 | 15 | 11 |
| IN-2 | 6 | 4 | 10 | 4 |
| IN-3 | 5 | 5 | 10 | 2 |
| RT-1 | 7 | 6 | 13 | 8 |
| WX-1 | 4 | 2 | 6 | 4 |
| WX-2 | 5 | 2 | 7 | 7 |
| WX-3 | 2 | 4 | 6 | 2 |
| RISK-1 | 1 | 1 | 2 | 2 |
| RISK-2 | 1 | 1 | 2 | 2 |
| RISK-3 | 1 | 1 | 2 | 2 |
| RISK-4 | 1 | 1 | 2 | 2 |
| RISK-5 | 1 | 1 | 2 | 2 |
| RISK-6 | 2 | 2 | 4 | 4 |
| REC-1 | 4 | 5 | 9 | 6 |
| REC-2 | 1 | 1 | 2 | 2 |
| REC-3 | 2 | 1 | 3 | 3 |
| REC-4 | 3 | 2 | 5 | 4 |
| MAP-1 | 12 | 6 | 18 | 9 |
| MAP-2 | 7 | 3 | 10 | 8 |
| MAP-3 | 5 | 4 | 9 | 6 |
| HEAT-1 | 8 | 6 | 14 | 7 |
| HEAT-2 | 8 | 2 | 10 | 8 |
| PROJ-1 | 5 | 3 | 8 | 2 |
| PROJ-4 | 12 | 13 | 25 | 6 |
| ADD-1 | 5 | 2 | 7 | 4 |
| ADD-2 | 5 | 3 | 8 | 7 |
| **Total** | **118** | **91** | **209** | **124** |

**"How to check it" steps**

| Feature | Step | Cases |
|---|---|---|
| 0 | 1 and 2, set up and start both servers | Owner's step, before the session. V-01 and V-02 show it worked |
| 0 | 3, heading | V-01 |
| 0 | 4, health address | V-02 |
| 1 | 1, `dal` | L-01 |
| 1 | 2, nonsense place | L-10 |
| 1 | 3, empty form | V-07, V-08, V-09 |
| 1 | 4, load of 60000 | V-10 |
| 1 | 5, offline and Retry | X-05 (faked) |
| 1 | 6, phone size | P-01 |
| 2 | 1, Dallas to Austin | T3-01, O-01 |
| 2 | 2, first and last arrival | T3-02 |
| 2 | 3, tap another route | T3-14 |
| 2 | 4, Denver to Salt Lake City | T1-03, O-02 |
| 2 | 5, Chicago to Milwaukee | T4-02, T4-03 |
| 2 | 6, long trip and rest | T6-01, T6-03, T6-04, O-03 |
| 2 | 7, Cancel | X-21 (faked) |
| 2 | 8, two times in the terminal | T3-16, T6-14 |
| 3 | Render check | Not browser testing: `localhost` only. The owner's results are in Q31 |
| 4 | 1, colours and legend | T1-16 |
| 4 | 2, card and list, "Low" | T1-18, T1-15 |
| 4 | 3, tap beside one | T1-19 |
| 4 | 4, checkpoint on another route | T1-21 |
| 4 | 5, Open-Meteo's own gusts | T1-10 |
| 4 | 6, lose the connection | X-36 (faked) |
| 4 | 7, 20,000 lb | T2-01, T2-02, T2-03 |
| 5 | 1, recommendation card | T3-04 |
| 5 | 2, reason against summaries | T3-05 |
| 5 | 3, tag stays, summary changes | T3-14, T3-12 |
| 5 | 4, No Travel route last | T5-08, or X-29 and X-30 (faked) |
| 5 | 5, Seattle to Miami | X-35 (faked) |
| 6 | 1, squares | T1-25, T1-26 |
| 6 | 2, drag the slider | T1-31, T1-32 |
| 6 | 3, labels, day and time | T1-29, T1-30 |
| 6 | 4, card stays the same | T1-32 |
| 6 | 5, approximate message | T6-07, T6-02 |
| 6 | 6, lose the connection | X-42 (faked) |
| 7 | 1, buttons | T1-36, T1-37 |
| 7 | 2, truck moves | T1-39 |
| 7 | 3, rest and 48 hours | T6-09, T6-11 |
| 7 | 4, another route | T1-42 |

**Other Stop 1 checks:** a street address L-02, tapping a route T3-14, fewer than 3 routes T4-03, no truck road X-16, and the
Los Angeles to New York times T6-14.

## Unclear

The documents disagree or don't say. Where a case touches one of these, it checks only what is certain.

"Requirements" is `docs/requirements.md`, "spec" is the design spec and "plan" is the build plan. Numbers are lines.

| # | What is unclear | Where |
|---|---|---|
| 1 | The map's route summary is a line along the map's top edge, not drawn over the map. Elsewhere it is "on the map" | Requirements 389 to 393, against requirements 314 and spec 223 |
| 2 | What a heatmap failure says. "Couldn't load the heatmap" is the fallback, but a server error would show the server's "Something went wrong on our side" instead. X-41 uses a lost connection for this reason | Spec 304, plan 903, against plan 234 and 378 |
| 3 | The exact words for an empty To, an empty Departure and an empty or part-pound Load | Plan 402 and 498 |
| 4 | Whether "Planning…" and Cancel stay while the weather and heatmap load. Cancel during the weather has an answer for now, but the heatmap isn't mentioned | Spec 274 and 284, requirements question 3 of Stop 2 |
| 5 | Whether a new search sets the heatmap button back to Overall. Only the slider is said to reset | Spec 265, plan 916 |
| 6 | The exact words with 1 route: "1 distinct route found" and "Showing the 1 we found" | Spec 300, plan 501 |
| 7 | What the summary says when there is no rest: "+ 0 h rest" or nothing | Spec 92, plan 557 |
| 8 | Whether the 10 seconds run from pressing Plan or from each step, and whether the message can show while the weather loads | Spec 278, plan 521 and 572 |
| 9 | The label's example is "Weather at 2 PM" in one place and "Weather at 2:20 PM" in the others. Cases use the second | Requirements 172, spec 255, plan 914 |
| 10 | The plan says negative cases are free, but a nonsense place and the other refused places need a real lookup | Plan 1036, against plan 401 |
| 11 | Some phone checks were already tried on the live app and worked, but the plan says everything except the three trips starts as "not run". H-01, H-02, H-03, H-05 and H-06 stayed "not run" until they were run again after the launch deploy | Requirements 342 to 345, against plan 1047 |
| 12 | Whether the daily limit message has Retry. The spec says only "Try later" | Spec 298, plan 380 |
| 13 | What a weather request that fails outright says. The spec says the busy message, but a server error has its own. A lost connection while the browser thinks it is online has no words | Spec 308 and 312, plan 234 |
| 14 | How many places Los Angeles to New York needs. About 1,150 in one place, 345 checkpoints plus the grid in another, and 1,530 to 1,700 for coast to coast at 10 miles. The budget uses 1,150 | Plan 1034, 1107 and 1207 |
| 15 | Whether the 48-hour message follows the selected route or shows if any route is that long | Spec 258 to 260, plan 954 |
| 16 | The words of the headline when a route is recommended, and of a ruled-out route's reason in its summary | Plan 209 and 211, spec 194 to 198 |

## The fake kit

Paste all of it into the console after a reload. It follows the shapes in section 3 of the build plan. If
the shapes there change, change this too. Texts the plan doesn't give, such as "Route 2 is recommended", are made up here.

- `fake.set(address, answer, answer, …)` gives the answers in order, and the last one repeats.
- `fake.weather(kind)`: `good`, `fastest`, `someMissing`, `allMissing`, `pastForecast`, `noSafe` or `mixed`.
- `fake.never` never answers. `fake.broken` is a lost connection. `fake.slow(seconds, answer)` waits first.

```js
(() => {
  const realFetch = window.fetch.bind(window);
  const queues = {}, log = [];
  let background = 'ok', offline = false;
  const depart = new Date(Date.now() + 86400000);
  depart.setUTCHours(20, 20, 0, 0);
  const plusHours = (h) => new Date(+depart + h * 3600000);
  const text = (date, options) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', ...options })
    .format(date).replace(/\u202f/g, ' ');
  const clock = { hour: 'numeric', minute: '2-digit' };
  const one = (n) => String(Math.round(n * 10 + 1e-6) / 10);
  const miles = (n) => (n === 0 ? '0' : n < 1 ? '<1' : String(Math.floor(n + 0.5)));
  const START = [-97, 33], END = [-97, 34.45];

  // Three made-up routes: [name, miles, hours, how far it bends sideways in degrees]
  const SHAPES = { 'route-1': ['Route 1', 100, 2, 0], 'route-2': ['Route 2', 110, 2.5, 0.5], 'route-3': ['Route 3', 130, 3, -0.5] };
  const at = (id, share) => [START[0] + SHAPES[id][3] * Math.sin(Math.PI * share), START[1] + (END[1] - START[1]) * share];
  const stops = (id) => {
    const total = SHAPES[id][1], list = [];
    for (let m = 0; m < total; m += 25) list.push(m);
    return [...list, total];
  };
  const edges = (id) => {
    const s = stops(id);
    return [0, ...s.slice(1).map((m, i) => (m + s[i]) / 2), SHAPES[id][1]];
  };
  const route = (id) => {
    const [name, total, hours] = SHAPES[id], edge = edges(id);
    return {
      id, name, distance_miles: total, driving_seconds: hours * 3600, rest_seconds: 0,
      distance_text: `${total} miles`, time_text: `${hours} h driving + 0 h rest`, total_text: `${hours} h total`,
      checkpoints: stops(id).map((mile, i) => {
        const [longitude, latitude] = at(id, mile / total), h = (hours * mile) / total;
        const line = [0, 1, 2, 3, 4].map((k) => at(id, (edge[i] + ((edge[i + 1] - edge[i]) * k) / 4) / total));
        const when = `${text(plusHours(h), { weekday: 'short' })} ${text(plusHours(h), { ...clock, timeZoneName: 'short' })}`;
        return { mile, latitude, longitude, arrive_at: plusHours(h).toISOString(), mile_text: `Mile ${mile}`,
          arrival_text: `${when}, ${one(h)} h after departure`, line };
      }),
      rests: [], arrives_after_slider: false,
      truck_positions: Array.from({ length: 49 }, (_, h) => at(id, Math.min(1, h / hours))),
    };
  };
  const extra = { 'route-1': 'Fastest route', 'route-2': '0.5 hours longer than the fastest', 'route-3': '1 hour longer than the fastest' };
  const grid = (approximate) => {
    const step = approximate ? 0.4 : 0.2, points = [];
    for (let x = -490; x <= -480; x += step * 5) for (let y = 164; y <= 174; y += step * 5) points.push([x / 5, y / 5]);
    return { spacing_degrees: step, is_approximate: approximate, points };
  };
  const routes = (ids = ['route-1', 'route-2', 'route-3'], more = {}) => ({ body: {
    depart_at: depart.toISOString(), search_hour: new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString(),
    origin_time_zone: 'America/Chicago', needs_backups: false, route_count_note: null, credit: '©TomTom',
    slider_steps: Array.from({ length: 49 }, (_, h) => ({
      day_time_text: text(plusHours(h), { weekday: 'short', month: 'short', day: 'numeric', ...clock, timeZoneName: 'short' }),
      time_text: text(plusHours(h), clock) })),
    routes: ids.map(route), extra_time_texts: extra, heatmap_grid: grid(false), ...more } });
  const backups = (ids, note) => ({ body: { routes: ids.map(route), extra_time_texts: extra, route_count_note: note, heatmap_grid: grid(false) } });

  // Weather. Levels are one letter per checkpoint: L M H S N(o Travel) U(nknown). The load is meant to be 20,000 lb.
  const LEVEL = { L: ['low', 1, 'Low'], M: ['moderate', 2, 'Moderate: 28 mph gusts'], H: ['high', 3, 'High: 38 mph gusts'],
    S: ['severe', 4, 'Severe: 50 mph gusts'], N: ['no_travel', 5, 'No Travel: 56 mph gusts'],
    U: ['unknown', 4, 'Unknown: no wind, rain or snow forecast'] };
  const GUST = { L: '12 mph gusts', M: '28 mph gusts', H: '38 mph gusts', S: '50 mph gusts', N: '56 mph gusts', U: 'Missing' };
  const WORDS = ['', 'Low', 'Moderate', 'High', 'Severe', 'No Travel'];
  const score = (id, letters) => {
    const edge = edges(id), total = SHAPES[id][1], sum = { N: 0, S: 0, H: 0, M: 0, L: 0, U: 0 };
    [...letters].forEach((x, i) => { sum[x] += edge[i + 1] - edge[i]; });
    const average = Object.entries(sum).reduce((a, [x, m]) => a + m * LEVEL[x][1], 0) / total, shown = (Math.round(average * 10 + 1e-6) / 10).toFixed(1);
    const words = Number.isInteger(+shown) ? WORDS[+shown] : `between ${WORDS[Math.floor(+shown)]} and ${WORDS[Math.ceil(+shown)]}`;
    const known = sum.U / total <= 0.25, line = `verage risk ${shown} of 5, ${words}`;
    return {
      id, average_text: known ? `A${line}${sum.U ? `. ${miles(sum.U)} unknown miles counted as Severe` : ''}` : 'Not enough weather data',
      short_average_text: known ? `a${line}` : 'Not enough weather data',
      miles_by_level: Object.entries(sum).map(([x, m]) => ({ level: LEVEL[x][0], miles_text: miles(m) })),
      missing_text: sum.U ? `Weather missing for ${miles(sum.U)} of ${total} miles` : null,
      ruled_out_text: sum.N ? `Ruled out: ${miles(sum.N)} No Travel miles` : known ? null : `Ruled out: weather is missing for ${miles(sum.U)} of ${total} miles`,
      checkpoints: [...letters].map((x) => ({ level: LEVEL[x][0], cause_text: LEVEL[x][2], gust_text: GUST[x],
        wind_text: x === 'U' ? 'Missing' : '10 mph wind', rain_text: x === 'U' ? 'Missing' : '0.00 in/hr', snow_text: x === 'U' ? 'Missing' : '0.00 in/hr' })),
    };
  };
  const NONE = 'No route can be recommended', AGAIN = 'Try another departure time';
  const LATE = "The forecast doesn't reach the end of this trip. Try leaving earlier.";
  // [levels for routes 1, 2, 3], list order, recommended route, headline, reasons, forecast note
  const WEATHER = {
    good: [['MMMMM', 'LLMLLL', 'LLHLLLL'], [2, 1, 3], 2, 'Route 2 is recommended', ['0.5 hours longer than the fastest route, avoids 75 Moderate miles']],
    fastest: [['LLLLL', 'LLMLLL', 'LLHLLLL'], [1, 2, 3], 1, 'Route 1 is recommended', ['It is also the fastest route']],
    someMissing: [['LSSSL', 'LLULLL', 'LLSSLLL'], [2, 3, 1], 2, 'Route 2 is recommended', ['0.5 hours longer than the fastest route, avoids 75 Severe miles', 'Weather is missing for 25 miles of this route']],
    allMissing: [['UUUUU', 'UUUUUU', 'UUUUUUU'], [1, 2, 3], null, NONE, ['Every route: weather is missing for more than a quarter of its miles', AGAIN]],
    pastForecast: [['LLLLU', 'LLLLUU', 'LLLLLUU'], [1, 3, 2], 1, 'Route 1 is recommended', ['It is also the fastest route', 'Weather is missing for 13 miles of this route'], LATE],
    noSafe: [['LNNNL', 'LLNNLL', 'LLNLLLL'], [3, 2, 1], null, 'No safe route for this departure time', ['Route 1: 75 No Travel miles', 'Route 2: 50 No Travel miles', 'Route 3: 25 No Travel miles', AGAIN]],
    mixed: [['LLNLL', 'LUUULL', 'LUUUULL'], [2, 3, 1], null, NONE, ['Route 1: 25 No Travel miles', 'Route 2: weather is missing for 75 of its 110 miles', 'Route 3: weather is missing for 100 of its 130 miles', AGAIN]],
  };
  const weather = (kind, ids = ['route-1', 'route-2', 'route-3']) => {
    const [levels, order, best, headline, reasons, note = null] = WEATHER[kind];
    return { body: {
      status: 'done', route_order: order.map((n) => `route-${n}`).filter((id) => ids.includes(id)), runs_past_forecast_note: note,
      recommendation: { route_id: best && `route-${best}`, headline, reasons, tag_checkpoint_index: best && 2 },
      routes: ids.map((id) => score(id, levels[id.at(-1) - 1])) } };
  };

  // Heatmap: every place has the same level at each hour, so the whole map changes together.
  const hours = (f) => Array.from({ length: 49 }, (_, h) => f(h)).join('');
  const wind = (h) => (h >= 40 && h < 48 ? 0 : h >= 24 && h < 32 ? 4 : 1), rain = (h) => (h >= 8 && h < 16 ? 3 : 1);
  const DIGITS = { overall: hours((h) => (wind(h) === 0 ? 0 : Math.max(wind(h), rain(h), 2))), wind: hours(wind), rain: hours(rain), snow: hours(() => 2) };
  const heatmap = () => ({ body: (sent) => {
    const fill = (list) => Object.fromEntries(Object.entries(DIGITS).map(([k, d]) => [k, list.map(() => d)]));
    return { status: 'done', grid: fill(sent.grid_points), checkpoints: fill(sent.checkpoints) };
  } });

  const fail = (status, code, message, field) => ({ status, body: { code, message, ...(field && { field }) } });
  const waiting = (seconds, refused = false) => ({ body: { status: 'waiting', wait_seconds: seconds, was_refused: refused } });
  const busy = (retry = null) => ({ body: { status: 'busy', message: 'The weather service is busy', retry_text: retry } });
  const never = { never: true }, broken = { broken: true };
  const slow = (seconds, answer) => ({ ...answer, wait: seconds });
  const set = (path, ...answers) => { queues[path] = answers; };

  set('/api/places', { body: { places: [
    { label: 'Madeup Start, TX', latitude: START[1], longitude: START[0], state_code: 'TX' },
    { label: 'Madeup End, OK', latitude: END[1], longitude: END[0], state_code: 'OK' }] } });
  set('/api/routes', routes());
  set('/api/routes/backups', backups([], null));
  set('/api/weather', weather('good'));
  set('/api/heatmap', heatmap());

  const pause = (ms, signal) => new Promise((done, stop) => {
    const abort = () => stop(new DOMException('Cancelled', 'AbortError'));
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort);
    if (ms !== Infinity) setTimeout(done, ms);
  });
  window.fetch = async (input, init) => {
    const url = new URL(input?.url ?? input, location.href);
    if (url.hostname.endsWith('openfreemap.org') && background !== 'ok') {
      if (background === 'never') await pause(Infinity, init?.signal ?? input?.signal);
      throw new TypeError('Failed to fetch');
    }
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    const request = new Request(input, init), sent = request.method === 'POST' ? await request.json() : null;
    const entry = { time: new Date().toLocaleTimeString(), path: url.pathname, query: url.search, sent };
    log.push(entry);
    if (offline) throw new TypeError('Failed to fetch');
    const queue = queues[url.pathname];
    if (!queue) throw new TypeError(`No fake for ${url.pathname}`);   // never reaches Django
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    try { await pause(answer.never ? Infinity : (answer.wait ?? 0) * 1000, request.signal); }
    catch (error) { entry.cancelled = true; throw error; }
    if (answer.broken) throw new TypeError('Failed to fetch');
    const body = typeof answer.body === 'function' ? answer.body(sent) : answer.body;
    return new Response(JSON.stringify(body), { status: answer.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  window.fake = {
    log, set, routes, backups, weather, heatmap, grid, fail, waiting, busy, never, broken, slow,
    count: (path) => log.filter((entry) => entry.path === path).length,
    background: (state) => { background = state; },                    // 'ok', 'fail' or 'never'
    offline: (on) => {
      offline = on;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !on });
      window.dispatchEvent(new Event(on ? 'offline' : 'online'));
    },
    noWebgl: () => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
    },
  };
  return 'faked';
})();
```

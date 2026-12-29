# Taiwan Weather (Scriptable widget)

English · [繁體中文](README.zh-TW.md)

A self-calibrating forecast for Taiwan on your iPhone, with no Mac or App Store needed (and on Android, see below).

**How it beats a single forecast**
1. **CWA 鄉鎮預報** for your district + **7 models** (JMA 5 km MSM, ECMWF IFS 9 km, ECMWF AIFS, ICON, GFS, UKMO, CMA) via Open-Meteo.
2. **Live correction**: the nearest CWA automatic station's reading pulls the next ~4 h toward reality; if it's raining there now, near-term rain chance is raised.
3. **On-device learning**: every run logs each source's forecast; later runs verify them against station observations, then
   - remove each source's systematic bias (e.g. "GFS is +1.5° here"), and
   - weight sources by their real error at your location (separately for 0–6 h, 6–24 h, 24–48 h, and for rain chance).
   Starts from sensible priors (CWA trusted most) and adapts over ~1–2 weeks.

> Apple doesn't allow plug-ins for the built-in Weather app, so this lives in Home-Screen / Lock-Screen widgets, and tapping
> a widget opens a full view modelled on the Weather app (see below).

## Setup (about 10 minutes)

1. **Get a CWA API key** (free): <https://opendata.cwa.gov.tw/userLogin> → 加入會員 (register) → 氣象會員登入, then
   開發指南 → 使用說明 → 取得授權碼. Copy the `CWA-...` key.
2. **Install [Scriptable](https://apps.apple.com/app/scriptable/id1405459188)** (free) on your iPhone.
3. **Put the short script on the phone**: open Scriptable → `+` → paste the contents of
   [`TaiwanWeather-loader.js`](TaiwanWeather-loader.js) (about 75 lines) → tap the title and name it `TaiwanWeather`.
   At its first run it downloads the full `TaiwanWeather.js` from this repository (branch `main`) and keeps it on the
   phone next to the forecasts. After that, updates come by themselves: each time the app opens, it asks GitHub for a
   new version and uses it from the next time. Widgets run the copy kept on the phone, with no download.
   Everything is kept on the phone, never in iCloud.
   **If Scriptable crashes as it opens** and your iCloud storage is full (seen on iOS 27), it can't keep its scripts in
   iCloud Drive. Turn iCloud off for Scriptable only: Settings → your name → iCloud → See All → Scriptable (perhaps inside
   iCloud Drive). It then keeps its scripts on the phone. This changes only that iPhone.
4. **Run it once inside Scriptable** (online, for the download): paste the API key when asked (stored in the iOS Keychain), and allow location access. You'll see the full view.
   If CWA rejects the key (e.g. a typo), running the script in the app again offers to replace it.
5. **Add widgets**: long-press the Home Screen → `+` → Scriptable → pick Small / Medium / Large → edit widget → Script: `TaiwanWeather`.
   Lock Screen: customise → add Scriptable (circular / rectangular / inline) → same script.
   To show a fixed place instead of where you are, type its township in the widget's **Parameter** field, e.g.
   `臺南市東區` (or a township name found only once in Taiwan, e.g. `花蓮市`); tapping that widget opens it. If you
   saved places in that township, the widget shows the first of them, so it can be a spot pinned on the map (Places,
   below).
6. In iOS Settings → Privacy → Location Services → Scriptable → choose **"While Using the App or Widgets"**.

**Widgets:** Small shows now, condition, today's high/low and the next rain; Medium adds 8 hours (every 2 h);
Large shows 24 hours and tomorrow. Lock Screen: temperature and next rain. Active CWA warnings (特報) replace the
bottom line.

**Next rain** (the widgets' rain line and the hourly card's first sentence): the first hour within 24 hours with a
20 % chance or more, with its chance (e.g. "Rain ~15:00 (30%)"); when rain becomes likely (50 %+) within 3 hours
after that, the line names that hour instead, and the card says both. "No rain next 24h" only when every hour is
under 20 %. A forecast alone never says it is raining: "Rain now" only when the nearest station reports rain,
otherwise "Rain likely 60%" or "Rain chance 30%". The "Rain soon" notification waits for 50 %. In the full view,
the hourly card follows the radar for the coming hour (see Next hour below).

**Your township** comes from Apple's geocoder when its names match CWA's, else from the nearest of CWA's 368
township forecast points, until the geocoder answers on a later refresh; the in-app view says which.
**Outside Taiwan**, My Location shows no forecast: the full view and the widgets say so (saved places still show
theirs), nothing is downloaded for it, and no notifications are sent. Far from Taiwan that needs no network; near
Kinmen and Matsu the geocoder's country decides, since 廈門 is nearer Kinmen's township centres than Taiwan's
mountains are to theirs. Learning data stays on the phone (not iCloud).
**Data use:** about 5 KB per widget refresh, plus CWA's full station list (~75 KB) once a week. Opening the full view
adds about 1 MB: the map, the radar images, and three 降雨雷達 images (about 250 KB each) for the next hour, or
three of CWA's composite (about 200 KB each) where it uses that. Playing the 降雨雷達 tab adds about 4 MB.

### Faster learning (optional)
Widgets ask iOS for a new forecast every 10 minutes, but iOS decides: usually every 15–60 min, depending on its daily budget. The open full view refreshes itself every 5–10 min. The model learns from every run, so more runs means faster calibration. In **Shortcuts → Automation**, add a few "Time of Day" automations (e.g. every 2–3 h) that *Run Script → TaiwanWeather*, set to run immediately.

## The full view
Tapping a widget (or running the script in Scriptable) opens a page laid out like the iPhone Weather app. Widgets
set their own tap link, so this works whatever their **When Interacting** option says, also after Scriptable was
closed. The page opens at once on the last saved forecast (marked "Updating…") and redraws, where you were
scrolled, when the new one is in:
- now, today's high/low, and CWA warnings (特報) for your county;
- a one-line outlook and the next 24 hours, with sunrise and sunset;
- ten days: today and tomorrow from the blend, later days from CWA's 1-week township forecast and Open-Meteo
  (CWA counts double), with bars on the ten days' temperature range;
- a rain radar map (CWA's radar composite over OpenStreetMap, darkened at night) with your position;
- tiles for air quality (US AQI, CAMS model via Open-Meteo), UV, sunrise/sunset, wind (with Beaufort force), rainfall,
  feels-like (Steadman's formula, as CWA's 體感溫度), humidity and dew point, visibility, pressure, and the moon;
- "How this forecast is made": each source's temperature error at your location (samples, bias), the learning above.
- **Tap any card or tile for its details**, as in the Weather app: the hourly card or a day in the ten-day list opens
  that day hour by hour, with the other days and conditions a tap away (Conditions, Precipitation, Wind, Feels
  like, Humidity, Visibility, Pressure, UV index). Each shows the day's headline, a 24-hour chart (touch it and move
  along to read each hour), a summary ("High 28° around 12:00, low 22° around 01:00…") and what the measure means.
  Air quality has 5 days by the hour with each pollutant; Sunrise and sunset the sun's path, first and last light
  and the daylight; the Moon its phase, moonrise and moonset (within about 2 minutes of almanacs), the next full and
  new moons and a 4-week calendar; Next hour a larger chart and a jump to the 降雨雷達; a warning CWA's full text
  and the areas it covers. The radar card has a full-screen button; in full screen a ✕ at the top right, where the
  page's own top begins, brings it back.

Scriptable always shows its own bar (with Close) above a page it presents; its API has no way to hide it
(`WebView.present` only takes `fullscreen`, which the full view already uses), so the page's own buttons sit below it.
  Where the hours come from, best first: CWA wherever it forecasts them, i.e. today and tomorrow from the blend
  above, and feels-like, humidity, dew point and wind from its township forecast for about 3 days (the next hours
  lean toward the station's reading); then Open-Meteo (later days, rain amounts, gusts, pressure, visibility, UV).
  Later days' hours are fitted to the high, low and rain chance in the ten-day list, and every day's UV to its peak
  there, so a day's sheet always agrees with its row. Air quality is CAMS via Open-Meteo; warning texts CWA's
  W-C0033-002.
- **Places**: swipe left or right between My Location and saved places (dots at the bottom show where you are), or
  use the chips at the top; **＋ Add** searches all 368 townships, or **📌 Pin on the map** saves an exact spot: move
  the map under the pin, and the spot gets its township's CWA forecast, with the models, the station and the radar at
  the spot itself (its chip is marked 📌; a spot outside Taiwan isn't added). Places on either side load ahead, so swipes are
  instant; a place not loaded within a second shows its last saved forecast (or its name) until the new one is in.
  Radar, warnings and the station list are downloaded once for all places. Each saved place keeps its own forecast
  history, so it learns its own source errors.
- **Settings**: English / 中文, and notifications for My Location: rain starting within the hour (at most every 3
  hours, not while it's already raining) and each new CWA warning. **Send a test** sends one now and arms a second
  for the next widget refresh, to check that widgets may notify. A new language applies to the full view at once and
  to iPhone widgets at their next refresh: iOS decides when, and a script can't ask. (Scriptable's "Refresh All
  Widgets" action in Shortcuts can, by opening Scriptable.)
- **No internet**: the last forecast stays, marked as such, or the page says so if there's none; each problem is
  said once, in the app's own words.
- **Next hour**: when rain starts or stops within the hour (e.g. "Light rain starting in about 20 min"), with a chart.
  Worked out in the page from radar images: how the rain moved over the last 20 minutes, carried forward. The
  source is CWA's 降雨雷達 nearest to you within 100 km that sees where you are: three of its images about
  10 minutes apart (the 1000 px versions on CWA's website, which lists the last few hours; it has a new one every
  2 minutes), read back as dBZ with the colour bar on the images (0–65 dBZ, 1.2 km cells). Further away, a radar's
  lowest beam passes over the shallow drizzle of the winter monsoon, and its shaded sectors (behind mountains)
  count as unseen. There, and whenever the nearest 降雨雷達 stops sending (樹林 did from 13:09 on 2026-12-12, which
  had left Taipei on 南屯, 140 km away and blind to its rain), the card uses CWA's composite of all seven of its
  radars: the same colours, 1.2–1.3 km cells, an image every 10 minutes (each 10–25 minutes late, so the card carries
  it further forward). So 317 of the 368 townships use their
  nearest 降雨雷達, 10 the next one, and 41 the composite (most of Hualien and Taitung, Penghu, Kinmen, Matsu);
  RainViewer's last three frames only when CWA's website can't be read. The card says which radar it used, and how
  much rain it brings ("About 0.8 mm in the next hour"). Rain is what CWA's radars colour green or warmer (15 dBZ
  and up, from drizzle at 0.3 mm/h); single stray cells count as dry; RainViewer's frames count from 20 dBZ.
  The way the rain comes counts too, not only where you are: when 15 minutes or more of its path over the next hour
  is in the 降雨雷達's shaded sectors, or, with no rain in view, any side it could come from (at 30 km/h) is, the
  composite fills in those minutes (73 of the 327 townships on a 降雨雷達 have such a side). Without the composite,
  the card says "No rain in sight, but the radar can't see everywhere it could come from". Tried on 24 hours of real
  rain under the radars' real shaded sectors (466 cases, 2026-12-22), wrong "no rain"s fell from 37 to 27. The
  composite marks no blind sectors, and low rain under the beam isn't shaded, so neither can be told from dry.
  The card gives one of three answers:
  - **Rain** on the way, now or later ("Light rain starting in about 20 min").
  - **Maybe**: no rain on the path, but rain passing within about 2.5 km of it ("Rain nearby: it may reach you
    within the hour"), or weak echoes on it, 5–14 dBZ, the blues ("Drizzle possible within the hour").
  - **No rain** ("No rain in the next hour").
  These were backtested on 24 hours of the composite (2026-12-11/12, 16,851 forecasts for 123 townships,
  `tools/nowcast-backtest.mjs --app`). Rain came within the hour after 63% of the rain answers, 19% of the maybes and
  1.5% of the no-rain answers (without the maybe, "no rain" was wrong 3.0% of the time). Following 30, 40 or 60
  minutes of motion instead of 20 caught no more rain. In that test rain means the radar turning green, and drizzle
  began at 10 dBZ. Against 1,340 rain gauges on a rainy evening (2026-12-29, two forecasts), gauges measured rain after
  56–58% of the rain answers, 28% of "rain nearby", 20–33% of "drizzle possible" and 12–14% of the no-rain answers,
  there with next to nothing on the radar. Over that whole day, gauges with light blue (5–9 dBZ) as the strongest echo
  over them got rain 24% of the time (51 of 211), with dark blue 18% (77 of 428) and with less 10% (92 of 944), so both
  blues are "drizzle possible". Rain that forms where there was none, or drizzle too weak or too low for the radar, can't
  be foreseen this way.
  If a radar's colours ever change, the card says the radar is unavailable rather than guess. The website
  doesn't let other pages read its images' pixels, so the full view is loaded with CWA's website as its base URL
  (it sends no referrer to anyone).
  Once the radar is read, the hourly card agrees with it: its first sentence is the radar's for the coming hour,
  then the forecast after it (e.g. "No rain in the next hour. Chance of rain tomorrow around 00:00 (23%)."); this
  hour, and the next when half of it or more falls in the coming hour, lose their rain chance and rain icon when
  the radar sees no rain there, or get a rain icon when it does. After a "maybe" they keep the forecast's. An hour that starts before the coming hour is over
  is named by when that is ("around 14:20"). Widgets can't read the radar, so their rain line stays the forecast's.
- **Rain radar**, two tabs: *Moving radar* plays the last two hours in 10-minute frames (RainViewer, which covers
  Taiwan; without it, CWA's latest radar image) on a map that stays over Taiwan, Kinmen, Matsu and Lanyu. Its tiles
  are drawn without RainViewer's see-through tan (under 15 dBZ), which on dry days is mostly clutter.
  *CWA rain radar* shows CWA's 降雨雷達 (樹林, 南屯, 林園; every 2 minutes, 150 km around each), nearest first, with
  your position on it; one that has sent no images for 40 minutes goes last, marked "no newer images". Its image is about 1 MB, so it loads only when you open the tab. **Play** replays every image
  of that radar's last 30 minutes (about one every 2 minutes, so the rain moves smoothly, where the moving radar has
  one every 10): the 1000 px versions from CWA's website, about 4 MB, load only when you tap Play, and Pause goes back
  to the latest image.

Readings come from the nearest CWA station where it measures them, otherwise from Open-Meteo. OpenStreetMap's tiles
are free for light personal use with credit; a widely shared copy would need another map provider.

Open-Meteo's and RainViewer's servers are in Germany, and from Taiwan they sometimes answer in 2–4 s or stall.
CWA's requests therefore don't wait for them, and they are given up after 10 s (CWA's after 20 s).

## Files
- `TaiwanWeather.js`: the whole app (Scriptable script).
- `TaiwanWeather-loader.js`: what goes into Scriptable. It runs `TaiwanWeather.js`, downloaded from branch `main` and
  kept on the phone, and keeps it up to date (`node test/loader.mjs` tests it, also end to end with the real script).
- `README.zh-TW.md`: this description in Traditional Chinese.
- `test/harness.mjs`: the tests. They run the script under Node with mocked Scriptable APIs (`test/env.mjs`), on
  fixtures generated from a synthetic "true" weather (including 10 simulated days of learning), then once against live Open-Meteo.
  - `node test/harness.mjs`; with `OFFLINE=1` the live run is skipped.
  - Put `CWA_KEY=CWA-...` in `.env` (git-ignored) to also test against live CWA, including a check of every response field the script reads.
  - Writes `test/.state/widgets.html` (every widget at iPhone SE, 15/16 and Pro Max sizes, with clipped or cut-off text flagged; `test/preview.mjs`),
    and the full view as `test/.state/app.html` (fixtures) and `app-live.html` (live data).
  - Live tests decode RainViewer's real tiles over Taiwan, each 降雨雷達's last 20 minutes and CWA's composite
    (`test/png.mjs`), run the next-hour forecast on them, and fail if they use colours the card doesn't know.
- `tools/install-page.mjs`: builds the copy page (the short script behind a "Copy script" button, with the iPhone
  steps and a QR code), published as a private claude.ai artifact so the script can be installed without iCloud Drive.
  Rebuild and republish it whenever `TaiwanWeather-loader.js` changes: `node tools/install-page.mjs <out.html> <page URL>`.
  A new `TaiwanWeather.js` needs no new page: it reaches the phones from `main` by itself.
- `tools/nowcast-backtest.mjs`: how well the next-hour card would have done, from CWA's composite images (24 hours of
  them on its website): its answers per township every 10 minutes against what the radar saw in the hour after,
  with other choices of motion and tolerance. `--app` runs TaiwanWeather.js's own nowcastFrom().
- `SURVEY.md`: background research.
- `android/`, `test/android-shim.mjs`, `.github/workflows/android.yml`: the Android app (below).

## Android
The same `TaiwanWeather.js` runs in an Android app (Android 8 or later): the full view with its detail sheets,
home-screen widgets in three sizes (My Location, or a saved place: asked when the widget is added on Android 8–11,
and set by holding the widget on Android 12 and later; a tap opens it), and the rain and warning notifications. Download `TaiwanWeather.apk` from the
[android-latest release](https://github.com/fuyo1622/ios-weather-app/releases/tag/android-latest) on the phone and
allow installing from that source; the first run asks for the CWA key, as on the iPhone.
- **How it works:** the app runs the script in a WebView of its own, as Scriptable does, under `shim.js`: the
  Scriptable API the script uses (requests, files, the key, location, notifications, dialogs, the page you see) on
  top of a small Android bridge (`Bridge.kt`). The page is loaded as a page of CWA's site, as on the iPhone, so the
  next-hour card can read the 降雨雷達. Android's back button first closes a sheet or the radar's full screen.
- **Widgets** are Android's own layouts, filled from the same forecast and wording as the iPhone's (`widgetData` in
  `shim.js`), refreshed every 15 minutes (Android's shortest) while online, and at once when the language changes.
  Away from the app, My Location is the last place the app saw: Android shares the location with apps in the
  background only with an extra permission. Android has no lock-screen widgets.
- **Built and tested on GitHub Actions** (nothing to install on a PC): the script's, the loader's and the shim's tests, the APKs
  (Gradle 8.11, JDK 17), then the test build on an Android 14 emulator at Taipei 101, first run as on a new phone:
  the CWA key (from the repository's secrets) typed into its dialog, then the full view, a detail sheet, the back
  button, the radar, the 中文 link, the widgets, the test notifications, the full view in airplane mode, and the
  widgets and full view with the phone moved to Tokyo, and a spot pinned on the map, each photographed (the
  "emulator" artifact of each run, never showing the key). The run fails on any script error, or if the key isn't
  kept, a link or a notification doesn't work, the widgets get no forecast or don't follow the language, no internet
  isn't said once, abroad a forecast still shows, or the pinned spot isn't saved. The release APK is signed with a key kept in the
  repository's secrets, so each build installs over the one before.
- `node test/android-shim.mjs` runs the shim's tests locally.

## Toward the iPhone Weather app
Done: hourly and ten-day forecasts, the detail tiles and a detail sheet behind every card, air quality, CWA warnings,
an animated radar map and CWA's 降雨雷達 with its own replay, next-hour rain timing, sunrise/sunset, moonrise/moonset and phases, saved
places (townships, or spots pinned on the map) with swiping, English / 中文, and notifications.
Next, roughly in order:
- Taiwan's official air-quality stations (環境部, needs a free API key) instead of the model estimate.
- Today's high/low against the normal for the date.
- Verify humidity, wind and rain amount, not only temperature and rain chance.

## License
MIT, see [LICENSE](LICENSE). The weather data, map and radar images belong to their providers (CWA, Open-Meteo,
OpenStreetMap, RainViewer) and are credited in the app; each user needs their own free CWA API key.

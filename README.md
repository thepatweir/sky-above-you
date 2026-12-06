# Sky Above You

An ambient, no-account, no-API-key view of what is above you right now: **aircraft** as moving dots, **satellite passes** as arcs across the sky dome, and the **aurora** as a glow along the north edge. A small data panel gives the numbers.

Live: https://thepatweir.github.io/sky-above-you/

![Prototype](docs/prototype.png)

## What you see

- **Canvas** (north up, you in the centre)
  - Aircraft: yellow dots with a short trail, dead-reckoned from heading and speed between polls. Warm dashed rings are distance (50/100/150 km). Hover a dot for callsign, altitude, speed and range.
  - Satellites: cyan arcs on a sky dome (outer ring = horizon, centre = straight up; rings at 0°/30°/60° elevation). The next pass is solid with rise, peak and set marked; passes that are not visible are dashed. A satellite that is currently up is drawn as a glowing dot.
  - Aurora: a glow along the top (north) edge. Brightness scales with the OVATION probability, colour shifts green to magenta as it rises. The horizontal axis spans ±40° of longitude around you.
- **Panel**: location (auto-detect, manual lat/lon, Vancouver preset), aircraft count and nearest flight, next visible satellite pass (rise/peak/set, countdown), aurora % and status, last-updated times, source links.

## Data sources (no keys)

| What | Source | Notes |
| --- | --- | --- |
| Aircraft | [OpenSky Network](https://opensky-network.org/api/states/all) REST API, bounding box about ±1.5° lat around you | Polled every 30 s (paused when the tab is hidden); backs off 5 min on errors/429. Anonymous quota is about 400 credits/day. See the CORS note below. |
| Satellite passes | TLEs from [CelesTrak](https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=tle) (ISS, Tiangong, Hubble), propagated in the browser with [satellite.js](https://github.com/shashwatak/satellite-js) (jsDelivr) | "Spot the Station" style: a pass is marked *visible* when the satellite is 10°+ up, sunlit, and the sun is more than 6° below your horizon. Looks 7 days ahead. TLEs are cached in `localStorage` for 2 h and a stale cache is used if CelesTrak is unreachable. |
| Aurora | [NOAA SWPC OVATION](https://services.swpc.noaa.gov/json/ovation_aurora_latest.json) 30-minute forecast grid | Longitude in the file is 0–359; your position is rounded to the nearest 1° cell. Refreshed every 5 min. |

CelesTrak, NOAA SWPC and jsDelivr all send permissive CORS headers and work straight from the browser.

### OpenSky and CORS (important)

OpenSky answers with `Access-Control-Allow-Origin: https://opensky-network.org` only, so a browser on any other origin (including GitHub Pages and `localhost`) is blocked from reading the response. There is deliberately **no backend** in this repo, so the app handles it gracefully: the panel says live aircraft are unavailable, retries every 5 minutes, and the satellite and aurora layers keep working. (While building this, `opensky-network.org` was also unreachable from the build machine's network, so a direct browser call could not be confirmed there either way.)

Ways to get live aircraft anyway:

- `?opensky=https://your-proxy.example/api/states/all` points the app at a same-origin or CORS-enabled proxy that forwards to OpenSky (the app appends `?lamin=&lomin=&lamax=&lomax=`). Running your own tiny proxy is the recommended route.
- `?demo=1` shows clearly labelled **synthetic** traffic so you can preview the aircraft layer. It is never enabled unless you ask for it.

## URL parameters

`?lat=49.28&lon=-123.12` sets the location (otherwise it starts at Vancouver and asks the browser for your location; add `nogeo` to skip that). `opensky=<url>` and `demo=1` as above. Manual changes update the URL so you can bookmark a place.

## Run locally

No build step.

```sh
git clone https://github.com/thepatweir/sky-above-you.git
cd sky-above-you
python3 -m http.server 8000
# open http://localhost:8000/?lat=49.28&lon=-123.12
```

Geolocation needs `localhost` or HTTPS (GitHub Pages is HTTPS).

## Files

```
index.html        page + panel markup, loads satellite.js from jsDelivr
style.css         dark ambient theme
js/util.js        helpers (projection, formatting, fetch with timeout)
js/aircraft.js    OpenSky polling, parsing, dead reckoning, demo fleet
js/satellites.js  CelesTrak TLEs, pass prediction, visibility (sun/shadow) tests
js/aurora.js      OVATION grid lookup + status
js/app.js         location handling, canvas rendering, panel
.nojekyll         serve as-is on GitHub Pages
```

## Credits

Aircraft data from the [OpenSky Network](https://opensky-network.org/); orbital elements from [CelesTrak](https://celestrak.org/); aurora forecast from [NOAA SWPC](https://www.swpc.noaa.gov/); orbit maths by [satellite.js](https://github.com/shashwatak/satellite-js). Not affiliated with any of them. Do not use for navigation or safety decisions.

## License

MIT © Patrick Weir

// Radar card: NOAA's radar for the last 2 hours up to Now (its newest scan), then the HRRR model's
// simulated radar every 15 minutes to the end of its newest run (about 16 hours ahead), animated on a map
// around Mikey's spot.
// When the NWS hourly chance of rain or snow reaches the chance in Mikey's settings (default 20%) within
// those hours, the card opens by itself. Otherwise it's a one-line drop-down, and nothing (map library,
// tiles) loads until it's opened. It always sits under the blanket card.
// Tiles: NOAA opengeo (radar) and the Iowa Environmental Mesonet (HRRR), both redrawn by radar_style.js.
// Map: OpenFreeMap. No keys. When IEM doesn't answer there's no forecast: the card shows NOAA's 2 hours
// and checks IEM every 2 minutes. When NOAA doesn't answer, IEM's latest radar scan stands in for Now.
// Tiles go through a queue (nearest Now first, a few at a time, never given up on), because a busy IEM
// drops tiles when it's asked for every frame at once. The loop stays on the radar up to Now until every
// forecast frame is in, then runs to the end.
(function () {
  "use strict";
  var section = document.getElementById("radar-section"), card = document.getElementById("radar");
  if (!section || !card) return;
  var $ = function (id) { return document.getElementById(id); };
  // IEM answers at two addresses. mesonet.agron.iastate.edu hung during the Jan 2027 storm and sent tile
  // requests on to iem.weather.im with a redirect that browsers reject (no CORS header on it), so
  // iem.weather.im goes first. IEM is whichever last answered the frame list; tiles use the same one.
  var IEM_HOSTS = ["https://iem.weather.im", "https://mesonet.agron.iastate.edu"], IEM = IEM_HOSTS[0];
  var HRRR_META = "/data/gis/images/4326/hrrr/refd_1080.json", RADAR_META = "/data/gis/images/4326/USCOMP/n0q_0.json";
  var NOAA = "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows";
  var NOAA_BACK = 120, NOAA_EVERY = 5.5;   // minutes of NOAA radar shown, and the least gap between its frames
  var NOAA_STEP = 200;                      // ms per NOAA frame: a little slower, so the rain's direction is easy to follow
  var MAPLIBRE = "https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.6.0/maplibre-gl.min";
  var KEY = "maneforecast.radar.v1", DEFAULTS = { chance: 20 }, CHANCES = [10, 20, 30, 40, 50];
  var AHEAD_H = 16;        // hours of forecast checked for rain: about where the 15-minute frames end
  var STEP = 150;          // ms each frame stays up while playing
  var HOLD_START = 0, WRAP_FADE = STEP;   // no pause at the loop point: same rhythm as every other frame
  var ZOOM = 5.5, REBUILD_MS = 10 * 60e3;                  // fetch new frames when these are older

  // ---------- setting (saved on this device) ----------
  function clean(s) { s = s || {}; return { chance: CHANCES.indexOf(+s.chance) >= 0 ? +s.chance : DEFAULTS.chance }; }
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  var S = clean(read()), CTX = null, wasWet = null;

  // ---------- times, in the barn's own clock ----------
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function clock(ms, withDay) {
    var off = CTX ? CTX.off : 0, d = new Date(ms + off), h = d.getUTCHours(), m = d.getUTCMinutes();
    var t = (h % 12 || 12) + (m ? ":" + String(m).padStart(2, "0") : "") + (h < 12 ? " AM" : " PM");
    var today = new Date(Date.now() + off);
    return withDay && d.getUTCDate() !== today.getUTCDate() ? DAYS[d.getUTCDay()] + " " + t : t;
  }

  // ---------- is rain or snow coming? (NWS hourly chance, already loaded by the page) ----------
  function outlook() {
    var G = CTX && CTX.G;
    if (!G || !G.pop) return null;
    var now = Date.now(), from = Math.floor(now / 36e5) * 36e5, to = now + AHEAD_H * 36e5, first = null, peak = 0;
    Object.keys(G.pop).map(Number).sort(function (a, b) { return a - b; }).forEach(function (ms) {
      if (ms < from || ms > to || G.pop[ms] == null) return;
      if (G.pop[ms] >= S.chance && first == null) first = ms;
      if (first != null) peak = Math.max(peak, G.pop[ms]);
    });
    if (first == null) return { wet: false };
    var snow = (G.snow || []).reduce(function (s, x) { return x.ms + x.hours * 36e5 > from && x.ms < to ? s + x.inches : s; }, 0);
    return { wet: true, first: first, now: first <= now, peak: peak, word: snow >= 0.1 ? "Snow" : "Rain" };
  }

  function render() {
    var o = outlook();
    if (!o) { section.hidden = true; return; }
    section.hidden = false;
    section.classList.toggle("is-wet", o.wet);
    $("radar-icon").className = "bi bi-" + (o.wet ? (o.word === "Snow" ? "cloud-snow" : "cloud-rain") : "broadcast");
    // The weekday is added only when the rain is more than 12 hours off ("from about 3 AM" at 10 PM).
    $("radar-head").textContent = o.wet ? (o.now ? o.word + " likely now" : o.word + " from about " + clock(o.first, o.first - Date.now() > 12 * 36e5)) : "Radar";
    $("radar-sub").textContent = o.wet ? "Up to " + o.peak + "% chance · radar for the last 2 hours and next " + AHEAD_H
      : "No rain or snow at " + S.chance + "% or more in the next " + AHEAD_H + " hours";
    // Open by itself only when it turns wet, so closing it by hand sticks.
    if (o.wet && wasWet !== true && !card.open) card.open = true;
    wasWet = o.wet;
    if (card.open) setup();
  }

  // ---------- the map (MapLibre, loaded the first time the card opens) ----------
  var lib = null;
  function loadLib() {
    if (window.maplibregl) return Promise.resolve();
    if (lib) return lib;
    lib = new Promise(function (res, rej) {
      var css = document.createElement("link"); css.rel = "stylesheet"; css.href = MAPLIBRE + ".css"; document.head.appendChild(css);
      var js = document.createElement("script"); js.src = MAPLIBRE + ".js"; js.onload = res;
      js.onerror = function () { lib = null; rej(new Error("The map didn't load.")); };
      document.head.appendChild(js);
    });
    return lib;
  }

  var map = null, ready = false, backup = false, marker = null, place = null, frames = [], idx = 0, timer = null, builtAt = 0, building = false;
  function pad(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }
  function stamp(d) { return d.getUTCFullYear() + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2) + pad(d.getUTCHours(), 2) + pad(d.getUTCMinutes(), 2); }
  // IEM's lists of the newest frames. A request that hangs is dropped after 10 seconds, and any failure
  // is marked as IEM's, so the card can say which service is down.
  var TIMEOUT_MS = 10e3, RETRY_MS = 2 * 60e3, retryTimer = null;
  function get(u, json) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, TIMEOUT_MS);
    return fetch(u, { signal: ac.signal })
      .then(function (r) { if (!r.ok) throw new Error("radar " + r.status); return json ? r.json() : r.text(); })
      .finally(function () { clearTimeout(t); });
  }
  // path on IEM: the address that answered last first, then the other one.
  function getJSON(path) {
    var hosts = [IEM].concat(IEM_HOSTS.filter(function (h) { return h !== IEM; }));
    return hosts.reduce(function (p, h) {
      return p.catch(function () { return get(h + path, true).then(function (d) { IEM = h; return d; }); });
    }, Promise.reject(new Error("start"))).catch(function () { var e = new Error("IEM isn't answering"); e.iem = true; throw e; });
  }
  // "#frame=<id>" tells the tile queue which frame a tile belongs to; it's cut off before fetching.
  function tileURL(f) {
    if (f.kind === "noaa")
      return (NOAA + "?service=WMS&version=1.3.0&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true" +
        "&crs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}&time=" + f.iso).replace(/^https:/, "noaa:") + "#frame=" + f.id;
    return (f.kind === "radar"
      ? IEM + "/c/tile.py/1.0.0/ridge::USCOMP-N0Q-" + stamp(f.time) + "/{z}/{x}/{y}.png"
      : IEM + "/cache/tile.py/1.0.0/hrrr::REFD-F" + pad(f.minute, 4) + "-" + stamp(f.init) + "/{z}/{x}/{y}.png").replace(/^https:/, "wx:") + "#frame=" + f.id;
  }

  // ---------- tile queue ----------
  // MapLibre hands over every tile of every frame at once (its own limit of 16 is raised for that) and
  // the queue picks the order: frames nearest Now first, a few requests at a time per service. IEM
  // (iem.weather.im, behind Cloudflare) answers some requests with HTTP 422 when too many arrive at once,
  // and the same tile loads when asked again, so it gets 3 at a time and a tile is never given up on:
  // after a failure or a 20 s hang it waits (WAITS, then every 30 s) and is asked for again, without
  // holding a slot. Waiting tiles stay put while the card is closed or the tab is hidden.
  // IEM sends its 422 with "cache-control: public, max-age=300", so Cloudflare and the browser would hand
  // the same error back for 5 minutes; a retry adds a changing retry= number so neither cache answers it.
  var LIMIT = { wx: 3, noaa: 6 }, TILE_MS = 20e3, WAITS = [1500, 3e3, 5e3, 10e3, 20e3, 30e3];
  var busy = { wx: 0, noaa: 0 }, queue = [], byId = {};
  function tileJob(svc, params, ac) {
    var parts = params.url.split("#frame="), f = byId[parts[1]];
    return new Promise(function (res, rej) {
      queue.push({ svc: svc, url: parts[0].replace(/^(wx|noaa):/, "https:"), f: f, pri: f ? Math.abs(f.offset) : 1e9,
        signal: ac.signal, tries: 0, res: res, rej: rej });
      soon();
    });
  }
  // New tiles arrive in a burst (every frame at once); wait for the whole burst before starting, so the
  // first requests really are the frames nearest Now.
  var pumpSoon = null;
  function soon() { if (!pumpSoon) pumpSoon = setTimeout(function () { pumpSoon = null; pump(); }, 0); }
  function pump() {
    queue.sort(function (a, b) { return a.pri - b.pri; });
    for (var i = 0; i < queue.length;) {
      var j = queue[i];
      if (j.signal.aborted) { queue.splice(i, 1); finish(j); j.rej(new Error("tile no longer needed")); }
      else if (busy[j.svc] < LIMIT[j.svc]) { queue.splice(i, 1); run(j); }
      else i++;
    }
  }
  function run(j) {
    var S = window.ManeRadarStyle, ac = new AbortController(), stop = function () { ac.abort(); }, t = setTimeout(stop, TILE_MS);
    busy[j.svc]++; j.tries++;
    j.signal.addEventListener("abort", stop);
    var url = j.tries > 1 ? j.url + (j.url.indexOf("?") < 0 ? "?" : "&") + "retry=" + Date.now() : j.url;
    S.restyledTile(url, ac.signal, j.svc === "noaa" ? S.noaaDbz : undefined).then(function (data) {
      finish(j, true); j.res({ data: data });
    }, function (e) {
      if (j.signal.aborted) { finish(j); j.rej(e); return; }
      if (!j.retried) { j.retried = true; if (mine(j.f)) { j.f.retrying = (j.f.retrying || 0) + 1; noteSoon(); } }
      later(j, WAITS[Math.min(j.tries, WAITS.length) - 1]);
    }).finally(function () { clearTimeout(t); j.signal.removeEventListener("abort", stop); busy[j.svc]--; pump(); });
  }
  function later(j, ms) {
    setTimeout(function () {
      if (j.signal.aborted) { finish(j); j.rej(new Error("tile no longer needed")); return; }
      if (!card.open || document.visibilityState !== "visible") { later(j, 5e3); return; }   // out of sight: wait
      queue.push(j); pump();
    }, ms);
  }
  function mine(f) { return f && frames.indexOf(f) >= 0; }   // false for tiles of frames already replaced
  // A tile is done: loaded (ok) or no longer wanted.
  function finish(j, ok) {
    if (j.done) return;
    j.done = true;
    if (!mine(j.f)) return;
    if (j.retried) j.f.retrying--;
    if (ok) j.f.ok = (j.f.ok || 0) + 1;
    noteSoon();
  }
  // Ready: every tile of the frame is in.
  function frame_ready(f) { return (f.ok || 0) > 0 && map.isSourceLoaded(f.id); }
  // Two views: the radar up to Now (−2 h to Now) until every forecast frame is ready, then Now to the end
  // of the forecast. The past isn't part of the second view.
  function forecast_done() { return frames.every(function (f) { return f.kind !== "fc" || frame_ready(f); }); }
  function in_loop(f) { return frame_ready(f) && (forecast_done() ? f.offset >= 0 : f.kind !== "fc"); }

  // A short line under the time while the forecast is still coming in (and when NOAA is missing).
  var noteTimer = null, noteText = null, noaaDown = false;
  function noteSoon() { clearTimeout(noteTimer); noteTimer = setTimeout(note, 300); }
  function note() {
    if (frames.length && map && forecast_done() !== wide) ticks();   // also swaps the view while paused
    var el = $("radar-note"), msg = "", offer = false;
    var fcs = frames.filter(function (f) { return f.kind === "fc"; }), got = fcs.filter(frame_ready).length;
    if (noaaDown) { msg = "NOAA's radar didn't load, so Now is Iowa State's latest scan and there are no past 2 hours."; offer = true; }
    if (got < fcs.length) {
      var asking = fcs.some(function (f) { return f.retrying > 0; });
      msg += (msg ? " " : "") + "Forecast: " + got + " of " + fcs.length + " frames in" +
        (asking ? " (Iowa State's server is busy, so it keeps asking)" : "") +
        ". Once they're all in, the map switches to Now through the forecast; until then it's the last 2 hours of radar.";
    }
    var key = msg + offer;
    if (key === noteText) return;
    noteText = key;
    el.hidden = !msg;
    if (!msg) return;
    el.innerHTML = "<span></span>" + (offer ? ' <button type="button" class="btn btn-small" id="radar-note-retry">Try again</button>' : "");
    el.firstChild.textContent = msg;
    if (offer) $("radar-note-retry").onclick = function () { el.hidden = true; noteText = null; builtAt = 0; build(); };
  }

  function setup() {
    var p = window.Mane && window.Mane.getPlace();
    if (!p) return;
    if (!map) $("radar-when").textContent = "Loading the radar…";
    loadLib().then(function () {
      if (!map) {
        // "wx://" (IEM) and "noaa://" tiles go through the tile queue, then are redrawn in the calmer
        // palette (NOAA's colours are decoded back to dBZ first).
        maplibregl.setMaxParallelImageRequests(4096);   // MapLibre's own limit is 16, in frame order: let the queue decide
        maplibregl.addProtocol("wx", function (params, ac) { return tileJob("wx", params, ac); });
        maplibregl.addProtocol("noaa", function (params, ac) { return tileJob("noaa", params, ac); });
        map = new maplibregl.Map({
          container: "radar-map", style: "https://tiles.openfreemap.org/styles/dark",
          center: [p.lon, p.lat], zoom: ZOOM, minZoom: 3, maxZoom: 10,
          dragRotate: false, pitchWithRotate: false, touchPitch: false,
          cooperativeGestures: matchMedia("(pointer: coarse)").matches,   // phones: one finger scrolls the page
          attributionControl: false   // the radar and map are credited in the page footer
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
        var dot = document.createElement("div"); dot.className = "radar-here";
        marker = new maplibregl.Marker({ element: dot }).setLngLat([p.lon, p.lat]).addTo(map);
        place = p;
        map.on("load", function () { ready = true; build(); });
        map.on("error", function (e) { if (!ready) fail(e && e.error); });   // the base map didn't load (tile errors later are ignored)
        return;
      }
      map.resize();
      if (place.lat !== p.lat || place.lon !== p.lon) { place = p; map.jumpTo({ center: [p.lon, p.lat] }); marker.setLngLat([p.lon, p.lat]); }
      if (ready && Date.now() - builtAt > REBUILD_MS) build(); else if (frames.length) play(true);
    }).catch(fail);
  }
  // Says which part failed, and tries again every 2 minutes while the card is open and on screen.
  function fail(e) {
    play(false);
    clearTimeout(retryTimer);
    backup = false; $("radar-backup").hidden = true;
    $("radar-note").hidden = true; noteText = null;
    var what = e && e.iem ? "The radar services (NOAA and Iowa State) aren't answering right now." : "The radar map didn't load.";
    $("radar-when").innerHTML = '<span class="radar-err">' + what + "</span> Trying again every 2 minutes. " +
      '<button type="button" class="btn btn-small" id="radar-retry">Try now</button>';
    $("radar-retry").onclick = retry;
    retryTimer = setTimeout(function () { if (card.open && document.visibilityState === "visible") retry(); }, RETRY_MS);
  }
  function retry() {
    clearTimeout(retryTimer);
    if (map && !ready) { map.remove(); map = null; }   // the map itself never loaded: start it over
    builtAt = 0;
    if (backup) { probe(true); return; }
    $("radar-when").textContent = "Trying again…";
    setup();
  }
  // No forecast: ask IEM every 2 minutes (only its small run list) and rebuild once it answers.
  // The NOAA loop itself is refreshed every 10 minutes like the IEM one.
  function probe(now) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (!backup) return;
      if (!card.open || document.visibilityState !== "visible") { probe(); return; }
      var b = $("radar-backup-retry"); if (b) b.textContent = "Trying…";
      getJSON(HRRR_META).then(function () { build(); }, function () { if (b) b.textContent = "Try now"; probe(); });
    }, now ? 0 : RETRY_MS);
  }
  function setBackup(on) {
    backup = on;
    $("radar-backup").hidden = !on;
    if (!on) return;
    $("radar-backup-retry").textContent = "Try now";
    $("radar-backup-retry").onclick = function () { probe(true); };
    probe();
  }

  var M = 60000;
  // IEM's newest hourly HRRR run, every 15 minutes after Now to its 18-hour end. That run is 1¾-2¾ hours
  // old by the time it's published, so the end is about 15¼-16¼ hours from now.
  function forecast(now, run) {
    var init = new Date(run.model_init_utc), q15 = 15 * M, list = [];
    for (var t = Math.ceil((+now + 1) / q15) * q15, end = +init + 1080 * M; t <= end; t += q15)
      list.push({ kind: "fc", time: new Date(t), init: init, minute: (t - init) / M });
    return list;
  }
  // NOAA: the scans it lists (about every 2 minutes for 2 hours), thinned to one every 6 minutes or so,
  // ending on the newest, which is Now.
  function noaaFrames() {
    return get(NOAA + "?service=WMS&version=1.3.0&request=GetCapabilities").then(function (xml) {
      var m = xml.match(/<Dimension name="time"[^>]*>([^<]+)/);
      var times = m ? m[1].split(",").map(function (x) { return x.trim(); }).filter(Boolean) : [];
      if (!times.length) throw new Error("no NOAA times");
      var last = new Date(times[times.length - 1]), list = [], prev = Infinity;
      for (var i = times.length - 1; i >= 0; i--) {
        var t = new Date(times[i]);
        if (last - t > NOAA_BACK * M + 5 * M) break;
        if (prev - t >= NOAA_EVERY * M) { list.unshift({ kind: "noaa", time: t, iso: times[i] }); prev = +t; }
      }
      return list;
    });
  }
  // The frames: NOAA's 2 hours + IEM's forecast. Without IEM, NOAA alone (backup); without NOAA, IEM's
  // latest radar scan as Now + the forecast. Both down: the card says so and tries again.
  function allFrames() {
    return Promise.all([
      noaaFrames().catch(function () { return null; }),
      getJSON(HRRR_META).catch(function (e) { return e; })
    ]).then(function (r) {
      var past = r[0] && r[0].length ? r[0] : null, run = r[1] instanceof Error ? null : r[1];
      if (past) return { list: past.concat(run ? forecast(past[past.length - 1].time, run) : []), backup: !run, noaaDown: false };
      if (!run) throw r[1];
      return getJSON(RADAR_META).then(function (m) {
        var now = new Date(m.meta.valid);
        return { list: [{ kind: "radar", time: now }].concat(forecast(now, run)), backup: false, noaaDown: true };
      });
    });
  }

  // One map layer per frame, all loaded (through the tile queue) and shown one at a time.
  function build() {
    if (building) return;
    building = true;
    allFrames().then(function (r) {
      play(false);
      frames.forEach(function (f) { map.removeLayer(f.id); map.removeSource(f.id); });
      frames = r.list;
      byId = {}; noteText = null;
      // "Now" is the newest radar scan: the last frame that isn't a forecast.
      var nowIdx = 0;
      frames.forEach(function (f, i) { if (f.kind !== "fc") nowIdx = i; });
      var now = frames[nowIdx].time;
      // Under the first label layer, so town and road names stay readable on top of the rain.
      var below = (map.getStyle().layers.find(function (l) { return l.type === "symbol"; }) || {}).id;
      var stampNow = Date.now();
      frames.forEach(function (f, i) {
        f.id = "radar-" + stampNow + "-" + i;
        f.offset = Math.round((f.time - now) / M);
        byId[f.id] = f;
        map.addSource(f.id, { type: "raster", tiles: [tileURL(f)], tileSize: 256, maxzoom: 10 });
        map.addLayer({ id: f.id, type: "raster", source: f.id,
          paint: { "raster-opacity": 0, "raster-fade-duration": 0, "raster-opacity-transition": { duration: 0 } } }, below);
      });
      builtAt = Date.now();
      clearTimeout(retryTimer);
      setBackup(r.backup);
      noaaDown = r.noaaDown;
      note();
      ticks();
      idx = nowIdx;
      show(nowIdx);
      if (card.open && document.visibilityState === "visible") play(true, 600);
    }).catch(fail).then(function () { building = false; });
  }

  // The slider follows the view: −2 h to Now until every forecast frame is in, then Now to the end of the
  // forecast. step() and note() call this again when the last frame arrives, to swap the views.
  var wide = null;
  function ticks() {
    wide = forecast_done();
    var lo = wide ? 0 : frames[0].offset, hi = wide ? frames[frames.length - 1].offset : 0, span = hi - lo || 1, s = $("radar-slider"), marks = [];
    s.min = lo; s.max = hi; s.step = 1;
    if (lo < 0) {   // the past: "−2 h" (hidden on phones when the forecast follows, where it would crowd Now)
      marks.push([lo, hi > 0 && lo <= -60 ? "−" + Math.round(-lo / 60) + " h" : ago(lo), hi > 0 ? "mid" : ""]);
      if (hi <= 0 && lo < -90) marks.push([-60, "−1 h", "mid"]);
    }
    marks.push([0, "Now", "now"]);
    if (hi > 0) {
      [3, 6, 9, 12, 15].forEach(function (h) { if (h * 60 < hi - 150) marks.push([h * 60, "+" + h + " h", h % 6 ? "mid" : ""]); });
      marks.push([hi, "+" + Math.round(hi / 60) + " h", ""]);
    }
    $("radar-ticks").innerHTML = marks.map(function (m) { return '<span class="' + m[2] + '" style="left:' + ((m[0] - lo) / span * 100) + '%">' + m[1] + "</span>"; }).join("");
  }
  // -95 -> "−1 h 35 min", -40 -> "−40 min", -120 -> "−2 h"
  function ago(m) {
    m = -m;
    var h = Math.floor(m / 60), r = m % 60;
    return "−" + (h ? h + " h" + (r ? " " + r + " min" : "") : r + " min");
  }

  function setOpacity(f, v, ms) {
    map.setPaintProperty(f.id, "raster-opacity-transition", { duration: ms || 0, delay: 0 });
    map.setPaintProperty(f.id, "raster-opacity", v);
  }
  // wrap: the jump from the last frame back to the start gets a short crossfade instead of a snap.
  function show(i, wrap) {
    var old = frames[idx], f = frames[i];
    if (old !== f) {
      if (wrap) { setOpacity(old, 0, WRAP_FADE); setOpacity(f, 0); setOpacity(f, 1, WRAP_FADE); }
      else { setOpacity(old, 0); setOpacity(f, 1); }
    } else setOpacity(f, 1);
    idx = i;
    $("radar-slider").value = f.offset;
    var m = f.offset, rel = m === 0 ? "Now" : m < 0 ? ago(m) : m < 60 ? "+" + m + " min" : "+" + String(Math.round(m / 6) / 10).replace(/\.0$/, "") + " h";
    $("radar-when").innerHTML = "<b>" + clock(+f.time, true) + "</b> · " + rel +
      (f.kind === "fc" ? ' <span class="radar-tag">Forecast</span>'
        : ' <span class="radar-tag is-radar">' + (f.kind === "noaa" ? "NOAA radar" : "Radar") + "</span>");
  }

  // The next frame in the loop: the radar up to Now, plus the forecast once all of it is in.
  function step() {
    var next = idx, n = 0;
    do { next = next + 1 >= frames.length ? 0 : next + 1; } while (!in_loop(frames[next]) && ++n < frames.length);
    if (n >= frames.length) { timer = setTimeout(step, 250); return; }   // nothing ready yet: look again shortly
    if (forecast_done() !== wide) ticks();   // the forecast just finished: swap to the Now-to-forecast view
    var wrap = next <= idx;
    show(next, wrap);
    note();
    timer = setTimeout(step, wrap ? WRAP_FADE + HOLD_START : backup ? NOAA_STEP : STEP);
  }
  function play(on, delay) {
    clearTimeout(timer); timer = null;
    if (on && frames.length) timer = setTimeout(step, delay || STEP);
    var b = $("radar-play");
    b.innerHTML = timer ? '<i class="bi bi-pause-fill" aria-hidden="true"></i>' : '<i class="bi bi-play-fill" aria-hidden="true"></i>';
    b.setAttribute("aria-label", timer ? "Pause" : "Play");
  }
  $("radar-play").addEventListener("click", function () { play(!timer); });
  // The slider runs in minutes, so every hour is the same width on it.
  $("radar-slider").addEventListener("input", function () {
    if (!frames.length) return;
    play(false);
    var v = +this.value, i = 0;
    while (i + 1 < frames.length && frames[i + 1].offset <= v) i++;
    if (i !== idx) show(i);
  });
  card.addEventListener("toggle", function () { if (card.open) setup(); else play(false); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") play(false);
    else if (card.open && map) setup();
  });
  $("radar-legend").style.background = window.ManeRadarStyle ? window.ManeRadarStyle.legend() : "";

  // ---------- the radar part of Mikey's settings ----------
  var dlg = $("mikey-settings"), draft = null, sel = $("radar-chance");
  if (dlg && sel) {
    document.addEventListener("click", function (e) {
      if (!e.target.closest || !e.target.closest("[data-open-settings]")) return;
      draft = clean(S); sel.value = String(draft.chance);
    });
    sel.addEventListener("change", function () { if (draft) draft.chance = +sel.value; });
    var reset = $("mikey-settings-reset");
    if (reset) reset.addEventListener("click", function () { draft = clean({}); sel.value = String(draft.chance); });
    dlg.addEventListener("close", function () {
      if (dlg.returnValue === "save" && draft) { S = clean(draft); write(S); wasWet = null; render(); }
      draft = null;
    });
  }

  window.ManeRadar = { render: function (ctx) { CTX = ctx; render(); } };
})();

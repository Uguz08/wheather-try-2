/* Skycast — Weather App
   APIs (no API key needed):
   - Open-Meteo Geocoding + Forecast  https://open-meteo.com/
   - Nominatim reverse geocoding      https://nominatim.openstreetmap.org/
   - Wikipedia REST (city image)      https://en.wikipedia.org/api/rest_v1/
   - Leaflet + OpenStreetMap tiles    (map)
*/

const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const WIKI_URL = "https://en.wikipedia.org/api/rest_v1/page/summary/";

const $ = (id) => document.getElementById(id);

// WMO weather codes -> [emoji, description]
const WEATHER_CODES = {
  0: ["☀️", "Clear sky"],
  1: ["🌤️", "Mainly clear"],
  2: ["⛅", "Partly cloudy"],
  3: ["☁️", "Overcast"],
  45: ["🌫️", "Fog"],
  48: ["🌫️", "Rime fog"],
  51: ["🌦️", "Light drizzle"],
  53: ["🌦️", "Drizzle"],
  55: ["🌧️", "Heavy drizzle"],
  56: ["🌧️", "Freezing drizzle"],
  57: ["🌧️", "Freezing drizzle"],
  61: ["🌧️", "Light rain"],
  63: ["🌧️", "Rain"],
  65: ["🌧️", "Heavy rain"],
  66: ["🌧️", "Freezing rain"],
  67: ["🌧️", "Freezing rain"],
  71: ["🌨️", "Light snow"],
  73: ["🌨️", "Snow"],
  75: ["❄️", "Heavy snow"],
  77: ["❄️", "Snow grains"],
  80: ["🌦️", "Rain showers"],
  81: ["🌧️", "Rain showers"],
  82: ["⛈️", "Violent showers"],
  85: ["🌨️", "Snow showers"],
  86: ["❄️", "Heavy snow showers"],
  95: ["⛈️", "Thunderstorm"],
  96: ["⛈️", "Thunderstorm with hail"],
  99: ["⛈️", "Thunderstorm with hail"],
};
const wmo = (code) => WEATHER_CODES[code] || ["🌡️", "Unknown"];
const RAIN_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99];
const SNOW_CODES = [71, 73, 75, 77, 85, 86];

let currentPlace = null; // { name, country, lat, lon }
let currentData = null;
let map, marker;

/* ---------- Helpers ---------- */

function toast(msg, ok = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (ok ? " ok" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add("hidden"), 3500);
}

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

const round = (n) => Math.round(n);

/* ---------- API calls ---------- */

async function geocode(query, count = 5) {
  const data = await getJSON(
    `${GEO_URL}?name=${encodeURIComponent(query)}&count=${count}&language=en&format=json`
  );
  return (data.results || []).map((r) => ({
    name: r.name,
    country: r.country || "",
    admin: r.admin1 || "",
    lat: r.latitude,
    lon: r.longitude,
  }));
}

async function fetchWeather(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: 7,
  });
  return getJSON(`${FORECAST_URL}?${params}`);
}

async function reverseGeocode(lat, lon) {
  try {
    const d = await getJSON(
      `${REVERSE_URL}?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=en`
    );
    const a = d.address || {};
    const name =
      a.city || a.town || a.village || a.municipality || a.county || a.state || d.name;
    if (name) return { name, country: a.country || "", lat, lon };
  } catch (_) {}
  return { name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`, country: "", lat, lon };
}

async function fetchCityImage(name) {
  try {
    const d = await getJSON(WIKI_URL + encodeURIComponent(name.replace(/ /g, "_")));
    return (d.originalimage && d.originalimage.source) || (d.thumbnail && d.thumbnail.source) || null;
  } catch (_) {
    return null;
  }
}

/* ---------- Advice ---------- */

function buildAdvice(feels, rainChance, code, wind) {
  const tips = [];

  let clothes;
  if (feels <= -15) clothes = ["🧥", "Extreme cold: heavy down coat, thermal layers, hat, scarf and gloves."];
  else if (feels <= -5) clothes = ["🧥", "Very cold: winter coat, warm hat, scarf and gloves."];
  else if (feels <= 5) clothes = ["🧣", "Cold: warm jacket, sweater and a scarf."];
  else if (feels <= 12) clothes = ["🧥", "Chilly: a jacket or thick hoodie."];
  else if (feels <= 18) clothes = ["👕", "Mild: a light jacket or sweatshirt."];
  else if (feels <= 25) clothes = ["👕", "Comfortable: T-shirt and jeans or light trousers."];
  else if (feels <= 31) clothes = ["🩳", "Warm: shorts and a light T-shirt."];
  else clothes = ["🕶️", "Hot: light breathable clothes, sunglasses, a hat and water."];
  tips.push({ e: clothes[0], t: clothes[1] });

  const needsUmbrella = rainChance >= 40 || RAIN_CODES.includes(code);
  if (SNOW_CODES.includes(code)) {
    tips.push({ e: "🥾", t: "Snow expected: wear waterproof boots.", cls: "umbrella-yes" });
  } else if (needsUmbrella) {
    tips.push({
      e: "☂️",
      t: `Take an umbrella! Chance of rain: ${round(rainChance)}%.`,
      cls: "umbrella-yes",
    });
  } else {
    tips.push({ e: "😎", t: "No umbrella needed today.", cls: "umbrella-no" });
  }

  if (wind >= 30) tips.push({ e: "💨", t: "Strong wind — wear a windproof layer." });
  return tips;
}

/* ---------- Rendering ---------- */

function renderCurrent(place, data) {
  const c = data.current;
  const [icon, desc] = wmo(c.weather_code);
  const today = data.daily;

  $("cityName").textContent = place.name;
  $("cityMeta").textContent = [place.admin, place.country].filter(Boolean).join(", ") || "Selected location";
  $("curIcon").textContent = icon;
  $("curTemp").textContent = `${round(c.temperature_2m)}°C`;
  $("curDesc").textContent = desc;
  $("curFeels").textContent = `${round(c.apparent_temperature)}°C`;
  $("curHum").textContent = `${c.relative_humidity_2m}%`;
  $("curWind").textContent = `${round(c.wind_speed_10m)} km/h`;
  $("curRain").textContent = `${today.precipitation_probability_max[0] ?? 0}%`;

  const tips = buildAdvice(
    c.apparent_temperature,
    today.precipitation_probability_max[0] ?? 0,
    c.weather_code,
    c.wind_speed_10m
  );
  $("adviceBox").innerHTML = tips
    .map((t) => `<div class="tip ${t.cls || ""}"><span class="e">${t.e}</span><span>${t.t}</span></div>`)
    .join("");
}

function renderForecast(data) {
  const d = data.daily;
  $("forecastList").innerHTML = d.time
    .map((date, i) => {
      const label =
        i === 0
          ? "Today"
          : new Date(date + "T00:00").toLocaleDateString("en-US", { weekday: "short" });
      const [icon] = wmo(d.weather_code[i]);
      return `<div class="day">
        <div class="d">${label}</div>
        <div class="i">${icon}</div>
        <div class="hi">${round(d.temperature_2m_max[i])}°</div>
        <div class="lo">${round(d.temperature_2m_min[i])}°</div>
        <div class="p">💧 ${d.precipitation_probability_max[i] ?? 0}%</div>
      </div>`;
    })
    .join("");
}

async function renderImage(name) {
  const el = $("cityImage");
  el.style.backgroundImage = "";
  const url = await fetchCityImage(name);
  if (url && currentPlace && currentPlace.name === name) {
    el.style.backgroundImage = `url("${url}")`;
  }
}

function updateMap(lat, lon, label) {
  if (!map) return;
  map.flyTo([lat, lon], Math.max(map.getZoom(), 8), { duration: 1 });
  if (marker) marker.setLatLng([lat, lon]);
  else marker = L.marker([lat, lon]).addTo(map);
  marker.bindPopup(label).openPopup();
}

/* ---------- Main flow ---------- */

async function loadPlace(place, { moveMap = true } = {}) {
  try {
    document.querySelector(".layout").classList.add("loading");
    currentPlace = place;
    const data = await fetchWeather(place.lat, place.lon);
    currentData = data;
    renderCurrent(place, data);
    renderForecast(data);
    renderImage(place.name);
    if (moveMap) updateMap(place.lat, place.lon, place.name);
    else if (marker) marker.setLatLng([place.lat, place.lon]);
    if ($("compareTable").innerHTML) runCompare(); // refresh comparison
  } catch (err) {
    toast("Could not load weather: " + err.message);
  } finally {
    document.querySelector(".layout").classList.remove("loading");
  }
}

async function searchCity(query) {
  if (!query.trim()) return;
  try {
    const results = await geocode(query, 1);
    if (!results.length) return toast(`City "${query}" not found`);
    hideSuggestions();
    $("searchInput").value = "";
    loadPlace(results[0]);
  } catch (err) {
    toast("Search error: " + err.message);
  }
}

/* ---------- Suggestions (autocomplete) ---------- */

let suggestTimer;
function hideSuggestions() {
  $("suggestions").classList.add("hidden");
}

$("searchInput").addEventListener("input", (e) => {
  clearTimeout(suggestTimer);
  const q = e.target.value.trim();
  if (q.length < 2) return hideSuggestions();
  suggestTimer = setTimeout(async () => {
    try {
      const list = await geocode(q, 5);
      const ul = $("suggestions");
      if (!list.length) return hideSuggestions();
      ul.innerHTML = list
        .map(
          (p, i) =>
            `<li data-i="${i}">${p.name} <small>${[p.admin, p.country].filter(Boolean).join(", ")}</small></li>`
        )
        .join("");
      ul.classList.remove("hidden");
      ul.querySelectorAll("li").forEach((li) =>
        li.addEventListener("click", () => {
          $("searchInput").value = "";
          hideSuggestions();
          loadPlace(list[+li.dataset.i]);
        })
      );
    } catch (_) {}
  }, 300);
});

$("searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchCity(e.target.value);
});
$("searchBtn").addEventListener("click", () => searchCity($("searchInput").value));
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) hideSuggestions();
});

/* ---------- My location ---------- */

$("locBtn").addEventListener("click", () => {
  if (!navigator.geolocation) return toast("Geolocation is not supported by your browser");
  toast("Getting your location…", true);
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      const place = await reverseGeocode(latitude, longitude);
      loadPlace(place);
    },
    () => toast("Location access denied. Allow it in your browser settings."),
    { timeout: 10000 }
  );
});

/* ---------- Map ---------- */

function initMap() {
  map = L.map("map").setView([42.87, 74.59], 5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: "© OpenStreetMap contributors",
  }).addTo(map);

  map.on("click", async (e) => {
    const { lat, lng } = e.latlng;
    const place = await reverseGeocode(lat, lng);
    loadPlace(place, { moveMap: false });
    if (marker) marker.setLatLng([lat, lng]);
    else marker = L.marker([lat, lng]).addTo(map);
    marker.bindPopup(place.name).openPopup();
  });
}

/* ---------- Compare ---------- */

async function runCompare() {
  const q = $("compareInput").value.trim();
  const msg = $("compareMsg");
  if (!q) return (msg.textContent = "Enter a second city to compare.");
  if (!currentData) return (msg.textContent = "Load a city first.");
  msg.textContent = "Loading…";
  try {
    const found = await geocode(q, 1);
    if (!found.length) {
      msg.textContent = `City "${q}" not found.`;
      return;
    }
    const b = found[0];
    const bd = await fetchWeather(b.lat, b.lon);
    msg.textContent = "";
    renderCompare(currentPlace, currentData, b, bd);
  } catch (err) {
    msg.textContent = "Error: " + err.message;
  }
}

function renderCompare(pa, da, pb, db) {
  const a = da.current, b = db.current;
  const ra = da.daily.precipitation_probability_max[0] ?? 0;
  const rb = db.daily.precipitation_probability_max[0] ?? 0;

  // rows: label, value A, value B, numeric A, numeric B, which is "better" (high/low/none)
  const rows = [
    ["Condition", `${wmo(a.weather_code)[0]} ${wmo(a.weather_code)[1]}`, `${wmo(b.weather_code)[0]} ${wmo(b.weather_code)[1]}`],
    ["Temperature", `${round(a.temperature_2m)}°C`, `${round(b.temperature_2m)}°C`, a.temperature_2m, b.temperature_2m, "high"],
    ["Feels like", `${round(a.apparent_temperature)}°C`, `${round(b.apparent_temperature)}°C`, a.apparent_temperature, b.apparent_temperature, "high"],
    ["Humidity", `${a.relative_humidity_2m}%`, `${b.relative_humidity_2m}%`, a.relative_humidity_2m, b.relative_humidity_2m, "low"],
    ["Wind", `${round(a.wind_speed_10m)} km/h`, `${round(b.wind_speed_10m)} km/h`, a.wind_speed_10m, b.wind_speed_10m, "low"],
    ["Rain chance", `${ra}%`, `${rb}%`, ra, rb, "low"],
  ];

  const cell = (v, mine, other, pref) => {
    let cls = "";
    if (pref && mine !== other) cls = (pref === "high" ? mine > other : mine < other) ? "win" : "";
    return `<td class="${cls}">${v}</td>`;
  };

  const body = rows
    .map(([label, va, vb, na, nb, pref]) =>
      `<tr><th>${label}</th>${cell(va, na, nb, pref)}${cell(vb, nb, na, pref)}</tr>`
    )
    .join("");

  const diff = a.temperature_2m - b.temperature_2m;
  const verdict =
    Math.abs(diff) < 1
      ? `${pa.name} and ${pb.name} have about the same temperature right now.`
      : `${diff > 0 ? pa.name : pb.name} is warmer by ${Math.abs(diff).toFixed(1)}°C.`;

  $("compareTable").innerHTML = `
    <table>
      <thead><tr><th></th><th>${pa.name}</th><th>${pb.name}</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
    <div class="verdict">⚖️ ${verdict} Green = the more comfortable value.</div>`;
}

$("compareBtn").addEventListener("click", runCompare);
$("compareInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") runCompare();
});

/* ---------- Init ---------- */

window.addEventListener("DOMContentLoaded", async () => {
  initMap();
  try {
    const results = await geocode("Bishkek", 1);
    if (results.length) loadPlace(results[0]);
  } catch (err) {
    toast("Could not load default city: " + err.message);
  }
});

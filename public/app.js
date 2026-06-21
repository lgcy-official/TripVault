const els = {
  configBadge: document.querySelector("#configBadge"),
  seedBtn: document.querySelector("#seedBtn"),
  clearBtn: document.querySelector("#clearBtn"),
  planBtn: document.querySelector("#planBtn"),
  runState: document.querySelector("#runState"),
  prompt: document.querySelector("#prompt"),
  userName: document.querySelector("#userName"),
  userId: document.querySelector("#userId"),
  responseBox: document.querySelector("#responseBox"),
  traceList: document.querySelector("#traceList"),
  traceCount: document.querySelector("#traceCount"),
  tripStack: document.querySelector("#tripStack"),
  globeCanvas: document.querySelector("#globeCanvas"),
  globeCount: document.querySelector("#globeCount"),
  globeList: document.querySelector("#globeList"),
  globeZoomIn: document.querySelector("#globeZoomIn"),
  globeZoomOut: document.querySelector("#globeZoomOut"),
  globeReset: document.querySelector("#globeReset"),
  configForm: document.querySelector("#configForm"),
  hydraApiKey: document.querySelector("#hydraApiKey"),
  hydraTenantId: document.querySelector("#hydraTenantId"),
  openaiApiKey: document.querySelector("#openaiApiKey"),
  hydraBaseUrl: document.querySelector("#hydraBaseUrl"),
  openaiModel: document.querySelector("#openaiModel"),
  configStatusText: document.querySelector("#configStatusText"),
};

const STORAGE_KEY = "tripvault.trips.v2";
const WORLD_ATLAS_URL = "/countries-110m.json";

const placeDirectory = {
  amsterdam: { city: "Amsterdam", country: "Netherlands", lat: 52.3676, lon: 4.9041 },
  barcelona: { city: "Barcelona", country: "Spain", lat: 41.3874, lon: 2.1686 },
  copenhagen: { city: "Copenhagen", country: "Denmark", lat: 55.6761, lon: 12.5683 },
  iceland: { city: "Reykjavik", country: "Iceland", lat: 64.1466, lon: -21.9426 },
  kyoto: { city: "Kyoto", country: "Japan", lat: 35.0116, lon: 135.7681 },
  lisbon: { city: "Lisbon", country: "Portugal", lat: 38.7223, lon: -9.1393 },
  "mexico city": { city: "Mexico City", country: "Mexico", lat: 19.4326, lon: -99.1332 },
  "new york": { city: "New York", country: "United States", lat: 40.7128, lon: -74.006 },
  paris: { city: "Paris", country: "France", lat: 48.8566, lon: 2.3522 },
  rome: { city: "Rome", country: "Italy", lat: 41.9028, lon: 12.4964 },
  seoul: { city: "Seoul", country: "South Korea", lat: 37.5665, lon: 126.978 },
  tokyo: { city: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
};

const rememberedPlaces = [
  { ...placeDirectory.kyoto, status: "been", source: "Past trip" },
  { ...placeDirectory.rome, status: "been", source: "Past trip" },
];

const countryLabels = [
  { name: "United States", lat: 39, lon: -98 },
  { name: "Mexico", lat: 23, lon: -102 },
  { name: "Brazil", lat: -10, lon: -52 },
  { name: "Iceland", lat: 65, lon: -19 },
  { name: "Portugal", lat: 39.5, lon: -8 },
  { name: "Spain", lat: 40, lon: -4 },
  { name: "France", lat: 46, lon: 2 },
  { name: "Italy", lat: 42.5, lon: 12.5 },
  { name: "Denmark", lat: 56, lon: 10 },
  { name: "Egypt", lat: 27, lon: 30 },
  { name: "South Africa", lat: -30, lon: 24 },
  { name: "India", lat: 22, lon: 78 },
  { name: "China", lat: 35, lon: 103 },
  { name: "Japan", lat: 37, lon: 138 },
  { name: "South Korea", lat: 36, lon: 128 },
  { name: "Australia", lat: -25, lon: 134 },
];

const state = {
  logs: [],
  trips: loadTrips(),
  hydraConfigured: false,
  openaiConfigured: false,
  worldCountries: [],
  worldLoaded: false,
  globe: {
    rotation: -35,
    tilt: 0,
    zoom: 1,
    dragging: false,
    lastX: 0,
    lastY: 0,
    lastInteraction: 0,
  },
};

init();

async function init() {
  bindEvents();
  renderTrips();
  startGlobe();

  try {
    const status = await request("/api/status");
    state.hydraConfigured = status.hydraConfigured;
    state.openaiConfigured = status.openaiConfigured;
    renderConfig(status);
  } catch {
    els.configBadge.textContent = "Server offline";
    els.configBadge.className = "config-badge danger";
  }
}

function bindEvents() {
  els.seedBtn.addEventListener("click", seedMemory);
  els.planBtn.addEventListener("click", planTrip);
  els.configForm.addEventListener("submit", saveConfig);
  els.clearBtn.addEventListener("click", () => {
    els.prompt.value =
      "Plan 4 slow days in Lisbon for me and my vegetarian partner. Keep it walkable, not museum-heavy, and avoid early mornings.";
    renderResponse("Ready for the next trip.");
    state.logs = [];
    renderLogs();
  });

  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => {
      els.prompt.value = button.dataset.prompt;
      els.prompt.focus();
    });
  });
}

async function saveConfig(event) {
  event.preventDefault();

  const body = {
    hydraTenantId: els.hydraTenantId.value.trim(),
    hydraBaseUrl: els.hydraBaseUrl.value.trim() || "https://api.hydradb.com",
    openaiModel: els.openaiModel.value.trim() || "gpt-4.1-mini",
  };

  if (els.hydraApiKey.value.trim()) body.hydraApiKey = els.hydraApiKey.value.trim();
  if (els.openaiApiKey.value.trim()) body.openaiApiKey = els.openaiApiKey.value.trim();

  setBusy(true, "Validating...");
  try {
    const status = await request("/api/config", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (status.validation) status.hydraConfigured = Boolean(status.validation.ok);
    els.hydraApiKey.value = "";
    els.openaiApiKey.value = "";
    state.hydraConfigured = status.hydraConfigured;
    state.openaiConfigured = status.openaiConfigured;
    renderConfig(status);
  } catch (error) {
    renderResponse(`Config save failed: ${error.message}`);
  } finally {
    setBusy(false, "Ready");
  }
}

async function seedMemory() {
  setBusy(true, "Writing memories...");
  try {
    const payload = await request("/api/seed", {
      method: "POST",
      body: JSON.stringify(currentIdentity()),
    });
    state.logs = [...payload.logs, ...state.logs];
    renderLogs();
    renderResponse(
      payload.mode === "hydradb"
        ? "Travel memory is loaded."
        : "Memory is running in fallback mode until HydraDB is configured.",
    );
  } catch (error) {
    renderResponse(`Seed failed: ${error.message}`);
  } finally {
    setBusy(false, "Ready");
  }
}

async function planTrip() {
  const prompt = els.prompt.value.trim();
  if (!prompt) {
    renderResponse("Write a travel request first.");
    return;
  }

  setBusy(true, "Planning...");
  try {
    const payload = await request("/api/plan", {
      method: "POST",
      body: JSON.stringify({ ...currentIdentity(), prompt }),
    });

    const trip = {
      id: createId(),
      createdAt: new Date().toISOString(),
      prompt,
      answer: payload.answer,
      memories: payload.memories || [],
      itinerary: payload.itinerary,
    };

    state.trips = [trip, ...state.trips].slice(0, 12);
    saveTrips();
    state.logs = [...payload.logs, ...state.logs];
    state.hydraConfigured = payload.hydraConfigured;
    state.openaiConfigured = payload.openaiConfigured;

    renderResponse(payload.answer);
    renderTrips(trip.id);
    renderGlobeList();
    renderLogs();
  } catch (error) {
    renderResponse(`Planning failed: ${error.message}`);
  } finally {
    setBusy(false, "Ready");
  }
}

function currentIdentity() {
  return {
    userName: els.userName.value || "Vince",
    userId: els.userId.value || "demo_traveler",
  };
}

function renderConfig(status) {
  const hydra = status.hydraConfigured ? "HydraDB live" : "HydraDB missing";
  const openai = status.openaiConfigured ? "OpenAI live" : "OpenAI fallback";
  els.configBadge.textContent = `${hydra} · ${openai}`;
  els.configBadge.className = status.hydraConfigured
    ? "config-badge"
    : "config-badge warning";

  els.hydraTenantId.value = status.hydraTenantId || els.hydraTenantId.value;
  els.hydraBaseUrl.value = status.hydraBaseUrl || "https://api.hydradb.com";
  els.openaiModel.value = status.model || "gpt-4.1-mini";
}

function renderResponse(text) {
  els.responseBox.innerHTML = `
    <p class="section-label">Response</p>
    <p>${escapeHtml(text)}</p>
  `;
}

function renderTrips(openId = state.trips[0]?.id) {
  els.tripStack.innerHTML = "";

  if (!state.trips.length) {
    els.tripStack.innerHTML = `
      <div class="empty-trip-state">
        <strong>No trips yet</strong>
        <span>Your generated itineraries will appear here as expandable cards.</span>
      </div>
    `;
    return;
  }

  state.trips.forEach((trip) => {
    const card = document.createElement("details");
    card.className = "trip-card";
    card.open = trip.id === openId;
    card.innerHTML = tripCardMarkup(trip);
    els.tripStack.append(card);
  });
}

function startGlobe() {
  renderGlobeList();
  loadWorldAtlas().then(() => renderGlobeList()).catch(() => {
    state.worldLoaded = false;
  });
  let lastFrame = 0;
  bindGlobeControls();

  function frame(now) {
    if (now - lastFrame < 45) {
      requestAnimationFrame(frame);
      return;
    }
    lastFrame = now;
    if (!state.globe.dragging && Date.now() - state.globe.lastInteraction > 2500) {
      state.globe.rotation = (state.globe.rotation + 0.16) % 360;
    }
    drawGlobe();
    requestAnimationFrame(frame);
  }

  drawGlobe();
  requestAnimationFrame(frame);
  window.addEventListener("resize", () => drawGlobe());
}

function bindGlobeControls() {
  const canvas = els.globeCanvas;

  els.globeZoomIn.addEventListener("click", () => setGlobeZoom(state.globe.zoom + 0.16));
  els.globeZoomOut.addEventListener("click", () => setGlobeZoom(state.globe.zoom - 0.16));
  els.globeReset.addEventListener("click", () => {
    state.globe.rotation = -35;
    state.globe.tilt = 0;
    setGlobeZoom(1);
  });

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const direction = event.deltaY > 0 ? -0.1 : 0.1;
    setGlobeZoom(state.globe.zoom + direction);
  }, { passive: false });

  canvas.addEventListener("pointerdown", (event) => {
    state.globe.dragging = true;
    state.globe.lastX = event.clientX;
    state.globe.lastY = event.clientY;
    state.globe.lastInteraction = Date.now();
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!state.globe.dragging) return;
    const dx = event.clientX - state.globe.lastX;
    const dy = event.clientY - state.globe.lastY;
    state.globe.rotation = (state.globe.rotation + dx * 0.45) % 360;
    state.globe.tilt = clamp(state.globe.tilt + dy * 0.22, -38, 38);
    state.globe.lastX = event.clientX;
    state.globe.lastY = event.clientY;
    state.globe.lastInteraction = Date.now();
    drawGlobe();
  });

  const endDrag = (event) => {
    if (!state.globe.dragging) return;
    state.globe.dragging = false;
    state.globe.lastInteraction = Date.now();
    if (canvas.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => {
    state.globe.dragging = false;
  });
}

function setGlobeZoom(value) {
  state.globe.zoom = clamp(value, 0.72, 1.65);
  state.globe.lastInteraction = Date.now();
  drawGlobe();
}

async function loadWorldAtlas() {
  const response = await fetch(WORLD_ATLAS_URL, { cache: "force-cache" });
  if (!response.ok) throw new Error("World map failed to load");
  const topology = await response.json();
  state.worldCountries = decodeCountries(topology);
  state.worldLoaded = true;
}

function getMappedPlaces() {
  const places = [...rememberedPlaces];

  state.trips.forEach((trip) => {
    const destination = trip.itinerary?.destination || "";
    const match = findPlace(destination) || findPlace(trip.prompt || "");
    if (!match) return;

    places.push({
      ...match,
      status: "going",
      source: trip.itinerary?.duration || "Planned trip",
      createdAt: trip.createdAt,
    });
  });

  const deduped = new Map();
  places.forEach((place) => {
    const key = `${place.city}-${place.country}-${place.status}`;
    deduped.set(key, place);
  });
  return [...deduped.values()];
}

function findPlace(text) {
  const lower = String(text || "").toLowerCase();
  const key = Object.keys(placeDirectory)
    .sort((a, b) => b.length - a.length)
    .find((place) => lower.includes(place));
  return key ? placeDirectory[key] : null;
}

function renderGlobeList() {
  const places = getMappedPlaces();
  els.globeCount.textContent = `${places.length} place${places.length === 1 ? "" : "s"} mapped`;
  els.globeList.innerHTML = places
    .map(
      (place) => `
        <div class="globe-place">
          <span class="${place.status}"></span>
          <div>
            <strong>${escapeHtml(place.city)}</strong>
            <small>${escapeHtml(place.country)} · ${place.status === "been" ? "been" : "going"}</small>
          </div>
        </div>
      `,
    )
    .join("");
}

function drawGlobe() {
  const canvas = els.globeCanvas;
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const size = Math.max(260, Math.floor(Math.min(rect.width || 420, 420)));
  const ratio = window.devicePixelRatio || 1;

  canvas.width = size * ratio;
  canvas.height = size * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.42 * state.globe.zoom;
  const rotation = state.globe.rotation;
  const tilt = state.globe.tilt;

  const gradient = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.35, radius * 0.2, cx, cy, radius);
  gradient.addColorStop(0, "#ffffff");
  gradient.addColorStop(1, "#e8e8e8");

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
  ctx.clip();
  drawGrid(ctx, cx, cy, radius, rotation, tilt);
  if (state.worldLoaded) {
    drawCountries(ctx, cx, cy, radius, rotation, tilt);
  } else {
    drawLandFallback(ctx, cx, cy, radius, rotation, tilt);
  }
  drawCountryLabels(ctx, cx, cy, radius, rotation, tilt);
  drawRouteLines(ctx, cx, cy, radius, rotation, tilt);
  drawPlaceDots(ctx, cx, cy, radius, rotation, tilt);
  ctx.restore();
}

function drawGrid(ctx, cx, cy, radius, rotation, tilt) {
  ctx.strokeStyle = "rgba(17, 17, 17, 0.16)";
  ctx.lineWidth = 1;

  for (let lat = -60; lat <= 60; lat += 30) {
    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 4) {
      const point = project(lat, lon, rotation, tilt, cx, cy, radius);
      if (!point.visible) continue;
      if (lon === -180) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
  }

  for (let lon = -150; lon <= 180; lon += 30) {
    ctx.beginPath();
    let started = false;
    for (let lat = -80; lat <= 80; lat += 4) {
      const point = project(lat, lon, rotation, tilt, cx, cy, radius);
      if (!point.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(point.x, point.y);
        started = true;
      } else {
        ctx.lineTo(point.x, point.y);
      }
    }
    ctx.stroke();
  }
}

function drawCountries(ctx, cx, cy, radius, rotation, tilt) {
  ctx.fillStyle = "rgba(17, 17, 17, 0.1)";
  ctx.strokeStyle = "rgba(17, 17, 17, 0.42)";
  ctx.lineWidth = 0.75;

  state.worldCountries.forEach((country) => {
    country.polygons.forEach((polygon) => {
      polygon.forEach((ring) => {
        ctx.beginPath();
        let started = false;
        let points = 0;
        ring.forEach(([lon, lat]) => {
          const point = project(lat, lon, rotation, tilt, cx, cy, radius);
          if (!point.visible) {
            started = false;
            return;
          }
          if (!started) {
            ctx.moveTo(point.x, point.y);
            started = true;
          } else {
            ctx.lineTo(point.x, point.y);
          }
          points += 1;
        });
        if (points > 2) {
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      });
    });
  });
}

function drawLandFallback(ctx, cx, cy, radius, rotation, tilt) {
  const land = [
    [
      [50, -125],
      [58, -90],
      [44, -70],
      [25, -82],
      [18, -105],
      [36, -124],
    ],
    [
      [12, -80],
      [-8, -64],
      [-34, -58],
      [-52, -70],
      [-18, -78],
    ],
    [
      [57, -10],
      [64, 35],
      [45, 78],
      [28, 104],
      [10, 80],
      [5, 20],
      [30, -8],
    ],
    [
      [30, 8],
      [8, 24],
      [-28, 24],
      [-35, 10],
      [-2, -12],
    ],
    [
      [-12, 112],
      [-34, 116],
      [-38, 145],
      [-20, 153],
      [-10, 132],
    ],
  ];

  ctx.fillStyle = "rgba(17, 17, 17, 0.09)";
  ctx.strokeStyle = "rgba(17, 17, 17, 0.18)";
  ctx.lineWidth = 1;

  land.forEach((shape) => {
    ctx.beginPath();
    let started = false;
    shape.forEach(([lat, lon]) => {
      const point = project(lat, lon, rotation, tilt, cx, cy, radius);
      if (!point.visible) return;
      if (!started) {
        ctx.moveTo(point.x, point.y);
        started = true;
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });
    if (started) {
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  });
}

function drawCountryLabels(ctx, cx, cy, radius, rotation, tilt) {
  const mappedCountries = getMappedPlaces().map((place) => ({
    name: place.country,
    lat: place.lat + 4,
    lon: place.lon + 4,
    emphasis: true,
  }));
  const labels = [...countryLabels, ...mappedCountries];
  const seen = new Set();

  ctx.font = `800 ${Math.max(9, Math.floor(radius * 0.052))}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  labels.forEach((label) => {
    const key = `${label.name}-${Math.round(label.lat)}-${Math.round(label.lon)}`;
    if (seen.has(key)) return;
    seen.add(key);

    const point = project(label.lat, label.lon, rotation, tilt, cx, cy, radius);
    if (!point.visible || point.z < 0.12) return;

    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fillStyle = label.emphasis ? "#111111" : "rgba(17, 17, 17, 0.66)";
    ctx.strokeText(label.name, point.x, point.y);
    ctx.fillText(label.name, point.x, point.y);
  });
}

function drawRouteLines(ctx, cx, cy, radius, rotation, tilt) {
  const places = getRoutePlaces();
  if (places.length < 2) return;

  for (let index = 0; index < places.length - 1; index += 1) {
    const from = places[index];
    const to = places[index + 1];
    const futureLeg = from.status === "going" || to.status === "going";
    const samples = greatCircleSamples(from, to, 42);

    ctx.save();
    ctx.strokeStyle = futureLeg ? "rgba(17, 17, 17, 0.78)" : "rgba(217, 93, 57, 0.74)";
    ctx.lineWidth = futureLeg ? 2.6 : 2.1;
    ctx.setLineDash(futureLeg ? [7, 6] : []);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    let drawing = false;
    ctx.beginPath();
    samples.forEach((sample) => {
      const point = project(sample.lat, sample.lon, rotation, tilt, cx, cy, radius);
      if (!point.visible || point.z < 0.02) {
        if (drawing) {
          ctx.stroke();
          ctx.beginPath();
          drawing = false;
        }
        return;
      }

      if (!drawing) {
        ctx.moveTo(point.x, point.y);
        drawing = true;
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });
    if (drawing) ctx.stroke();
    ctx.restore();

    drawRouteArrow(ctx, samples, rotation, tilt, cx, cy, radius, futureLeg);
  }
}

function getRoutePlaces() {
  const planned = state.trips
    .slice()
    .reverse()
    .map((trip) => {
      const destination = trip.itinerary?.destination || "";
      const match = findPlace(destination) || findPlace(trip.prompt || "");
      return match
        ? {
            ...match,
            status: "going",
            source: trip.itinerary?.duration || "Planned trip",
            createdAt: trip.createdAt,
          }
        : null;
    })
    .filter(Boolean);

  const route = [...rememberedPlaces, ...planned];
  const deduped = [];
  route.forEach((place) => {
    const previous = deduped[deduped.length - 1];
    if (previous && previous.city === place.city && previous.country === place.country) return;
    deduped.push(place);
  });
  return deduped;
}

function greatCircleSamples(from, to, steps) {
  const start = latLonToVector(from.lat, from.lon);
  const end = latLonToVector(to.lat, to.lon);
  const dot = clamp(start.x * end.x + start.y * end.y + start.z * end.z, -1, 1);
  const omega = Math.acos(dot);

  if (omega < 0.0001) return [from, to];

  const sinOmega = Math.sin(omega);
  const samples = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    const vector = {
      x: a * start.x + b * end.x,
      y: a * start.y + b * end.y,
      z: a * start.z + b * end.z,
    };
    samples.push(vectorToLatLon(vector));
  }
  return samples;
}

function drawRouteArrow(ctx, samples, rotation, tilt, cx, cy, radius, futureLeg) {
  const visible = samples
    .map((sample) => project(sample.lat, sample.lon, rotation, tilt, cx, cy, radius))
    .filter((point) => point.visible && point.z > 0.02);
  if (visible.length < 4) return;

  const end = visible[Math.floor(visible.length * 0.72)];
  const start = visible[Math.max(0, Math.floor(visible.length * 0.72) - 2)];
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const size = futureLeg ? 8 : 6;

  ctx.save();
  ctx.translate(end.x, end.y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.65, -size * 0.55);
  ctx.lineTo(-size * 0.35, 0);
  ctx.lineTo(-size * 0.65, size * 0.55);
  ctx.closePath();
  ctx.fillStyle = futureLeg ? "#111111" : "#d95d39";
  ctx.fill();
  ctx.restore();
}

function latLonToVector(lat, lon) {
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return {
    x: cosLat * Math.cos(lonRad),
    y: Math.sin(latRad),
    z: cosLat * Math.sin(lonRad),
  };
}

function vectorToLatLon(vector) {
  const length = Math.hypot(vector.x, vector.y, vector.z) || 1;
  const x = vector.x / length;
  const y = vector.y / length;
  const z = vector.z / length;
  return {
    lat: (Math.asin(y) * 180) / Math.PI,
    lon: (Math.atan2(z, x) * 180) / Math.PI,
  };
}

function drawPlaceDots(ctx, cx, cy, radius, rotation, tilt) {
  getMappedPlaces().forEach((place) => {
    const point = project(place.lat, place.lon, rotation, tilt, cx, cy, radius);
    if (!point.visible) return;

    const dotRadius = place.status === "going" ? 5.5 : 4.2;
    ctx.beginPath();
    ctx.arc(point.x, point.y, dotRadius + 4, 0, Math.PI * 2);
    ctx.fillStyle = place.status === "going" ? "rgba(17, 17, 17, 0.12)" : "rgba(217, 93, 57, 0.16)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(point.x, point.y, dotRadius, 0, Math.PI * 2);
    ctx.fillStyle = place.status === "going" ? "#111111" : "#d95d39";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    const label = `${place.city}`;
    ctx.font = `900 ${Math.max(10, Math.floor(radius * 0.056))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
    ctx.fillStyle = place.status === "going" ? "#111111" : "#9d3f27";
    ctx.strokeText(label, point.x + dotRadius + 7, point.y);
    ctx.fillText(label, point.x + dotRadius + 7, point.y);
  });
}

function decodeCountries(topology) {
  const transform = topology.transform || { scale: [1, 1], translate: [0, 0] };
  const arcs = topology.arcs.map((arc) => decodeArc(arc, transform));
  const geometries = topology.objects?.countries?.geometries || [];

  return geometries.map((geometry) => ({
    name: geometry.properties?.name || geometry.id || "Country",
    polygons: geometryToPolygons(geometry, arcs),
  }));
}

function decodeArc(arc, transform) {
  let x = 0;
  let y = 0;
  return arc.map((point) => {
    x += point[0];
    y += point[1];
    return [x * transform.scale[0] + transform.translate[0], y * transform.scale[1] + transform.translate[1]];
  });
}

function geometryToPolygons(geometry, arcs) {
  if (geometry.type === "Polygon") {
    return [geometry.arcs.map((ring) => stitchRing(ring, arcs))];
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.arcs.map((polygon) => polygon.map((ring) => stitchRing(ring, arcs)));
  }
  return [];
}

function stitchRing(ring, arcs) {
  const coordinates = [];
  ring.forEach((arcIndex, index) => {
    const arc = arcIndex >= 0 ? arcs[arcIndex] : [...arcs[~arcIndex]].reverse();
    coordinates.push(...(index === 0 ? arc : arc.slice(1)));
  });
  return coordinates;
}

function project(lat, lon, rotation, tilt, cx, cy, radius) {
  const latRad = (lat * Math.PI) / 180;
  const lonRad = ((lon + rotation) * Math.PI) / 180;
  const tiltRad = (tilt * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  const sphereX = cosLat * Math.sin(lonRad);
  const sphereY = Math.sin(latRad);
  const sphereZ = cosLat * Math.cos(lonRad);
  const tiltedY = sphereY * Math.cos(tiltRad) - sphereZ * Math.sin(tiltRad);
  const tiltedZ = sphereY * Math.sin(tiltRad) + sphereZ * Math.cos(tiltRad);
  const x = cx + radius * sphereX;
  const y = cy - radius * tiltedY;
  return { x, y, visible: tiltedZ > -0.08, z: tiltedZ };
}

function tripCardMarkup(trip) {
  const itinerary = trip.itinerary;
  const date = formatDate(trip.createdAt);

  return `
    <summary class="trip-summary">
      <img src="${escapeAttribute(itinerary.imageUrl)}" alt="${escapeAttribute(itinerary.destination)}" />
      <div class="trip-summary-main">
        <h3>${escapeHtml(itinerary.title)}</h3>
        <p>${escapeHtml(itinerary.destination)} · ${escapeHtml(itinerary.duration)}</p>
      </div>
      <div class="trip-summary-meta">
        <time>${escapeHtml(date)}</time>
      </div>
    </summary>

    <div class="trip-expanded">
      <section class="expanded-hero">
        <img src="${escapeAttribute(itinerary.imageUrl)}" alt="${escapeAttribute(itinerary.destination)}" />
        <div>
          <span>${escapeHtml(itinerary.duration)}</span>
          <h2>${escapeHtml(itinerary.destination)}</h2>
        </div>
      </section>

      <section class="trip-section">
        <div>
          <p class="section-label">Why this fits</p>
          <p class="strong-copy">${escapeHtml(itinerary.summary)}</p>
        </div>
        <div class="style-tags">
          ${stringArray(itinerary.travelStyle).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
        </div>
      </section>

      <section class="trip-section compact">
        <div>
          <p class="section-label">Remembered</p>
          <ul class="signal-list">
            ${stringArray(itinerary.rememberedSignals).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
          </ul>
        </div>
      </section>

      <section class="day-grid">
        ${dayCardsMarkup(itinerary.days)}
      </section>

      <section class="bottom-grid">
        ${listPanelMarkup("Food", "Reservation logic", itinerary.foodNotes)}
        ${listPanelMarkup("Avoid", "Past mistakes blocked", itinerary.avoid)}
        ${listPanelMarkup("Next", "Booking moves", itinerary.nextActions, true)}
      </section>
    </div>
  `;
}

function dayCardsMarkup(days = []) {
  return days
    .map(
      (day) => `
        <article class="day-card">
          <div class="day-number">Day ${escapeHtml(day.day)}</div>
          <h3>${escapeHtml(day.title)}</h3>
          <dl>
            <div>
              <dt>Morning</dt>
              <dd>${escapeHtml(day.morning)}</dd>
            </div>
            <div>
              <dt>Afternoon</dt>
              <dd>${escapeHtml(day.afternoon)}</dd>
            </div>
            <div>
              <dt>Evening</dt>
              <dd>${escapeHtml(day.evening)}</dd>
            </div>
          </dl>
          <p class="memory-hook">${escapeHtml(day.memoryHook)}</p>
        </article>
      `,
    )
    .join("");
}

function listPanelMarkup(label, title, items = [], wide = false) {
  return `
    <div class="list-panel ${wide ? "wide" : ""}">
      <div class="panel-heading">
        <p class="section-label">${escapeHtml(label)}</p>
        <h3>${escapeHtml(title)}</h3>
      </div>
      <ul>
        ${stringArray(items).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
      </ul>
    </div>
  `;
}

function renderLogs() {
  els.traceCount.textContent = `${state.logs.length} event${state.logs.length === 1 ? "" : "s"}`;
  els.traceList.innerHTML = "";

  if (!state.logs.length) {
    els.traceList.innerHTML =
      '<div class="empty-state">No trace yet. Generate a trip to see memory reads and writes.</div>';
    return;
  }

  state.logs.forEach((log) => {
    const row = document.createElement("article");
    row.className = `trace-row ${statusClass(log.status)}`;
    row.innerHTML = `
      <div class="trace-main">
        <strong>${escapeHtml(log.step || "event")}</strong>
        <span>${escapeHtml(log.endpoint || "")}</span>
      </div>
      <p>${escapeHtml(log.detail || "")}</p>
      <div class="trace-meta">
        <span>${escapeHtml(log.status || "unknown")}</span>
        ${log.latencyMs ? `<span>${escapeHtml(String(log.latencyMs))}ms</span>` : ""}
        ${log.requestId ? `<span>request ${escapeHtml(log.requestId)}</span>` : ""}
      </div>
    `;
    els.traceList.append(row);
  });
}

function statusClass(status = "") {
  if (status.includes("success") || status.includes("complete")) return "ok";
  if (status.includes("error")) return "bad";
  if (status.includes("fallback") || status.includes("missing")) return "warn";
  return "";
}

function setBusy(isBusy, message) {
  els.planBtn.disabled = isBusy;
  els.seedBtn.disabled = isBusy;
  els.runState.textContent = message;
  document.body.classList.toggle("is-busy", isBusy);
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || response.statusText);
  return payload;
}

function loadTrips() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTrips() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.trips));
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `trip_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function stringArray(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

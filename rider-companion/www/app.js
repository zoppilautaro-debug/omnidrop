// OmniDrop π Rider companion: background GPS + new-order alerts.
const API_BASE = "https://omnidrop-iota.vercel.app";
const TOKEN_KEY = "omnidrop_device_token";
const EXPIRED_MSG = "Credencial inválida: generá una nueva en Pi Browser";
const REVOKED_MSG = "Este celular fue desvinculado (se vinculó otro). Volvé a vincularlo desde Pi Browser.";

const $ = (id) => document.getElementById(id);
const P = (window.Capacitor && window.Capacitor.Plugins) || {};
const Geo = P.BackgroundGeolocation;
const Notif = P.LocalNotifications;
const Prefs = P.Preferences;
const LocSettings = P.LocationSettings; // Bloque 7C: optional local plugin

let token = "";
let claims = null;
let watcherId = null;
let onShift = false;
let timer = null;
let lastSendAt = 0;
let lastPollAt = 0;
let knownIds = null; // null until first successful poll
let starting = false;
let startedAt = 0;
let lastLocAt = 0;
let permDenied = false;
let blocked = null; // Bloque 7C: null | "settings" | "perm"

const pad = (n) => String(n).padStart(2, "0");
const hhmmss = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

// Decode claims client-side (no signature verification).
function decode(t) {
  try {
    const b64 = t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(escape(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))));
    const c = JSON.parse(json);
    return c && c.kind === "rider_device" ? c : null;
  } catch (e) { return null; }
}

function setMsg(t) { $("msg").textContent = t || ""; }

function credValid() {
  // Bloque 7C: the credential is persistent; exp is honored only if present.
  return !!claims && !(claims.exp && claims.exp * 1000 < Date.now());
}

function renderLink() {
  $("linkInfo").textContent = credValid() ? `Vinculado como ${claims.riderId}` : "Sin credencial";
}

function renderShift() {
  $("toggle").textContent = onShift ? "■ Detener turno" : "▶ Iniciar turno (GPS en segundo plano)";
}

async function setupNotifications() {
  if (!Notif) return;
  try { await Notif.requestPermissions(); } catch (e) {}
  try {
    await Notif.createChannel({ id: "omnidrop_orders", name: "Pedidos nuevos", description: "Aviso con sonido de pedidos nuevos", importance: 5, visibility: 1, vibration: true, lights: true });
  } catch (e) {}
}

async function authFail() {
  await clearToken(); // Bloque 7C: avoid an auto-start retry loop with a bad credential
  setMsg(EXPIRED_MSG);
}

// Bloque 7C: another phone was linked later; drop the credential.
async function revoked() {
  await clearToken();
  setMsg(REVOKED_MSG);
}

async function isRevoked(r) {
  if (r.status !== 401) return false;
  try { const d = await r.clone().json(); return !!d && d.reason === "device_revoked"; } catch (e) { return false; }
}

async function sendLocation(loc) {
  lastSendAt = Date.now();
  const body = { riderId: claims.riderId, latitude: loc.latitude, longitude: loc.longitude };
  if (Number.isFinite(loc.accuracy) && loc.accuracy >= 0) body.accuracyM = loc.accuracy;
  if (Number.isFinite(loc.bearing) && loc.bearing >= 0 && loc.bearing < 360) body.headingDeg = loc.bearing;
  if (Number.isFinite(loc.speed) && loc.speed >= 0) body.speedKmh = loc.speed * 3.6;
  const t = hhmmss(new Date());
  try {
    const r = await fetch(`${API_BASE}/api/rider-location`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-omnidrop-device-token": token },
      body: JSON.stringify(body),
    });
    if (await isRevoked(r)) {
      await revoked();
    } else if (r.status === 401 || r.status === 403) {
      $("lastSend").textContent = `Último envío: ${t} · Error ${r.status} (credencial inválida)`;
      authFail();
    } else if (r.ok) {
      $("lastSend").textContent = `Último envío: ${t} · OK`;
      $("gpsStatus").textContent = "Enviando";
    } else {
      $("lastSend").textContent = `Último envío: ${t} · Error ${r.status}`;
    }
  } catch (e) {
    $("lastSend").textContent = `Último envío: ${t} · Sin conexión`;
  }
}

async function poll() {
  lastPollAt = Date.now();
  try {
    const r = await fetch(`${API_BASE}/api/rider-device/poll`, { headers: { "x-omnidrop-device-token": token } });
    if (await isRevoked(r)) { await revoked(); return; }
    if (r.status === 401 || r.status === 403) { authFail(); return; }
    if (!r.ok) return;
    const data = await r.json();
    const ids = (data.available || []).map((o) => o.id);
    $("ordersInfo").textContent = `Pedidos disponibles: ${ids.length}`;
    if (knownIds && Notif && ids.some((id) => !knownIds.has(id))) {
      try {
        await Notif.schedule({ notifications: [{
          id: Date.now() % 2147483647,
          title: "🛵 ¡Pedido nuevo disponible!",
          body: "Abrí OmniDrop en Pi Browser para tomarlo.",
          channelId: "omnidrop_orders",
        }] });
      } catch (e) {}
    }
    knownIds = new Set(ids);
  } catch (e) {}
}

function onLocation(loc, err) {
  try {
    if (err) {
      if (err.code === "NOT_AUTHORIZED") {
        $("gpsStatus").textContent = "Permiso de ubicación denegado";
        $("settingsBtn").hidden = false;
        permDenied = true;
        showBlock("perm");
      }
      return;
    }
    if (!loc || !onShift) return;
    lastLocAt = Date.now();
    permDenied = false;
    hideBlock();
    if (Date.now() - lastSendAt >= 5000) sendLocation(loc);
    if (Date.now() - lastPollAt >= 10000) poll();
  } catch (e) {}
}

async function startShift() {
  if (onShift) return;
  if (!Geo) return setMsg("Abrí esta pantalla desde la app Android");
  if (!credValid()) return setMsg(EXPIRED_MSG);
  setMsg("");
  permDenied = false;
  startedAt = Date.now();
  $("settingsBtn").hidden = true;
  await setupNotifications();
  onShift = true;
  knownIds = null;
  renderShift();
  $("gpsStatus").textContent = "Esperando GPS…";
  try {
    watcherId = await Geo.addWatcher({
      backgroundTitle: "OmniDrop π Rider en turno",
      backgroundMessage: "Compartiendo tu ubicación con el pedido activo",
      requestPermissions: true,
      stale: false,
      distanceFilter: 10,
    }, onLocation);
  } catch (e) {
    onShift = false;
    renderShift();
    $("gpsStatus").textContent = "Detenido";
    return setMsg("No se pudo iniciar el GPS");
  }
  poll();
  timer = setInterval(poll, 15000);
}

async function stopShift() {
  const id = watcherId;
  watcherId = null;
  onShift = false;
  if (timer) { clearInterval(timer); timer = null; }
  if (id && Geo) { try { await Geo.removeWatcher({ id }); } catch (e) {} }
  $("gpsStatus").textContent = "Detenido";
  renderShift();
}

// Bloque 7C: GPS guardian (blocking overlay while location is unusable).
function showBlock(kind) {
  blocked = kind;
  $("blockTitle").textContent = "📍 Activá la ubicación del celular para trabajar";
  $("blockText").textContent = kind === "perm"
    ? "OmniDrop π Rider no tiene permiso de ubicación. Sin eso no podemos asignarte pedidos."
    : "Sin ubicación activa no podemos asignarte pedidos ni mostrar tu recorrido al cliente.";
  $("blockOpen").textContent = kind === "perm" ? "Dar permiso de ubicación" : "Abrir ajustes de ubicación";
  $("block").hidden = false;
}

function hideBlock() {
  blocked = null;
  $("block").hidden = true;
}

async function locEnabled() {
  if (!LocSettings) return true; // plugin missing: skip this check
  try { const r = await LocSettings.status(); return !r || r.enabled !== false; } catch (e) { return true; }
}

async function guardTick() {
  if (!credValid() || !Geo || starting) return;
  if (!(await locEnabled())) return showBlock("settings");
  if (onShift && permDenied) return showBlock("perm");
  if (onShift && Date.now() - startedAt > 25000 && lastLocAt < startedAt) return showBlock("settings");
  hideBlock();
  if (!onShift) {
    starting = true;
    try { await startShift(); } finally { starting = false; }
  }
}

// Retry: forget a denied permission and restart the watcher.
async function retryGuard() {
  permDenied = false;
  if (onShift) await stopShift();
  hideBlock();
  guardTick();
}

function openBlockSettings() {
  try {
    if (blocked === "perm") Geo && Geo.openSettings();
    else if (LocSettings) LocSettings.open();
    else Geo && Geo.openSettings();
  } catch (e) {}
}

async function saveToken() {
  const t = $("token").value.trim();
  const c = decode(t);
  if (!c) return setMsg("Credencial inválida");
  token = t; claims = c;
  setTimeout(guardTick, 0); // Bloque 7C: start right after linking
  try { if (Prefs) await Prefs.set({ key: TOKEN_KEY, value: t }); } catch (e) {}
  $("token").value = "";
  setMsg("Credencial guardada");
  renderLink();
}

async function clearToken() {
  await stopShift();
  token = ""; claims = null;
  try { if (Prefs) await Prefs.remove({ key: TOKEN_KEY }); } catch (e) {}
  $("token").value = "";
  setMsg("");
  renderLink();
}

async function init() {
  $("save").onclick = saveToken;
  $("clear").onclick = clearToken;
  $("toggle").onclick = () => (onShift ? stopShift() : startShift());
  $("settingsBtn").onclick = () => { try { Geo && Geo.openSettings(); } catch (e) {} };
  if (!Geo || !Notif || !Prefs) {
    setMsg("Abrí esta pantalla desde la app Android");
    ["save", "clear", "toggle"].forEach((id) => ($(id).disabled = true));
    return;
  }
  try {
    const r = await Prefs.get({ key: TOKEN_KEY });
    if (r && r.value) { token = r.value; claims = decode(token); }
  } catch (e) {}
  renderLink();
  await setupNotifications();
  $("blockOpen").onclick = openBlockSettings;
  $("blockRetry").onclick = retryGuard;
  // Bloque 7C: auto-start on load/resume (also covers omnidrop-rider://start).
  document.addEventListener("resume", retryGuard);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") guardTick(); });
  setInterval(guardTick, 10000);
  guardTick();
}

init();

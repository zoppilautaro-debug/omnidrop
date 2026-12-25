// OmniDrop GPS companion (Bloque 7D).
// The GPS and the heartbeat run in the native RiderTrackingService during shifts,
// not here: this screen links the phone, walks the rider through the permissions
// and shows what the service is doing. GPS is sent only while the rider's shift
// (started in Pi Browser) is active.
// Pi Testnet pilot (branch testnet), never the Mainnet deploy. Same address in RiderTrackingService.java.
const API_BASE = "https://omnidrop-git-testnet-taro-36e3.vercel.app";
const TOKEN_KEY = "omnidrop_device_token"; // read by the native service too
const AUTOSTART_KEY = "omnidrop_autostart_ok"; // R2: Xiaomi "Inicio automático" confirmed by the rider
const DEAD_REASONS = ["device_revoked", "invalid_device_token", "unknown_user", "role_forbidden", "suspended"];

const $ = (id) => document.getElementById(id);
const P = (window.Capacitor && window.Capacitor.Plugins) || {};
const Prefs = P.Preferences;
const Native = P.LocationSettings; // local plugin (MainActivity)

let token = "";
let claims = null;
let gen = 0; // Bloque 7D: bumps on every save/clear; stale answers are ignored
let busy = false;
let autostartOk = false;

const pad = (n) => String(n).padStart(2, "0");
const hhmmss = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const code = (t) => t.slice(-6);

function setMsg(text, ok) {
  $("msg").textContent = text || "";
  $("msg").className = ok ? "ok" : "err";
}

// Decode claims client-side (no signature check; the server checks on save).
function decode(t) {
  try {
    const b64 = t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(escape(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))));
    const c = JSON.parse(json);
    return c && c.kind === "rider_device" ? c : null;
  } catch (e) { return null; }
}

function reasonText(reason, t) {
  switch (reason) {
    case "device_revoked":
      return `Esta credencial ya fue reemplazada por otra más nueva. Copiá la última que muestra Pi Browser${t ? ` (el código no es ${code(t)})` : ""}.`;
    case "invalid_device_token": return "Credencial inválida o incompleta: copiala de nuevo desde Pi Browser.";
    case "unknown_user": return "La cuenta de esta credencial no existe en OmniDrop.";
    case "role_forbidden": return "Esta cuenta ya no es rider: pedí que te habiliten de nuevo.";
    case "suspended": return "La cuenta está suspendida.";
    case "schema_update_required": return "Falta actualizar la base de OmniDrop (SQL del Bloque 7D). Avisale al administrador.";
    case "offline": return "Sin conexión: no se pudo verificar. Probá de nuevo.";
    default: return `No se pudo verificar la credencial (${reason}).`;
  }
}

function render() {
  const linked = !!token && !!claims;
  $("linkForm").hidden = linked;
  $("linkedBox").hidden = !linked;
  $("shiftBox").hidden = !linked;
  if (linked) $("linkInfo").textContent = `✅ Celular vinculado como ${claims.riderId} · código ${code(token)}`;
  $("save").disabled = busy;
  $("clear").disabled = busy;
}

// ------------------------------------------------------------ link / unlink

async function stopAll() {
  try { await Native.stopService(); } catch (e) {}
  try { await Prefs.remove({ key: TOKEN_KEY }); } catch (e) {}
  token = ""; claims = null;
}

async function verify(t) {
  try {
    const r = await fetch(`${API_BASE}/api/rider-device/poll`, { headers: { "x-omnidrop-device-token": t } });
    if (r.ok) return null;
    const d = await r.json().catch(() => null);
    return (d && d.reason) || `HTTP ${r.status}`;
  } catch (e) { return "offline"; }
}

// Bloque 7D: atomic save — stop the old service, wipe, check the new credential, then store it.
async function saveToken() {
  const my = ++gen;
  busy = true;
  await stopAll();
  render();
  const t = $("token").value.replace(/\s+/g, "");
  const c = decode(t);
  if (!c) { busy = false; render(); return setMsg("Eso no es una credencial de OmniDrop GPS. Copiala de nuevo desde Pi Browser."); }
  if (c.exp || !c.did) {
    busy = false; render();
    return setMsg("Esta credencial es vieja (de una versión anterior). En OmniDrop (Pi Browser), Perfil del Rider, tocá \"¿Borraste la app? Reactivar\" y copiá la nueva.");
  }
  setMsg("Verificando con el servidor…", true);
  const reason = await verify(t);
  if (my !== gen) return; // another save/clear happened meanwhile
  busy = false;
  if (reason) { render(); return setMsg(reasonText(reason, t)); }
  try { await Prefs.set({ key: TOKEN_KEY, value: t }); } catch (e) {}
  token = t; claims = c;
  $("token").value = "";
  setMsg(`✅ Celular vinculado · código ${code(t)}`, true);
  render();
  refresh(true);
}

async function clearToken() {
  gen++;
  busy = false;
  await stopAll();
  $("token").value = "";
  setMsg("");
  render();
}

// ------------------------------------------------- setup assistant + status

const CHECKS = [
  ["gps", "Ubicación del celular encendida"],
  ["background", "Ubicación: \"Permitir todo el tiempo\""],
  ["battery", "Batería sin restricciones"],
  ["notifications", "Notificaciones activadas"],
  // APK v1.2: the strong new-order alarm must not be muted or lowered.
  ["alarm", "Alarma de pedidos nuevos activada"],
];

function renderChecks(c) {
  $("checks").innerHTML = "";
  for (const [key, label] of CHECKS) {
    const ok = key === "background" ? c.location && c.background : !!c[key];
    const row = document.createElement("div");
    row.className = "check";
    const span = document.createElement("span");
    span.textContent = `${ok ? "✅" : "❌"} ${label}`;
    row.appendChild(span);
    if (!ok) {
      const b = document.createElement("button");
      b.textContent = "Activar";
      b.onclick = () => { Native.fix({ item: key === "background" && !c.location ? "location" : key }).catch(() => {}); };
      row.appendChild(b);
    }
    $("checks").appendChild(row);
  }
  // R2: Xiaomi / Redmi / POCO: "Inicio automático" cannot be read, so the rider confirms it.
  if (c.xiaomi) {
    const row = document.createElement("div");
    row.className = "check";
    const span = document.createElement("span");
    span.textContent = `${autostartOk ? "✅" : "❌"} Inicio automático activado (Xiaomi)`;
    row.appendChild(span);
    if (!autostartOk) {
      const open = document.createElement("button");
      open.textContent = "Abrir";
      open.onclick = () => { Native.fix({ item: "autostart" }).catch(() => {}); };
      const done = document.createElement("button");
      done.textContent = "Ya lo activé";
      done.onclick = async () => {
        autostartOk = true;
        try { await Prefs.set({ key: AUTOSTART_KEY, value: "1" }); } catch (e) {}
        refresh(true);
      };
      row.appendChild(open);
      row.appendChild(done);
    }
    $("checks").appendChild(row);
  }
}

async function refresh(forceStart) {
  if (!token || busy) return;
  const my = gen; // a save/clear during the awaits below wins
  let c;
  try { c = await Native.checks(); } catch (e) { return; }
  if (my !== gen) return;
  const ready = c.gps && c.location && c.background && c.battery && c.notifications && c.alarm && (!c.xiaomi || autostartOk);
  renderChecks(c);
  $("block").hidden = ready;
  if (!ready) return;

  let s = {};
  try { s = await Native.serviceStatus(); } catch (e) {}
  if (my !== gen) return;
  if (DEAD_REASONS.includes(s.error)) {
    // The service removed the credential: show why and ask for a new one.
    const reason = s.error;
    await stopAll();
    setMsg(reasonText(reason, ""));
    return render();
  }
  if (forceStart) {
    try { await Native.startService(); } catch (e) {}
    return refresh(false);
  }

  $("gpsStatus").textContent =
    s.shift === "active" && s.state === "tracking" ? "🟢 En turno · enviando tu ubicación"
    : s.shift === "paused" ? "⏸️ Turno en pausa · GPS apagado"
    : "⚪ GPS apagado · iniciá el turno en OmniDrop (Pi Browser)";
  $("lastSend").textContent = s.lastSendAt ? `Último envío: ${hhmmss(Number(s.lastSendAt))} · ${s.lastSendResult || ""}` : "Último envío: —";
  $("ordersInfo").textContent = `Pedidos disponibles: ${s.available || "—"}`;
  $("svcError").textContent = s.error && s.error !== "offline" ? reasonText(s.error, "") : s.error === "offline" ? "Sin conexión con OmniDrop" : "";
}

// APK v1.2.1: "Probar alarma": the real new-order sound, with the phone's ALARM volume
// (v1.2.2: 12 s, the 7 s ramp up + 5 s at full volume).
async function testAlarm() {
  try {
    const r = await Native.testAlarm();
    if (r && r.ok) return setMsg("🔔 Probando la alarma (12 s)…", true);
  } catch (e) {}
  setMsg("No se pudo probar la alarma. Revisá que el celular esté vinculado y con los permisos activados.");
}

async function init() {
  if (!Native || !Prefs) {
    setMsg("Abrí esta pantalla desde la app Android");
    ["save", "clear", "testAlarm"].forEach((id) => ($(id).disabled = true));
    return;
  }
  $("save").onclick = saveToken;
  $("clear").onclick = clearToken;
  $("testAlarm").onclick = testAlarm;
  document.querySelectorAll(".openWeb").forEach((b) => (b.onclick = () => { Native.openWeb().catch(() => {}); }));
  try {
    const r = await Prefs.get({ key: TOKEN_KEY });
    if (r && r.value) { token = r.value; claims = decode(token); }
    autostartOk = ((await Prefs.get({ key: AUTOSTART_KEY })) || {}).value === "1";
  } catch (e) {}
  // R2: show the installed version (versionName).
  try { const i = await Native.info(); if (i && i.version) $("version").textContent = `v${i.version}`; } catch (e) {}
  if (!claims) token = "";
  render();
  // MainActivity checks the shift on resume. Render native changes without an idle timer.
  Native.addListener("trackingChanged", () => refresh(false));
  document.addEventListener("resume", () => refresh(false));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
  refresh(false);
}

init();

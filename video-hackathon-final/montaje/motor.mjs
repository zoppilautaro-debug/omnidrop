// Herramientas de dibujo del video: movimiento, textos, teléfonos, ventanas, fondo, ruta y subtítulos.
// Todo se pinta en un lienzo de 1920 × 1080 en función del segundo que toca, así cada cuadro sale siempre igual.
import { ICONOS } from "./iconos.mjs";

export const W = 1920, H = 1080, FPS = 30;
export const C = { verde: "#0c3028", oro: "#f5c778", blanco: "#f6f8ef", menta: "#a9d6c4", rojo: "#e11d1d", tinta: "#06201a", panel: "#12382f" };
export const IMG = {}, VID = {}; // capturas por nombre; videos del fundador por toma
export let c; // el lienzo donde se está dibujando

// --- movimiento
export const tope = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mezcla = (a, b, k) => a + (b - a) * k;
export const P = (t, desde, dura) => tope((t - desde) / dura); // de 0 a 1
export const frena = (k) => 1 - (1 - k) ** 3, suave = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), rebote = (k) => 1 + 2.5 * (k - 1) ** 3 + 1.5 * (k - 1) ** 2;
export const E = (t, desde, dura = 0.6, curva = frena) => curva(P(t, desde, dura));
/** Entra en `a` y sale en `b`: 0 → 1 → 0. */
export const entre = (t, a, b, d = 0.3) => E(t, a, d) * (1 - E(t, b - d, d));
/** De un estado a otro: ir(t, inicial, [segundo, cambios, duración], …). */
export const ir = (t, inicial, ...pasos) => pasos.reduce((v, [en, cambios, dura = 0.7, curva = suave]) => { const k = curva(P(t, en, dura)); return k ? Object.fromEntries(Object.keys(v).map((n) => [n, mezcla(v[n], cambios[n] ?? v[n], k)])) : v; }, { x: 1270, y: 560, h: 800, a: 1, d: 0, n: 0, r: 0, ...inicial });
/** Teléfono de alto h con la altura cy de su pantalla (0 a 852) puesta en el punto Y del cuadro. */
export const foco = (cy, h, x = 1270, Y = 500) => ({ x, h, y: Y - ((cy - 426) * h) / 876 });

// --- dibujo básico
export const caja = (x, y, w, h, r = 0) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
export const capa = (a, f) => { if (a <= 0.004) return; c.save(); c.globalAlpha *= Math.min(1, a); f(); c.restore(); };
export const en = (x, y, s, f, giro = 0) => { c.save(); c.translate(x, y); if (giro) c.rotate(giro); c.scale(s, s); f(); c.restore(); };
const letra = (tam, peso, esp) => { c.font = `${peso} ${tam}px Geist`; c.letterSpacing = esp + "px"; };
export const ancho = (s, tam, peso = 500, esp = 0) => { letra(tam, peso, esp); return c.measureText(s).width; };
export const txt = (s, x, y, tam, { peso = 500, col = C.blanco, al = "left", esp = 0 } = {}) => { letra(tam, peso, esp); c.textAlign = al; c.fillStyle = col; c.fillText(s, x, y); };
export const renglones = (s, tam, peso, max, esp = 0) => s.split(" ").reduce((o, p) => { const u = o.at(-1); if (u !== undefined && ancho(u + " " + p, tam, peso, esp) <= max) o[o.length - 1] = u + " " + p; else o.push(p); return o; }, []);
const trazos = {};
export const icono = (n, x, y, tam, col = C.oro, grosor = 2, k = 1) => en(x - tam / 2, y - tam / 2, tam / 24, () => { c.strokeStyle = col; c.lineWidth = grosor; c.lineCap = c.lineJoin = "round"; if (k < 1) c.setLineDash([64 * k, 64]); for (const p of (trazos[n] ??= ICONOS[n].map((d) => new Path2D(d)))) c.stroke(p); });
export const linea = (pts, col, grosor, guion) => { c.save(); c.strokeStyle = col; c.lineWidth = grosor; c.lineCap = c.lineJoin = "round"; if (guion) c.setLineDash(guion); c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); c.restore(); };
export const punto = (x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
export const aro = (x, y, r, col, grosor) => { c.strokeStyle = col; c.lineWidth = grosor; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); };
/** Un punto a lo largo de un camino, de 0 a 1. */
export const sobre = (pts, k) => { const l = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])); let d = tope(k) * l.reduce((a, b) => a + b, 0); for (let i = 0; i < l.length; i++) { if (d <= l[i]) return [mezcla(pts[i][0], pts[i + 1][0], d / l[i]), mezcla(pts[i][1], pts[i + 1][1], d / l[i])]; d -= l[i]; } return pts.at(-1); };
/** El punto rojo del rider, con el mismo halo que en la app. */
export const puntoRider = (x, y, t, s = 1) => en(x, y, s, () => { const k = (((t % 1.8) + 1.8) % 1.8) / 1.8; punto(0, 0, 11 * (1 + 2 * frena(k)), `rgba(225,29,29,${0.44 * (1 - k)})`); punto(0, 0, 16, "rgba(225,29,29,.3)"); punto(0, 0, 11, "#fff"); punto(0, 0, 8, C.rojo); });

// --- piezas preparadas una sola vez (las sombras son lo que más tarda)
const piezas = {};
const pieza = (clave, w, h, pinta) => { if (!piezas[clave]) { const o = new OffscreenCanvas(w, h), antes = c; c = o.getContext("2d"); pinta(); c = antes; piezas[clave] = o; } return piezas[clave]; };
export function panel(x, y, w, h, r, col = C.panel, borde = "rgba(246,248,239,.16)", sombra = 0.45) {
  const m = 90, p = pieza(["panel", w, h, r, col, borde, sombra].join(), Math.ceil(w + 2 * m), Math.ceil(h + 2 * m), () => { c.shadowColor = `rgba(0,0,0,${sombra})`; c.shadowBlur = 50; c.shadowOffsetY = 24; caja(m, m, w, h, r); c.fillStyle = col; c.fill(); c.shadowColor = "transparent"; caja(m + 1, m + 1, w - 2, h - 2, r); c.strokeStyle = borde; c.lineWidth = 2; c.stroke(); });
  c.drawImage(p, x - m, y - m);
}
const CW = 417, CH = 876; // el cuerpo del teléfono; la pantalla mide 393 × 852, como en la app
const cuerpo = () => pieza("cuerpo", 1234, 2152, () => { c.scale(2, 2); c.translate(100, 80); c.shadowColor = "rgba(0,0,0,.6)"; c.shadowBlur = 90; c.shadowOffsetY = 50; caja(0, 0, CW, CH, 58); c.fillStyle = "#0a1210"; c.fill(); c.shadowColor = "transparent"; const g = c.createLinearGradient(0, 0, CW, CH); g.addColorStop(0, "#7f938b"); g.addColorStop(0.25, "#2b3a35"); g.addColorStop(0.7, "#1a2622"); g.addColorStop(1, "#5d7169"); caja(-2, 150, 5, 74, 3); c.fillStyle = "#33443e"; c.fill(); caja(CW - 3, 190, 5, 110, 3); c.fill(); caja(1.5, 1.5, CW - 3, CH - 3, 57); c.strokeStyle = g; c.lineWidth = 3; c.stroke(); caja(6, 6, CW - 12, CH - 12, 52); c.fillStyle = "#020403"; c.fill(); });
/** p = { x, y, h, a, d, n, r }: centro, alto, opacidad, oscurecido, opacidad del nombre y giro. */
export function telefono(p, pinta, { num, nombre, detalle } = {}) {
  capa(p.a, () => {
    en(p.x, p.y, p.h / CH, () => {
      c.drawImage(cuerpo(), -CW / 2 - 100, -CH / 2 - 80, 617, 1076); c.save(); caja(-196.5, -426, 393, 852, 46); c.clip(); c.translate(-196.5, -426); c.fillStyle = "#07120f"; c.fillRect(0, 0, 393, 852); pinta(); c.restore();
      if (p.d > 0.004) { caja(-CW / 2, -CH / 2, CW, CH, 58); c.fillStyle = `rgba(6,28,23,${p.d})`; c.fill(); }
      caja(-196, -425.5, 392, 851, 46); c.strokeStyle = "rgba(255,255,255,.10)"; c.lineWidth = 1; c.stroke();
    }, p.r);
    if (nombre) capa(p.n, () => { const y = p.y - p.h / 2 - (detalle ? 58 : 28), w = ancho(nombre, 30, 700) + 48, x = p.x - w / 2; punto(x + 17, y - 10, 17, C.oro); txt(String(num), x + 17, y - 2, 22, { peso: 800, col: C.tinta, al: "center" }); txt(nombre, x + 46, y, 30, { peso: 700 }); if (detalle) txt(detalle, p.x, y + 36, 22, { col: C.menta, al: "center" }); });
  });
}

/** El logo de la app, con las esquinas redondeadas de un icono. */
export const logo = (x, y, s) => { c.save(); caja(x - s / 2, y - s / 2, s, s, s * 0.23); c.save(); c.clip(); c.drawImage(IMG.logo, x - s / 2, y - s / 2, s, s); c.restore(); c.strokeStyle = "rgba(245,199,120,.55)"; c.lineWidth = Math.max(1, s * 0.008); c.stroke(); c.restore(); };

// --- las tomas: una captura detrás de otra, o el video del fundador
let TOMAS;
export const usarTomas = (t) => (TOMAS = t);
export const esVideo = (id) => !!VID[id];
const cuadroDe = (id, t) => { const v = VID[id]; return v.mapa.get(tope(Math.floor((t - TOMAS[id].en) * FPS + 0.01), 0, v.n - 1)) ?? v.ultimo; };
export function toque(d, x, y, s = 1) { // d = segundos desde el toque
  if (d < -0.4 || d > 0.6) return; const baja = E(d, -0.4, 0.32), k = P(d, 0, 0.55);
  en(x, y, s, () => { if (d > 0) capa(1 - k, () => aro(0, 0, 16 + 46 * frena(k), C.oro, 5)); capa(baja * (1 - P(d, 0.2, 0.3)), () => { const r = d > -0.08 && d < 0.1 ? 17 : 22; punto(0, 0, r, "rgba(245,199,120,.55)"); aro(0, 0, r, "#fff", 2.5); }); });
}
/** Recuadro dorado sobre un detalle de la pantalla; `fondo` oscurece el resto. */
export const marca = (t, [a, b, x, y, w, h, fondo = 0.45]) => capa(entre(t, a, b, 0.28), () => { const m = mezcla(16, 0, E(t, a, 0.4)); if (fondo) { c.beginPath(); c.rect(-20, -20, 433, 892); c.roundRect(x, y, w, h, 14); c.fillStyle = `rgba(6,28,23,${fondo})`; c.fill("evenodd"); } caja(x - m, y - m, w + 2 * m, h + 2 * m, 14 + m); c.strokeStyle = C.oro; c.lineWidth = 3.5; c.stroke(); });
/** Captura de la página entera, corrida y puntos hacia arriba: la cabecera (44) y el menú (69) quedan fijos, como en la app. */
const larga = (b, x, y) => { const e = b.width / 393; for (const [de, a, alto] of [[44 + y, 44, 739], [0, 0, 44], [b.height / e - 69, 783, 69]]) c.drawImage(b, 0, de * e, b.width, alto * e, x, a, 393, alto); };
export function tel(id, t) {
  const q = TOMAS[id]; if (VID[id]) return void c.drawImage(cuadroDe(id, t), 0, 0, 393, 852);
  if (q.dibujo) q.dibujo(t); else {
    let i = q.cuadros.length - 1; while (i && t < q.cuadros[i][0]) i--; const [t0, img, modo = "pasa"] = q.cuadros[i], ya = (b, x = 0) => (q.recorre && b.endsWith("-larga") ? larga(IMG[b], x, q.recorre.reduce((v, [s, n, d]) => mezcla(v, n, suave(P(t, s, d))), 0)) : c.drawImage(IMG[b], x, 0, 393, 852)), k = i && modo !== "corte" ? suave(P(t, t0, modo === "funde" ? 0.2 : 0.34)) : 1;
    if (k >= 1) ya(img); else { const antes = q.cuadros[i - 1][1]; if (modo === "funde") { ya(antes); capa(k, () => ya(img)); } else if (modo === "sube") { ya(antes); c.fillStyle = `rgba(0,0,0,${0.6 * k})`; c.fillRect(0, 0, 393, 852); const y = 85, b = IMG[img], e = b.height / 852; c.drawImage(b, 0, y * e, b.width, (852 - y) * e, 0, y + (852 - y) * (1 - k), 393, 852 - y); } else { ya(antes, -120 * k); c.fillStyle = `rgba(0,0,0,${0.3 * k})`; c.fillRect(0, 0, 393, 852); ya(img, 393 * (1 - k)); } }
  }
  if (q.pi) { c.fillStyle = "#15171c"; c.fillRect(0, 797, 393, 55); txt("Pi Browser", 196, 831, 18, { peso: 600, col: "#fff", al: "center" }); }
  q.encima?.(t); for (const m of q.marcas ?? []) marca(t, m); for (const [d, x, y] of q.toques ?? []) toque(t - d, x, y);
}
/** Una toma dentro de un rectángulo: el video lo llena; si no hay, dibuja el boceto. */
export const cuadro = (id, t, x, y, w, h, r, boceto) => { c.save(); caja(x, y, w, h, r); c.clip(); if (VID[id]) { const b = cuadroDe(id, t), e = Math.max(w / b.width, h / b.height); c.drawImage(b, x + (w - b.width * e) / 2, y + (h - b.height * e) / 2, b.width * e, b.height * e); } else { c.translate(x, y); boceto(t, w, h); } c.restore(); };
export function ventana(id, t, x, y, w, h, url, boceto) {
  panel(x, y, w, h, 18, "#e9eeea", "rgba(255,255,255,.5)", 0.55); ["#d9675b", "#e5b64c", "#6fae6b"].forEach((k, i) => punto(x + 28 + i * 24, y + 27, 7, k)); caja(x + 112, y + 9, w - 150, 36, 18); c.fillStyle = "#fff"; c.fill(); icono("candado", x + 134, y + 26, 17, "#4d6059", 2.4); txt(url, x + 152, y + 34, 21, { peso: 600, col: "#17352c" });
  cuadro(id, t, x + 2, y + 54, w - 4, h - 56, [0, 0, 16, 16], boceto);
}

// --- fondo, placas, columna, ruta y subtítulos
export function fondo(T) {
  c.drawImage(pieza("fondo", W, H, () => { const g = c.createRadialGradient(1250, 420, 60, 1100, 560, 1350); g.addColorStop(0, "#175145"); g.addColorStop(0.45, "#0d352c"); g.addColorStop(1, "#051a15"); c.fillStyle = g; c.fillRect(0, 0, W, H); }), 0, 0);
  const luz = (n, col) => pieza("luz" + n, 1000, 1000, () => { const g = c.createRadialGradient(500, 500, 0, 500, 500, 500); g.addColorStop(0, col + ".20)"); g.addColorStop(0.5, col + ".07)"); g.addColorStop(1, col + "0)"); c.fillStyle = g; c.fillRect(0, 0, 1000, 1000); });
  c.drawImage(pieza("calles", 3000, 1500, () => { c.translate(1500, 750); c.rotate(-0.5); c.lineCap = "round"; let s = 7; const azar = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (const g of [0, 1]) { c.rotate(g * Math.PI / 2); for (let y = -1700; y < 1700; y += 62 + azar() * 46) { const av = azar() < 0.16; c.strokeStyle = `rgba(169,214,196,${av ? 0.1 : 0.05})`; c.lineWidth = av ? 9 : 3; const x = -1800 + azar() * 500; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 2300 + azar() * 1400, y); c.stroke(); } } }), -120 - T * 5.5, -210 + Math.sin(T * 0.07) * 120);
  c.drawImage(luz(1, "rgba(245,199,120,"), 1150 + Math.sin(T * 0.23) * 380, -420 + Math.cos(T * 0.19) * 200); c.drawImage(luz(2, "rgba(90,190,160,"), -260 + Math.cos(T * 0.17) * 300, 380 + Math.sin(T * 0.21) * 220);
}
const pildora = (s, x, y) => { const w = ancho(s, 25, 600) + 44; caja(x, y, w, 46, 23); c.fillStyle = "rgba(245,199,120,.13)"; c.fill(); c.strokeStyle = C.oro; c.lineWidth = 2; c.stroke(); txt(s, x + 22, y + 32, 25, { peso: 600, col: C.oro }); };
/** Placa de título a pantalla completa: los renglones suben, se quedan y se van hacia la columna. */
export function placa(t, etiqueta, titulo, desde = 0, dura = 1.15) {
  const lineas = titulo.map((l) => l.replace("|", " "));
  const sale = P(t, desde + dura, 0.42); if (t < desde || sale >= 1) return; const k = suave(sale), tam = Math.min(136, ...lineas.map((l) => (136 * 1640) / ancho(l, 136, 800, -4))), alto = tam * 1.08, y0 = 560 - (lineas.length * alto) / 2;
  capa(1 - suave(tope(sale * 1.9)), () => en(mezcla(150, 84, k), mezcla(0, 60, k) - 14 * (t - desde), 1 + 0.024 * (t - desde) - 0.45 * k, () => { capa(E(t, desde, 0.3), () => pildora(etiqueta, 0, y0 - 74)); lineas.forEach((l, i) => { c.save(); caja(-20, y0 + i * alto - tam * 0.06, W, alto * 1.12); c.clip(); txt(l, 0, y0 + i * alto + tam * 0.86 + (1 - E(t, desde + 0.05 + i * 0.09, 0.42)) * alto * 1.15, tam, { peso: 800, col: i === lineas.length - 1 && i ? C.oro : C.blanco, esp: -tam * 0.03 }); c.restore(); }); caja(4, y0 + lineas.length * alto + 34, 260 * E(t, desde + 0.2, 0.7), 7, 3.5); c.fillStyle = C.oro; c.fill(); }));
}
/** Columna izquierda: etiqueta, título ("|" corta el renglón solo acá) y apoyos que se encienden con la voz. puntos = [[segundo, texto], …] */
export function columna(t, etiqueta, lineas, puntos = [], desde = 1.3) {
  if (t < desde) return; const max = 540, tam = 62, tit = lineas.flatMap((l, i) => l.split("|").map((s) => [s, i])), pts = puntos.map(([a, s]) => [a, renglones(s, 31, 600, max - 28)]), alto = 78 + tit.length * 67 + 26 + pts.reduce((n, [, r]) => n + r.length * 39 + 21, 0); let y = 545 - alto / 2; const k = E(t, desde, 0.55);
  capa(k, () => { c.translate((1 - k) * -34, 0); pildora(etiqueta, 84, y); y += 78; for (const [s, i] of tit) { txt(s, 82, y + 50, tam, { peso: 800, col: i === lineas.length - 1 && i ? C.oro : C.blanco, esp: -1.6 }); y += 67; } }); y += 26;
  pts.forEach(([a, r], i) => { const q = E(t, a, 0.45), ultimo = !pts[i + 1] || t < pts[i + 1][0], h = r.length * 39; capa(q, () => { caja(84, y + 2 + (1 - q) * h, 5, h * q, 2.5); c.fillStyle = ultimo ? C.oro : "rgba(169,214,196,.45)"; c.fill(); r.forEach((s, j) => txt(s, 110 + (1 - q) * 24, y + 30 + j * 39, 31, { peso: 600, col: ultimo ? C.blanco : C.menta })); }); y += h + 21; });
}
const PARADAS = ["Paid", "Accepted", "Picked up", "On the way", "Delivered", "Audited"];
/** La ruta del pedido, arriba. pasos = [[segundo, paradas cumplidas], …] a partir de `antes`. */
export function ruta(t, antes, pasos, a = 1) {
  const pos = pasos.reduce((v, [s, n]) => mezcla(v, n, suave(P(t, s, 0.7))), antes), x0 = 770, d = 205, y = 58;
  capa(a, () => { c.drawImage(pieza("velo", 1300, 150, () => { const g = c.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, "rgba(7,33,27,.96)"); g.addColorStop(0.72, "rgba(7,33,27,.84)"); g.addColorStop(1, "rgba(6,28,23,0)"); c.fillStyle = g; c.fillRect(0, 0, 1300, 150); c.globalCompositeOperation = "destination-in"; const f = c.createLinearGradient(0, 0, 1300, 0); f.addColorStop(0, "transparent"); f.addColorStop(0.28, "#000"); f.addColorStop(1, "#000"); c.fillStyle = f; c.fillRect(0, 0, 1300, 150); }), 620, 0);
    linea([[x0, y], [x0 + 5 * d, y]], "rgba(169,214,196,.28)", 5); if (pos > 1) linea([[x0, y], [x0 + (pos - 1) * d, y]], C.oro, 5);
    PARADAS.forEach((s, i) => { const k = tope((pos - i - 0.75) * 4), x = x0 + i * d; punto(x, y, 12, k ? C.oro : "#24493f"); if (!k) aro(x, y, 12, "rgba(169,214,196,.4)", 2.5); else capa(k, () => icono("tilde", x, y, 17, C.tinta, 3.6)); txt(s, x, y + 44, 24, { peso: k > 0.5 ? 700 : 500, col: k > 0.5 ? C.blanco : "rgba(169,214,196,.75)", al: "center" }); });
    if (pos > 0.05) capa(tope(pos * 3), () => puntoRider(x0 + Math.max(0, pos - 1) * d, y, t, 1.05)); });
}
export const sello = (s, a = 1) => capa(a, () => { punto(92, 1015, 6, C.oro); txt(s, 110, 1023, 25, { peso: 600, col: C.menta }); });
/** Una ficha con icono que aparece de golpe junto a lo que se nombra. */
export const ficha = (t, a, b, x, y, ic, s, { tam = 32, al = "left" } = {}) => { const k = P(t, a, 0.38), sale = P(t, b - 0.25, 0.25); if (!k || sale >= 1) return; const w = ancho(s, tam, 700) + (ic ? tam * 1.55 : 0) + tam * 1.5, h = tam * 2, x0 = al === "center" ? -w / 2 : al === "right" ? -w : 0; capa(tope(k * 2) * (1 - sale), () => en(x, y, 0.75 + 0.25 * rebote(k), () => { panel(x0, -h / 2, Math.round(w), h, h / 2, "#f6f8ef", "rgba(255,255,255,.9)", 0.5); if (ic) icono(ic, x0 + tam * 1.25, 0, tam * 1.05, C.verde, 2.3); txt(s, x0 + (ic ? tam * 2.05 : tam * 0.75), tam * 0.35, tam, { peso: 700, col: C.verde }); })); };
export function subtitulos(T, lista) {
  const s = lista.find((x) => T >= x.a - 0.04 && T < x.b + 0.12); if (!s) return; const tam = 41, w = Math.max(...s.lineas.map((l) => ancho(l, tam, 600))) + 64, h = s.lineas.length * 52 + 26, y = 1050 - h;
  capa(E(T, s.a - 0.04, 0.14), () => { caja((W - w) / 2, y, w, h, 20); c.fillStyle = "rgba(3,17,13,.86)"; c.fill(); s.lineas.forEach((l, i) => txt(l, W / 2, y + 53 + i * 52, tam, { peso: 600, col: "#fff", al: "center" })); });
}

// --- el cuadro completo: cada bloque entra desde la derecha y sale por la izquierda, con desenfoque de movimiento
let otro, suma;
export function pintar(lienzo, T, t, dura, escena, subs, { primero, ultimo } = {}) {
  c = lienzo; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.imageSmoothingQuality = "high"; fondo(T);
  const x = (u) => (primero ? 0 : (1 - frena(P(u, 0, 0.44))) * 560) - (ultimo ? 0 : P(u, dura - 0.26, 0.26) ** 3 * 560), a = (primero ? 1 : P(t, -0.03, 0.2)) * (ultimo ? 1 : 1 - P(t, dura - 0.1, 0.1)), v = Math.abs(x(t) - x(t - 1 / 30));
  if (v < 10) { c.save(); c.globalAlpha = a; c.translate(x(t), 0); escena(t); c.restore(); }
  else {
    otro ??= new OffscreenCanvas(W, H).getContext("2d"); suma ??= new OffscreenCanvas(W, H).getContext("2d"); for (const q of [otro, suma]) { q.setTransform(1, 0, 0, 1, 0, 0); q.globalAlpha = 1; q.clearRect(0, 0, W, H); }
    c = otro; c.imageSmoothingQuality = "high"; c.save(); escena(t); c.restore(); const n = 18; suma.globalCompositeOperation = "lighter"; suma.globalAlpha = 1 / n; for (let i = 0; i < n; i++) suma.drawImage(otro.canvas, x(t - (i / n) * 0.022), 0);
    c = lienzo; capa(a, () => c.drawImage(suma.canvas, 0, 0));
  }
  subtitulos(T, subs);
}
/** Acercamiento lento y continuo del escenario: nada queda quieto del todo. */
export const camara = (t, f, cx = 1270, cy = 560, k = 0.0026) => { c.save(); c.translate(cx + Math.sin(t * 0.55) * 5, cy + Math.cos(t * 0.43) * 4); c.scale(1 + k * t, 1 + k * t); c.translate(-cx, -cy); f(); c.restore(); };

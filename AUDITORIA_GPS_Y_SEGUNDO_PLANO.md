# Auditoría: GPS del Rider, mapas y avisos en segundo plano

Fecha: 03/12/2026 · Alcance: solo lectura de código (sin cambios, sin pruebas en celular, sin documentación web).
Base: rama `main`, último checkpoint `ca16cc3` (F6.1).

## Cómo leer las etiquetas

| Etiqueta | Qué significa |
|---|---|
| **CONFIRMADO EN CÓDIGO** | Lo vi en este repositorio; se cita `archivo:línea`. |
| **CONOCIDO DE LA PLATAFORMA** | Comportamiento general de Android, Chromium o WebView. No está en el repo. |
| **A VERIFICAR EN DISPOSITIVO** | Depende del celular, de HyperOS o de Pi Browser. Hay que probarlo en un Xiaomi real. |

Pi Browser es una app cerrada: su motor web, sus permisos y su manejo del segundo plano no están documentados en público. Todo lo que dependa de Pi Browser por dentro figura como **A VERIFICAR**. No supuse nada sobre su funcionamiento interno.

---

## 0. Resumen para el fundador (sin tecnicismos)

**¿Por qué el puntito del rider aparece en otro lugar o tarda en moverse?**

1. **El mapa del rider usa el GPS de Pi Browser, no el de la app OmniDrop π Rider.** La app de Android manda la ubicación al servidor, pero la pantalla del rider en Pi Browser no la lee. Si Pi Browser no tiene GPS (pantalla apagada, otra app adelante, permiso "aproximado"), el punto queda viejo o salta.
2. **Ante cualquier error del GPS, el punto salta al centro de Mar del Plata.** Basta con que el GPS tarde más de 12 segundos en responder (por ejemplo, adentro de un local). El código lo hace a propósito, como "ubicación demo", pero en un rider real queda mal.
3. **Sin turno iniciado, el punto siempre está en el centro de la ciudad.** El GPS del navegador solo se prende con el turno activo.
4. **El cliente puede ver una posición inventada.** Si el servidor no tiene la ubicación del rider, el mapa del cliente lo dibuja en el comercio o al 93 % del camino a su casa. Abajo dice "Seguimiento simulado (Demo)", pero el punto se ve igual que uno real.
5. **El cliente puede ver una ubicación de hasta 10 minutos atrás como "Ubicación real del rider"**, sin aviso de antigüedad.
6. **Dos fuentes escriben la misma ubicación:** el celular (app Android) y Pi Browser. Gana la última, y puede ser la peor.
7. **La app Android acepta posiciones por antena o Wi-Fi**, que pueden errar por cientos de metros, y no las filtra por precisión.

**¿Suena la alarma con el celular en el bolsillo y la pantalla apagada?**

- La **bocina de la web** (Pi Browser) **no suena** con la pantalla apagada ni con Pi Browser en segundo plano. Además dura menos de medio segundo.
- La **notificación de la app Android** sí puede llegar con la pantalla apagada. Hoy es una notificación común: un solo sonido estándar, vibración por defecto, sin alarma insistente y sin acción al tocarla. Puede retrasarse hasta 15 segundos o más, y en un bolsillo, con ruido de moto, es fácil no escucharla.

**Recomendación:** seguir con el **Camino B**, que optimiza la app OmniDrop π Rider que ya existe, en 3 o 4 bloques chicos. Primero hay que arreglar la web, que es lo más barato y lo que más se nota: no inventar posiciones y usar la del celular. Después, el GPS nativo y una alarma fuerte. Con Pi Browser solo (Camino A) no se puede tener GPS ni alarma con la pantalla apagada.

---

## 1. Diagnóstico del estado actual

### 1.1 Mapa de componentes y flujo de datos

```
 Celular del rider (Xiaomi)
 ┌──────────────────────────────┐       ┌───────────────────────────────┐
 │ Pi Browser (web OmniDrop)    │       │ App OmniDrop π Rider (APK)    │
 │  rider-view.tsx              │       │  RiderTrackingService.java    │
 │   watchPosition #1 → punto   │       │   poll 15 s → /rider-device/poll
 │   propio del mapa (local)    │       │   GPS+RED 5 s/10 m → POST     │
 │  rider-operations-context    │       │   /api/rider-location          │
 │   watchPosition #2 → POST    │       │   notificación "pedido nuevo"  │
 │   /api/rider-location (5 s)  │       └───────────────┬───────────────┘
 │   GET /api/rider-location 5 s│                       │
 │  store.tsx: pedidos c/3,5 s  │                       │
 └──────────────┬───────────────┘                       │
                │   POST turno (rider_shift)            │
                ▼                                       ▼
        Vercel (Next.js API) ── Supabase: omnidrop_rider_locations (1 fila por rider, gana la última escritura)
                ▲
                │ GET /api/rider-location cada 5 s
 Cliente (Pi Browser): order-card.tsx → RiderMap (Leaflet/OSM)
```

**CONFIRMADO EN CÓDIGO:**
- Hay **tres** llamadas a `watchPosition` en la web:
  - `components/omnidrop/rider-view.tsx:699-709`: dibuja el punto propio del rider.
  - `contexts/rider-operations-context.tsx:2180-2186`: envía la posición al servidor.
  - `components/omnidrop/rider-map.tsx:156-172`: botón "Activar GPS" del mapa, apagado en la vista del rider (`showOverlay={false}`, `rider-view.tsx:2790`).
- La app nativa tiene su propio GPS: `RiderTrackingService.java:188-204`.
- La tabla `omnidrop_rider_locations` guarda **una fila por rider** (`upsert … onConflict: "rider_id"`, `app/api/rider-location/route.ts:211-215`). Gana la última escritura.

### 1.2 Causas de la posición equivocada o atrasada

#### Causa 1: el punto propio del rider no usa el GPS de la app Android
- `rider-view.tsx:684` arranca `riderLocation` en `DEMO_RIDER_START`.
- `DEMO_RIDER_START = ACTIVE_CITY.center` (`rider-view.tsx:181`). Para Mar del Plata es `-38.0055, -57.5426` (`lib/omnidrop/cities.ts:94`).
- Solo la actualiza el `watchPosition` de Pi Browser (`rider-view.tsx:699-706`).
- Se pasa al mapa como `simulatedRiderLocation` (`rider-view.tsx:2791-2797`). `RiderMap` la dibuja porque su GPS interno queda en `idle` (`rider-map.tsx:108-111`, `139-145`).
- `sharedRiderLocations` (posiciones del servidor, incluida la de la app Android) **no se usa en `rider-view.tsx`**. Solo la consume `order-card.tsx:334-340`, la vista del cliente. **CONFIRMADO EN CÓDIGO.**
- Consecuencia: el GPS bueno de la app nativa no corrige nunca el mapa del propio rider. Si Pi Browser no da ubicación, o la da vieja o aproximada, el rider ve su punto mal aunque el cliente lo vea bien.

#### Causa 2: ante cualquier error del GPS, el punto salta al centro de la ciudad
- `rider-view.tsx:689-692`: `applyFallback` pone `DEMO_RIDER_START` y `riderHasLiveGps=false`.
- Se usa como callback de error de `watchPosition` (`rider-view.tsx:707`) con `timeout: 12_000` (`rider-view.tsx:708`). **CONFIRMADO EN CÓDIGO.**
- Un error `TIMEOUT` (sin posición en 12 s) o `POSITION_UNAVAILABLE` no es fatal: el seguimiento sigue. Aun así, el código mueve el punto al centro de Mar del Plata hasta la próxima posición buena.
- Casos típicos: arranque en frío del GPS bajo techo, túnel o edificio, la ubicación del celular apagada un momento, o la vuelta a Pi Browser después de estar en segundo plano. Que Chromium dispare `TIMEOUT` repetidos con el celular quieto es **CONOCIDO DE LA PLATAFORMA** (reportado en Chrome Android) y **A VERIFICAR EN DISPOSITIVO** en Pi Browser.
- El mismo patrón aparece en `rider-map.tsx:166-170`, aunque en la vista del rider ese GPS está apagado.
- **Efecto secundario CONFIRMADO EN CÓDIGO:** al caer a `riderHasLiveGps=false`, se cae también la detección de llegada al local (150 m, `rider-view.tsx:978-987`) y aparece "Activá GPS y llegá al local" (`rider-view.tsx:3633-3639`).

#### Causa 3: sin turno, el punto siempre está en el centro
- `rider-view.tsx:693-695`: si `!isOnline`, `applyFallback()`. El efecto depende solo de `[isOnline]` (`rider-view.tsx:717`). **CONFIRMADO EN CÓDIGO.**
- Antes de iniciar el turno, en pausa o al terminarlo, el rider se ve en el centro de Mar del Plata.

#### Causa 4: en el mapa del cliente aparece una posición demo si no hay posición real
- `order-card.tsx:562`: `simulatedRiderLocation={liveLocation ?? getDemoRiderPosition(order)}`. **CONFIRMADO EN CÓDIGO.**
- `getDemoRiderPosition` (`lib/omnidrop/data.ts:740-755`) devuelve el punto de retiro si el pedido no fue retirado. Si ya fue retirado, devuelve un punto al **93 %** del camino entre el retiro y la entrega (`progress = 0.93`, `data.ts:749`).
- El único aviso es el texto chico "Seguimiento simulado (Demo)" (`order-card.tsx:567-573`). El punto se dibuja igual que uno real.
- Pasa siempre que `sharedRiderLocations` no tenga al rider. Por ejemplo:
  - la app Android no mandó posición en los últimos 10 min;
  - el turno no está activo en el servidor;
  - el pedido no está en estado `ready` con `claimed_by_rider_id` (la búsqueda del cliente filtra así, `rider-location/route.ts:95-106`);
  - falla la red.
- En producción con pedidos reales, esto **muestra al cliente una ubicación falsa**.

#### Causa 5: el cliente ve posiciones de hasta 10 minutos como "real"
- El GET devuelve posiciones de los últimos 10 minutos: `ACTIVE_WINDOW_MS = 10 * 60 * 1000` (`rider-location/route.ts:36`, uso en `123-127`). **CONFIRMADO EN CÓDIGO.**
- `order-card.tsx:567-570` muestra "Ubicación real del rider" sin mirar `updatedAt`. Una posición de 9 minutos atrás se ve como en vivo.

#### Causa 6: dos escritores sobre la misma fila (gana el último)
- **Escritor web:** Pi Browser escribe con `watchPosition` cada 5 s como mínimo (`rider-operations-context.tsx:89`, `2146-2169`).
  - Solo escribe si hay `sharingRiderId` (`2132`). Ese valor sale del `localStorage` del dispositivo y se fija recién la primera vez que el rider toma un pedido en ese celular (`lib/omnidrop/store.tsx:2517-2537`, `3194-3197`).
  - El servidor marca `updated_by = "pi:<uid>"` (`app/api/orders/shared.ts:727`, `rider-location/route.ts:166`).
- **Escritor nativo:** la app Android escribe con `updated_by = "device:<uid>"` (`rider-location/route.ts:160`).
- **CONFIRMADO EN CÓDIGO:** no hay prioridad, filtro por precisión ni filtro por antigüedad. La última escritura reemplaza a la anterior. La posición alterna entre dos fuentes de calidad distinta.
- La app nativa no manda `orderId` (`RiderTrackingService.java:223-229`), así que cada escritura suya borra el `order_id` que puso la web (`route.ts:191`). No afecta al mapa, pero ensucia el dato.
- **Efecto en R8, CONFIRMADO EN CÓDIGO:** `/api/rider-device/status` solo cuenta como GPS fresco una fila con `updated_by === device:<uid>` (`status/route.ts:107`, `111`). Si Pi Browser escribió último y el rider está quieto (la app nativa no manda nada, ver causa 8), pasados los 2 minutos de gracia (`status/route.ts:43`, `115`) el rider figura sin "✅ App activa". Ve el aviso naranja "Abrí la app OmniDrop π Rider…" (`rider-view.tsx:2502-2516`) aunque la app esté funcionando. Que pase en la práctica es **A VERIFICAR EN DISPOSITIVO**.

#### Causa 7: la app nativa mezcla GPS y antena sin filtrar precisión
- `RiderTrackingService.java:192-198` registra el mismo listener en `GPS_PROVIDER` y en `NETWORK_PROVIDER`, ambos con `SEND_MS = 5000` y `10f` metros. **CONFIRMADO EN CÓDIGO.**
- `onLocation` (`218-221`) envía la primera posición que llega después de 5 s, sea del proveedor que sea, y descarta las siguientes de esos 5 s. No mira `getAccuracy()` para decidir; solo la reenvía (`227`).
- Una posición de red (antena o Wi-Fi) puede tener errores de decenas a cientos de metros. Si llega primero, una posición GPS buena que llega un segundo después **se descarta**. Esto produce saltos en el mapa del cliente. La precisión real en un Xiaomi 14T es **A VERIFICAR EN DISPOSITIVO**.
- Se usa `LocationManager` en crudo, sin Fused Location Provider: no hay dependencia de Google Play Services (`rider-companion/package.json`, `android/app/build.gradle`). El GPS en crudo puede tardar más en el primer fix, de decenas de segundos en frío, y no combina sensores. **CONOCIDO DE LA PLATAFORMA.**

#### Causa 8: con el rider quieto, la app nativa no envía nada
- Con distancia mínima de 10 m (`RiderTrackingService.java:194`, `197`), Android no entrega posiciones nuevas si el celular no se mueve 10 m. **CONOCIDO DE LA PLATAFORMA** (semántica de `minDistance`).
- Mientras el rider espera en el local (4 min, `STORE_WAIT_MS`, `rider-view.tsx:215`) o en un semáforo largo, `updated_at` no se renueva. Después de 120 s, el servidor deja de considerar fresco el GPS (`status/route.ts:41`, `111`).
- **CONFIRMADO EN CÓDIGO** como lógica. La deriva del proveedor de red puede generar envíos igual (**A VERIFICAR EN DISPOSITIVO**).

#### Causa 9: Pi Browser en segundo plano o con pantalla apagada
- Al pasar a otra app (por ejemplo, el enlace `omnidrop-rider://start` abre la app compañera, `AndroidManifest.xml:25-31`), al apagar la pantalla o al bloquear el celular, Chromium deja de entregar posiciones a páginas ocultas. **CONOCIDO DE LA PLATAFORMA**, y **A VERIFICAR EN DISPOSITIVO** en Pi Browser.
- Al volver, el punto muestra la última posición conocida, que puede ser de minutos atrás. Si en esa vuelta salta un `TIMEOUT`, el punto va al centro (causa 2).

#### Causa 10: permiso "ubicación aproximada" en Pi Browser
- Desde Android 12, el usuario puede darle a una app solo ubicación **aproximada**. Android la degrada a propósito: el error es del orden de 1 a 3 km. **CONOCIDO DE LA PLATAFORMA.**
- Si Pi Browser tiene ese permiso, todo lo que lee `watchPosition` llega degradado. El código no puede detectarlo, salvo por `coords.accuracy`, que hoy se ignora (`rider-view.tsx:700-705`).
- El permiso de Pi Browser en el Xiaomi 14T es **A VERIFICAR EN DISPOSITIVO**: Ajustes → Apps → Pi Browser → Ubicación → "Usar ubicación precisa".
- La app nativa exige ubicación precisa (`ACCESS_FINE_LOCATION`, `RiderTrackingService.java:74-77`, `80-86`).

#### Causa 11: la vista del mapa (no la posición)
- Sin pedido, `focusPoints = [riderPoint]` es un arreglo nuevo en cada render (`rider-map.tsx:126`). `FocusRoute` hace `setView` cada vez que cambia (`rider-map.tsx:59-65`).
- `RiderView` se vuelve a dibujar cada **1 s** por el reloj (`rider-view.tsx:963-966`).
- Resultado: el mapa se recentra cada segundo y el rider no puede moverlo con el dedo. **CONFIRMADO EN CÓDIGO** como lógica. El efecto visual es **A VERIFICAR EN DISPOSITIVO**.
- Con pedido, el encuadre usa solo retiro y entrega (`rider-map.tsx:116-126`, `61`). El rider puede quedar fuera de pantalla y parecer que "no está".

#### Lo que NO es causa
- **Redondeo R7, CONFIRMADO EN CÓDIGO.** `approximate()` redondea a 2 decimales (~1 km) solo las **coordenadas del pedido** (`deliveryCoordinates`, `pickupCoordinates`), y solo para un rider que todavía no tomó el pedido (`app/api/orders/route.ts:223-230`, `237-258`). No toca la posición del rider ni la tabla `omnidrop_rider_locations`. El GET de ubicaciones devuelve latitud y longitud sin redondear (`rider-location/route.ts:83-92`). El `round(…, 2)` de `route.ts:203-205` es solo para precisión, rumbo y velocidad, no para coordenadas.
- Efecto lateral de R7: antes de tomar el pedido, el destino del mapa está a ~1 km del real. Es lo esperado.
- **Caché, CONFIRMADO EN CÓDIGO.** Las respuestas llevan `Cache-Control: no-store` (`rider-location/route.ts:34`, `51`). Los `fetch` usan `cache: "no-store"` (`rider-operations-context.tsx:2167`, `2214`). Las rutas son `force-dynamic` (`route.ts:31`). No encontré caché de posiciones.
- **`store.tsx`, CONFIRMADO EN CÓDIGO.** El sondeo de 3,5 s (`CLOUD_POLL_MS`, `store.tsx:90`, `2423`) trae **pedidos**, no ubicaciones. No mezcla ni pisa coordenadas del rider. Solo fija qué rider etiqueta el GPS web (`store.tsx:2517-2538`).

### 1.3 Frecuencias reales (leídas del código)

| # | Qué | Dónde | Frecuencia real | Condición | Etiqueta |
|---|---|---|---|---|---|
| 1 | App nativa: lectura de GPS | `RiderTrackingService.java:194`, `197` | `minTime` 5 000 ms y `minDistance` 10 m, en GPS y RED a la vez | Solo con turno activo según el servidor (`164-165`) | CONFIRMADO EN CÓDIGO |
| 2 | App nativa: envío `POST /api/rider-location` | `RiderTrackingService.java:58`, `218-230` | Como máximo 1 cada 5 s, y solo cuando llega una posición (≥10 m de movimiento) | Turno activo y `riderId` conocido | CONFIRMADO EN CÓDIGO |
| 3 | App nativa: sondeo `GET /api/rider-device/poll` (señal de vida, turno, pedidos) | `RiderTrackingService.java:57`, `150`, `173` | Cada 15 000 ms **después** de terminar el anterior. Cada pedido HTTP puede tardar hasta 10 s de conexión + 10 s de lectura (`345-346`) | Siempre que haya credencial (también fuera de turno) | CONFIRMADO EN CÓDIGO |
| 3b | Sondeo con pantalla apagada | `Handler.postDelayed` (`173`) sin `WakeLock` | Puede **estirarse** si la CPU duerme: el reloj de `Handler` no avanza en sueño profundo | Sobre todo fuera de turno o quieto, sin GPS que despierte la CPU | CONOCIDO DE LA PLATAFORMA / A VERIFICAR |
| 4 | App nativa: pantalla de la app (lee el estado local) | `www/app.js:221` | Cada 3 000 ms. Reinicia el servicio si el último sondeo tiene más de 40 s (`189-190`) | Solo con la app abierta | CONFIRMADO EN CÓDIGO |
| 5 | Web rider: punto propio (`watchPosition` #1) | `rider-view.tsx:699-709` | Sin intervalo fijo: lo decide el navegador. `maximumAge` 5 000 ms, `timeout` 12 000 ms | Turno activo y Pi Browser visible | CONFIRMADO EN CÓDIGO (entrega en segundo plano: CONOCIDO / A VERIFICAR) |
| 6 | Web rider: envío `POST /api/rider-location` (`watchPosition` #2) | `rider-operations-context.tsx:89`, `2148`, `2185` | Como máximo 1 cada 5 000 ms. `timeout` 15 000 ms, corte del pedido a 8 000 ms (`91`) | Turno activo, sesión, y haber tomado un pedido en ese celular | CONFIRMADO EN CÓDIGO |
| 7 | Web (rider, cliente, todos): lectura `GET /api/rider-location` | `rider-operations-context.tsx:90`, `2225` | Cada 5 000 ms | Con sesión Pi o clave demo, en todas las vistas | CONFIRMADO EN CÓDIGO |
| 8 | Web cliente: mapa de seguimiento | `order-card.tsx:336-340`, `562` | Lo mismo que la fila 7: 5 s | Pestaña "activos" del cliente | CONFIRMADO EN CÓDIGO |
| 9 | Web: sondeo de pedidos | `store.tsx:90`, `91`, `2423` | Cada 3 500 ms. Envío a 400 ms tras un cambio local | Sincronización en la nube activa | CONFIRMADO EN CÓDIGO |
| 10 | Web rider: estado de la app compañera | `rider-view.tsx:759` | Cada 30 000 ms | Rider o admin con sesión Pi | CONFIRMADO EN CÓDIGO |
| 11 | Web rider: modal F6.1 | `rider-onboarding.ts:37`, `rider-view.tsx:1677` | Cada 5 000 ms | Modal abierto | CONFIRMADO EN CÓDIGO |
| 12 | Web rider: aviso de turno al servidor | `rider-view.tsx:736-743` | Una vez por cambio (espera 800 ms) | Al cambiar turno, pausa o rider | CONFIRMADO EN CÓDIGO |
| 13 | Web rider: reloj de pantalla | `rider-view.tsx:964` | Cada 1 000 ms (redibuja y recentra el mapa) | Siempre | CONFIRMADO EN CÓDIGO |
| 14 | Servidor: antigüedad máxima que ve el cliente | `rider-location/route.ts:36` | 10 min | — | CONFIRMADO EN CÓDIGO |
| 15 | Servidor: "app activa" | `status/route.ts:41`, `43` | Señal de vida ≤120 s. En turno, GPS del celular ≤120 s o ≤2 min desde que empezó el turno | — | CONFIRMADO EN CÓDIGO |
| 16 | Servidor: vencimiento del turno | `orders/shared.ts:472`, `479-486` | 12 h sin aviso de Pi Browser | — | CONFIRMADO EN CÓDIGO |
| 17 | Bocina web | `sound.ts:41-63`, `98` | ≈0,46 s (2 golpes de 0,18 s, separados 0,08 s). Silencio los primeros 10 000 ms tras abrir | Pi Browser visible | CONFIRMADO EN CÓDIGO |

**Latencia de punta a punta que ve el cliente, estimada desde las constantes:**
- En movimiento, el GPS nativo manda cada 5 s o más y el cliente lee cada 5 s. El atraso típico es de 5 a 10 s, y en el peor caso de 10 a 15 s más la red.
- Con el rider quieto, no hay envíos nuevos, pero la posición sigue siendo válida.
- Si la app nativa no manda nada, el cliente ve una posición de hasta 10 min o la posición demo.
- Esto es **CONFIRMADO EN CÓDIGO** para las constantes y **A VERIFICAR EN DISPOSITIVO** para los tiempos reales de GPS y red.

**Atraso de un pedido nuevo hasta la notificación nativa:**
- Hasta 15 s por el sondeo, más la duración del pedido HTTP. Puede ser más si la CPU estaba dormida (fila 3b).
- El primer sondeo después de arrancar el servicio no avisa: `knownIds == null` (`RiderTrackingService.java:291-294`). **CONFIRMADO EN CÓDIGO.**

### 1.4 Avisos sonoros con el rider en moto, pantalla apagada y celular en el bolsillo

#### Bocina web (`lib/omnidrop/sound.ts`)
**CONFIRMADO EN CÓDIGO:**
- Es un tono sintetizado con Web Audio (`AudioContext`, osciladores de 880 Hz cuadrado y 660 Hz diente de sierra). Volumen de ganancia 0,35 y dos golpes de 0,18 s (`sound.ts:36-63`).
- Se dispara desde React, en `useNewItemAlert` (`sound.ts:101-119`, uso en `rider-view.tsx:801`), solo cuando la lista de pedidos del estado web cambia.
- Esa lista viene del sondeo de 3,5 s (`store.tsx:2423`).
- Necesita que antes haya habido un toque del usuario para destrabar el audio (`unlockAlertSound`, `sound.ts:26-33`).

**Por qué no suena con la pantalla apagada o Pi Browser en segundo plano:**
1. Con la página oculta, Chromium frena los temporizadores: al menos 1 s por tarea, y más agresivo después de unos minutos. Al minimizarse o apagarse la pantalla, la app anfitriona (Pi Browser) puede pausar el WebView entero. Si el sondeo de 3,5 s no corre, la lista no cambia y la bocina nunca se dispara. Es **CONOCIDO DE LA PLATAFORMA** y **A VERIFICAR EN DISPOSITIVO** qué hace exactamente Pi Browser.
2. Android puede suspender el `AudioContext` de una página oculta, y el WebView sale por el canal de **multimedia**: si el volumen multimedia está bajo, no se oye. **CONOCIDO DE LA PLATAFORMA.**
3. Aunque sonara, 0,46 s de pitido con el volumen multimedia, dentro de un bolsillo y con ruido de moto, es casi imperceptible. **CONFIRMADO EN CÓDIGO** (duración); lo audible es **A VERIFICAR**.

**Veredicto:** la bocina web sirve solo con Pi Browser abierto y la pantalla encendida.

#### Notificación nativa (`RiderTrackingService.java`)
**CONFIRMADO EN CÓDIGO:**
- Hay dos canales (`createChannels`, `244-254`):
  - `omnidrop_tracking`, "Servicio de turno", con `IMPORTANCE_LOW`. Es la notificación fija del servicio y no suena.
  - `omnidrop_orders`, "Pedidos nuevos", con `IMPORTANCE_HIGH` y `enableVibration(true)`. **No** define sonido propio (`setSound`): usa el sonido de notificación por defecto. **No** define patrón de vibración, visibilidad en la pantalla de bloqueo ni permiso para saltear "No molestar".
- La notificación de pedido (`296-302`):
  - tiene `PRIORITY_HIGH` y `setAutoCancel(true)`;
  - **no tiene `setContentIntent`**: tocarla no abre nada;
  - no usa `setCategory`, `setFullScreenIntent` ni `FLAG_INSISTENT` (sonido repetido), ni tiene vencimiento;
  - el texto pide abrir Pi Browser a mano (`299`).
- No hay permiso `USE_FULL_SCREEN_INTENT`, `WAKE_LOCK` ni `ACCESS_NOTIFICATION_POLICY` en `AndroidManifest.xml:65-75`.
- Solo avisa con turno activo y si apareció un id nuevo (`291-295`).

**CONOCIDO DE LA PLATAFORMA:**
- Un canal `IMPORTANCE_HIGH` suena y puede mostrarse como notificación flotante con la pantalla apagada, porque el servicio en primer plano está vivo.
- Respeta el volumen de **notificaciones**, el modo silencio o vibración y "No molestar".
- Suena **una sola vez** (sonido corto del sistema).
- La importancia de un canal no se puede subir desde el código una vez creado. Solo el usuario puede cambiarla, o hay que crear un canal nuevo con otro id.

**A VERIFICAR EN DISPOSITIVO:**
- HyperOS suele crear los canales de apps instaladas por fuera de la tienda con notificaciones flotantes, pantalla de bloqueo o sonido desactivados, según la versión.
- El asistente de 4 permisos (`www/app.js:119-124`) verifica solo que las notificaciones estén permitidas en general (`LocationSettingsPlugin.java:60`), no la configuración del canal "Pedidos nuevos".

**Veredicto:** hoy puede llegar, pero no está diseñada para despertar a alguien en moto. Es un solo sonido estándar, corto, con vibración por defecto, sin repetición, sin acción al tocar y con hasta 15 s o más de atraso.

---

## 2. Restricciones reales de Pi Browser y del WebView de Android

| Tema | Qué pasa | Etiqueta |
|---|---|---|
| Motor de Pi Browser | No hay documentación pública sobre si usa el WebView del sistema o un Chromium propio, qué versión, ni cómo maneja el segundo plano. | A VERIFICAR (sin fuente pública) |
| Temporizadores JS con la pestaña oculta | Chromium frena `setTimeout`/`setInterval` de páginas ocultas (mínimo 1 s; frenado "intensivo" a 1 por minuto en cadenas largas después de ~5 min). Un WebView puede ser pausado entero por la app anfitriona (`onPause`/`pauseTimers`), y entonces el JS no corre. | CONOCIDO DE LA PLATAFORMA; cómo lo hace Pi Browser: A VERIFICAR |
| Pantalla apagada | La actividad pasa a `onStop`. El proceso del navegador queda en segundo plano y Android, sobre todo HyperOS, puede congelarlo o matarlo. El JS no es confiable. | CONOCIDO DE LA PLATAFORMA; A VERIFICAR |
| `navigator.geolocation` en segundo plano | Chromium deja de entregar posiciones a páginas no visibles. Además, desde Android 10, una app sin `ACCESS_BACKGROUND_LOCATION` y sin servicio en primer plano de tipo ubicación no recibe ubicación en segundo plano. Que Pi Browser tenga eso es muy improbable. | CONOCIDO DE LA PLATAFORMA; permisos de Pi Browser: A VERIFICAR |
| Ubicación aproximada | Si Pi Browser tiene "aproximada", la web recibe posiciones degradadas ~1–3 km. | CONOCIDO DE LA PLATAFORMA; A VERIFICAR en el Xiaomi |
| Screen Wake Lock API (`navigator.wakeLock`) | En Chrome Android existe desde la versión 84. En WebView y navegadores embebidos el soporte es irregular. Además, solo funciona con la página **visible** y se libera al ocultarla. Este repo no la usa (no hay `wakeLock` en el código). | CONOCIDO DE LA PLATAFORMA; soporte en Pi Browser: A VERIFICAR (detectar con `'wakeLock' in navigator`) |
| Service Workers | El WebView de Android los admite, pero no se ejecutan como proceso propio con el navegador cerrado sin una app que los sostenga. El repo no registra ninguno (no hay `serviceWorker` ni manifiesto PWA en `public/`). | CONOCIDO DE LA PLATAFORMA + CONFIRMADO EN CÓDIGO (ausencia) |
| Web Push / Notifications API | El WebView de Android **no** implementa Push API ni Notifications API por sí solo; la app anfitriona tendría que hacerlo en nativo. No hay evidencia pública de que Pi Browser lo haga. | CONOCIDO DE LA PLATAFORMA; Pi Browser: A VERIFICAR |
| Instalar como PWA | Depende del navegador anfitrión. No hay evidencia de que Pi Browser ofrezca "Agregar a inicio" con service worker y push. Y aunque lo ofreciera, la PWA no saldría del límite de segundo plano. | A VERIFICAR |
| Audio | Hace falta un gesto del usuario para crear o destrabar `AudioContext`. Ya destrabado, suena con la página visible por el canal multimedia. Oculto, puede suspenderse. El truco de dejar un audio en bucle para mantener viva la pestaña no es confiable en WebView: la app anfitriona suele pausar la reproducción en segundo plano. | CONOCIDO DE LA PLATAFORMA; A VERIFICAR |
| Abrir apps externas | El esquema `omnidrop-rider://start` (`AndroidManifest.xml:25-31`) funciona desde Pi Browser según las pruebas de R1. Al abrir otra app, Pi Browser pasa a segundo plano. | CONFIRMADO EN CÓDIGO (esquema); comportamiento: A VERIFICAR |
| HyperOS / MIUI | Ahorro de batería propio, aparte del de Android; "Inicio automático"; cierre de apps en recientes. Puede matar incluso servicios en primer plano si la app no está en "Sin restricciones" y con inicio automático. `isIgnoringBatteryOptimizations` (`LocationSettingsPlugin.java:59`) mide la opción estándar de Android, no la de HyperOS. | CONOCIDO DE LA PLATAFORMA; A VERIFICAR |
| Doze / suspensión | Con el celular quieto y la pantalla apagada, Android entra en Doze. Un proceso con servicio en primer plano conserva red, pero `Handler.postDelayed` usa un reloj que **no avanza** mientras la CPU duerme, y el servicio no toma `WakeLock`. En movimiento hay un Doze liviano. | CONOCIDO DE LA PLATAFORMA; A VERIFICAR |

**Conclusión técnica:** ninguna herramienta 100 % web, dentro de Pi Browser, da GPS ni sonido confiables con la pantalla apagada o en segundo plano en Android. Para eso hace falta código nativo con un servicio en primer plano, que es justo lo que ya tiene OmniDrop π Rider.

---

## 3. Propuesta de solución

### 3.1 Camino A: sin app externa, 100 % dentro de Pi Browser

**Qué se puede hacer:**
1. **Pantalla siempre encendida con Wake Lock** mientras hay turno o pedido en curso, si Pi Browser lo soporta (detectarlo, sin suponer). Sirve si el celular va **en un soporte del manubrio**, a la vista. No sirve en el bolsillo.
2. **Arreglos de exactitud en primer plano**, iguales a los del Camino B, fase B1: no caer al centro de la ciudad, mostrar precisión y antigüedad, no mostrar demo al cliente.
3. **Al volver a la pestaña** (`visibilitychange` → visible): pedir una posición nueva con `getCurrentPosition` y un sondeo inmediato de pedidos, para no esperar el próximo ciclo.
4. **Bocina más larga y con vibración** (`navigator.vibrate`, si Pi Browser la permite, A VERIFICAR) cuando la pantalla está encendida.

**Lo que Android y HyperOS bloquean de todas formas:**
- GPS con la pantalla apagada o Pi Browser en segundo plano.
- Avisos de pedidos con la pantalla apagada: sin Web Push en WebView y con el JS pausado.
- Sonido en el bolsillo.
- Que el servidor sepa que el rider sigue conectado con la pantalla apagada.

| | Camino A |
|---|---|
| Ventajas | No hay APK que instalar ni permisos especiales. Menos fricción para el rider. Todo se despliega en Vercel. |
| Desventajas | No cumple el objetivo con la pantalla apagada. Depende de funciones de Pi Browser sin documentación pública. Con la pantalla siempre encendida, el consumo es muy alto, hay toques accidentales y el celular se calienta. |
| Esfuerzo | Chico: 1 bloque web. |
| Riesgos | Falsa sensación de seguridad: el rider cree que le van a avisar y no le avisan. Pi Browser puede no soportar Wake Lock. |
| Batería | Mala si se usa Wake Lock: la pantalla es el mayor consumo del celular. |

### 3.2 Camino B: optimizar OmniDrop π Rider + Pi Browser

Objetivo: el rider inicia el turno en Pi Browser, se guarda el celular y se olvida. El celular manda el GPS real, el mapa (suyo y del cliente) muestra la posición física exacta sin coordenadas demo, y un pedido nuevo hace sonar una alarma fuerte en el bolsillo, cuidando la batería.

Todo lo que sigue es **propuesta**, sin implementar. Cada fase es un bloque aparte que necesita autorización del fundador.

#### Fase B1 (web, sin APK nuevo): que el mapa nunca invente ni retroceda
Archivos: `components/omnidrop/rider-view.tsx`, `components/omnidrop/rider-map.tsx`, `components/omnidrop/order-card.tsx`, `contexts/rider-operations-context.tsx`. Opcional: `app/api/rider-location/route.ts`.

1. **Errores de GPS sin salto al centro** (`rider-view.tsx:689-692`, `707`):
   - Con `TIMEOUT` o `POSITION_UNAVAILABLE`, mantener la última posición real y marcarla como "vieja", con el punto gris y "hace X s".
   - Usar el centro de la ciudad solo en modo demo (`previewMode`) o si **nunca** hubo una posición real.
2. **Fuente única para el punto del rider:** combinar el GPS de Pi Browser con la posición del servidor (`sharedRiderLocations`, que ya trae la del celular cada 5 s). Regla sugerida:
   - usar la más nueva con `accuracy ≤ 50 m`;
   - si ninguna cumple, usar la más nueva y mostrar el círculo de precisión.
   - Para eso, `rider-view` tiene que leer `sharedRiderLocations` del contexto que ya existe (Ponytail: reutilizar, no crear otro sondeo).
3. **Sin demo para el cliente en modo real** (`order-card.tsx:562`):
   - si no hay `liveLocation`, no dibujar al rider, o mostrar "Esperando la ubicación del rider";
   - `getDemoRiderPosition` queda solo para `previewMode`;
   - mostrar la antigüedad (`updatedAt`) y ocultar la posición si tiene más de ~2 min.
4. **Ventana del cliente más corta** (`rider-location/route.ts:36`): por ejemplo, 2–3 min para el rol cliente, y dejar 10 min para el staff.
5. **Un solo escritor cuando hay celular vinculado:**
   - En modo real con la app compañera vinculada (`companion.linked`), apagar el envío web (`rider-operations-context.tsx:2124-2194`).
   - Alternativa en el servidor: si escribió `device:` hace menos de 30 s, ignorar la escritura `pi:`.
   - Así se elimina la causa 6 y se protege el "app activa" de R8.
6. **Mapa:**
   - Recentrar solo con el primer fix o con un botón "centrar", no en cada render (`rider-map.tsx:56-68`, `126`; `rider-view.tsx:963-966`).
   - Con pedido, incluir al rider en el encuadre.
7. **Detectar "aproximada":** si `coords.accuracy > 500 m` sostenido, mostrar "Activá 'Ubicación precisa' para Pi Browser".

Esfuerzo: mediano, 1 bloque web. Riesgo bajo. Batería: neutra. Lo vería el fundador apenas se publique en Vercel.

#### Fase B2 (APK v1.2): GPS nativo fino y estable
Archivo principal: `rider-companion/android/app/src/main/java/com/omnidrop/pi/rider/RiderTrackingService.java`.

1. **Filtrar por calidad** en `onLocation` (`218-240`):
   - descartar fixes con `accuracy > 50 m` si hay uno de GPS de menos de 15 s;
   - preferir `GPS_PROVIDER`;
   - no descartar un GPS bueno porque antes llegó uno de red;
   - quitar el filtro de 5 s que se aplica antes de saber la calidad.
2. **Intervalo adaptativo**, sugerido:

   | Estado | GPS | Envío al servidor |
   |---|---|---|
   | En movimiento (velocidad > 2 m/s) | `minTime` 2–3 s, `minDistance` 0–5 m | cada 4–5 s |
   | Quieto o lento | `minTime` 10 s | "latido" de posición cada 30–60 s aunque no se mueva (corrige la causa 8 y el falso "sin app" de R8) |
   | Fuera de turno | GPS apagado (como hoy) | — |

3. **Opción preferida si el fundador autoriza una dependencia nueva:** usar `FusedLocationProviderClient` (Google Play Services) con `Priority.PRIORITY_HIGH_ACCURACY`, intervalo de 4 s, `minUpdateIntervalMillis` de 2 s, `minUpdateDistanceMeters` de 3 y `maxUpdateDelayMillis` de 0. Combina GPS, Wi-Fi y sensores: arranca más rápido, salta menos y gasta menos batería que GPS+RED en crudo. Es **CONOCIDO DE LA PLATAFORMA**; el Xiaomi 14T global tiene Play Services (**A VERIFICAR** en el modelo exacto).
4. **Mandar `orderId`** del pedido en curso, que ya viene en `/poll` como `assigned`, para no borrar el que pone la web.
5. **Sondeo resistente al sueño:**
   - programar con `SystemClock.elapsedRealtime` y tomar un `PARTIAL_WAKE_LOCK` corto (≤10 s) solo durante cada pedido HTTP. Requiere el permiso `WAKE_LOCK`, que es normal y no pide nada al usuario;
   - intervalo de 10 s en turno y 60 s fuera de turno (fuera de turno no hay pedidos que avisar);
   - separar los pedidos HTTP del hilo del GPS, para que un pedido lento (hasta 20 s) no frene el siguiente envío.
6. **Asistente** (`www/app.js`, `LocationSettingsPlugin.java`): agregar el control del canal "Pedidos nuevos" (`NotificationManager.getNotificationChannel(id).getImportance()`, sonido activado) y una guía para HyperOS: "Ahorro de batería: Sin restricciones", "Bloquear en recientes" y "Notificaciones flotantes y en pantalla de bloqueo".

Esfuerzo: mediano, 1 bloque nativo + Release del APK. Riesgo medio: hay que probarlo en el Xiaomi. Batería: el GPS de alta precisión gasta, del orden de algunos puntos de batería por hora de turno según el celular (**A VERIFICAR** con una medición real). El modo adaptativo y Fused reducen el consumo frente a hoy cuando el rider está quieto.

#### Fase B3 (APK v1.2 o v1.3): alarma fuerte de bolsillo
Archivos: `RiderTrackingService.java`, `AndroidManifest.xml`, nuevo recurso de sonido `res/raw/`.

1. **Canal nuevo** (los canales no cambian una vez creados): `omnidrop_orders_alarm`.
   - `IMPORTANCE_HIGH`.
   - `setSound(<bocina propia, 2–3 s>, AudioAttributes USAGE_ALARM o USAGE_NOTIFICATION_RINGTONE)`.
   - `enableVibration(true)` con un patrón largo, por ejemplo `[0, 800, 300, 800, 300, 800]`.
   - `setLockscreenVisibility(VISIBILITY_PUBLIC)`.
   - Opcional: `setBypassDnd(true)`, que solo tiene efecto si el usuario da acceso a "No molestar".
2. **Notificación:**
   - `setCategory(CATEGORY_ALARM)` y `FLAG_INSISTENT` (repite hasta tocarla), con `setTimeoutAfter(30–45 s)` para no sonar para siempre.
   - `setContentIntent` que abra la app compañera y, desde ahí, Pi Browser en OmniDrop. El formato del enlace profundo de Pi Browser es **A VERIFICAR**.
   - Acción "Silenciar".
3. **Pantalla completa (opcional):** `setFullScreenIntent` + permiso `USE_FULL_SCREEN_INTENT`. Desde Android 14 ese permiso queda limitado a apps de llamadas o alarmas y el usuario puede negarlo. Como el APK se instala por fuera de Play Store, es posible, pero hay que pedirlo en el asistente (**CONOCIDO DE LA PLATAFORMA / A VERIFICAR** en HyperOS).
4. **Alternativa más fuerte:** que el servicio reproduzca la bocina 3–5 s con `MediaPlayer` por el canal de **alarma**, que usa el volumen de alarma y no el multimedia. Así se oye aunque el volumen de notificaciones esté bajo, cosa que con un canal de notificación no se garantiza. Combinarlo con la vibración.
5. **Menos atraso:** con la fase B2, el sondeo pasa a 10 s en turno. Para un aviso casi instantáneo, ver B4.

Esfuerzo: chico a mediano, 1 bloque + Release. Riesgo: molestar de más. Mitigación: solo en turno (ya es así, `291`), con tope de tiempo y con botón "Silenciar". Batería: despreciable.

#### Fase B4 (opcional, más adelante): push del servidor con Firebase Cloud Messaging
- El servidor (Vercel), al pasar un pedido a `ready` sin rider, envía un push de alta prioridad a los celulares de riders en turno. El aviso llega en ~1–2 s, aun con Doze, sin sondear cada 10–15 s, y ahorra batería.
- Requiere:
  - un proyecto de Firebase, `google-services.json` en el APK y una credencial de servidor en Vercel. Son **secretos**, con autorización expresa del fundador;
  - una tabla o columna para el token FCM de cada celular, lo que significa un cambio de esquema que también necesita autorización.
- Esfuerzo: grande, 2 bloques. Riesgo: dependencia de Google, y en algunos Xiaomi el push de alta prioridad también depende de "Inicio automático" (**A VERIFICAR**).

#### Resumen del Camino B

| | Camino B |
|---|---|
| Ventajas | Es lo único que funciona con la pantalla apagada y en el bolsillo. Reutiliza lo que ya existe (servicio START_STICKY, asistente de permisos, turno en el servidor, R8). B1 es solo web y corrige lo que más se ve. |
| Desventajas | El rider instala un APK y configura HyperOS (ya pasa hoy). Cada mejora nativa necesita un Release nuevo. |
| Esfuerzo total | B1 mediano (web) · B2 mediano (nativo) · B3 chico-mediano (nativo) · B4 grande (opcional). |
| Riesgos | Ahorro de batería de HyperOS; permisos que el rider puede quitar; dependencias nuevas (Play Services, Firebase) a autorizar. |
| Batería | GPS solo en turno (ya es así). Con modo adaptativo + Fused baja el consumo cuando el rider está quieto. La alarma no consume nada relevante. |

### 3.3 Recomendación

**Camino B, por fases y en este orden:**
1. **B1:** web, sin APK. Elimina posiciones inventadas (centro de la ciudad, demo del cliente), unifica la fuente y muestra la antigüedad. Es lo más barato y lo que más se nota.
2. **B3:** alarma fuerte de bolsillo. Es lo que más impacto tiene en la operación del rider.
3. **B2:** GPS nativo con filtro de precisión, latido cuando está quieto y sondeo resistente al sueño. Se puede publicar en el mismo APK que B3.
4. **B4 (FCM):** solo si después de B2 y B3 el atraso de 10 s en avisar sigue siendo un problema.

Del Camino A conviene tomar solo lo que ayuda en primer plano: arreglos de B1, refresco al volver a la pestaña y, si Pi Browser lo soporta, Wake Lock **opcional** para riders con soporte de manubrio. No sirve como solución principal.

**Antes de programar**, hacer una prueba en el Xiaomi 14T para confirmar los puntos marcados A VERIFICAR:
- permiso "ubicación precisa" de Pi Browser;
- configuración del canal "Pedidos nuevos" en HyperOS;
- si el punto salta al centro al entrar a un local;
- si el sondeo se frena con la pantalla apagada (ver `lastPollAt` en la app).

---

## 4. Resumen ejecutivo para otra IA arquitecta

> Contexto autocontenido. Sin credenciales, sin secretos, sin datos personales.

**Producto:** OmniDrop π, app de delivery hiperlocal dentro de Pi Browser (Pi Network). Piloto en Mar del Plata, Argentina. Roles: cliente, comercio, rider, admin.

**Stack:**
- Web: Next.js 15 (App Router), React 19, TypeScript, Tailwind 4, Leaflet + teselas OSM, desplegada en Vercel.
- Base: Supabase, accedida solo desde las rutas API del servidor con clave de servicio.
- App compañera Android "OmniDrop π Rider" (`rider-companion/`): Capacitor 9 (pantalla web local `www/app.js`) + Java nativo. `minSdk` 26, `targetSdk` 37.

**Componentes relevantes:**
- Web rider: `components/omnidrop/rider-view.tsx`.
- Mapa: `components/omnidrop/rider-map.tsx`.
- Seguimiento del cliente: `components/omnidrop/order-card.tsx`, usado por `customer-view.tsx`.
- Estado del rider y GPS compartido: `contexts/rider-operations-context.tsx`.
- Estado central y sondeo de pedidos: `lib/omnidrop/store.tsx`.
- Bocina: `lib/omnidrop/sound.ts`.
- Rutas API:
  - `app/api/rider-location/route.ts`: POST de posición (1 fila por rider, gana la última) y GET (ventana de 10 min; el cliente solo ve riders de sus pedidos `ready`);
  - `app/api/rider-device/poll` (señal de vida, turno, pedidos disponibles);
  - `app/api/rider-device/status` ("app activa": señal ≤120 s y, en turno, GPS del celular ≤120 s, con 2 min de gracia);
  - `app/api/rider-device/link` (credencial firmada del celular);
  - `app/api/orders/shared.ts` (turno vence a las 12 h sin aviso).
- Nativo: `RiderTrackingService.java` (servicio en primer plano tipo ubicación, START_STICKY), `LocationSettingsPlugin.java` (asistente de 4 permisos + "Inicio automático" de Xiaomi), `BootReceiver.java`.

**Flujo:**
1. El rider inicia el turno en Pi Browser, que hace `POST /api/rider-device/status` y guarda `rider_shift`.
2. El servicio nativo sondea `/poll` cada 15 s. Si el turno está activo, prende el GPS (GPS + RED, 5 s / 10 m) y envía `POST /api/rider-location` como máximo cada 5 s. Con pedidos nuevos, muestra una notificación.
3. La web del rider tiene su propio `watchPosition` para su punto y otro que también hace POST cada 5 s.
4. La web de todos los roles lee `GET /api/rider-location` cada 5 s.
5. Los pedidos se sondean cada 3,5 s.

**Hallazgos principales (CONFIRMADO EN CÓDIGO salvo que se indique):**
1. El punto propio del rider usa solo el GPS de Pi Browser. No usa la posición del celular que ya está en el servidor.
2. Ante cualquier error de `watchPosition` (incluido `TIMEOUT` a los 12 s) el punto salta al centro de la ciudad (`rider-view.tsx:689-692`, `707-708`). Sin turno, siempre está en el centro.
3. Si el cliente no tiene posición real, ve una posición demo: el comercio o el 93 % del camino (`order-card.tsx:562`, `data.ts:740-755`). Además ve posiciones de hasta 10 min como "real".
4. Dos escritores (web `pi:` y nativo `device:`) se pisan en la misma fila. La escritura web también puede hacer fallar el "GPS fresco" de R8.
5. El nativo no filtra por precisión y mezcla GPS y red con un filtro de 5 s que puede quedarse con la peor posición. Con `minDistance` de 10 m no envía nada si el rider está quieto.
6. El sondeo nativo usa `Handler.postDelayed` sin `WakeLock`: con la pantalla apagada y la CPU dormida puede estirarse (CONOCIDO / A VERIFICAR).
7. La bocina web (≈0,46 s, Web Audio, canal multimedia) no suena con la pantalla apagada ni en segundo plano.
8. La notificación nativa es `IMPORTANCE_HIGH` con sonido y vibración por defecto, una sola vez, sin `contentIntent`, sin pantalla completa ni repetición.
9. El redondeo R7 a 2 decimales afecta solo las coordenadas del pedido antes de tomarlo, no la posición del rider. No hay caché de posiciones.

**Restricciones de la plataforma:**
- El JS y la geolocalización de una página oculta en Chromium o WebView no son confiables (frenado, pausa, sin posición en segundo plano).
- El WebView no trae Web Push ni Notifications.
- Wake Lock solo funciona con la página visible y su soporte en Pi Browser es A VERIFICAR.
- HyperOS mata procesos sin "Sin restricciones" + "Inicio automático".
- Los detalles internos de Pi Browser no son públicos.

**Recomendación:** Camino B.
- **B1 (web):** sin caídas al centro, sin demo para el cliente en modo real, fuente única priorizando el celular, antigüedad visible, ventana corta para el cliente, un solo escritor.
- **B3 (nativo):** canal de alarma nuevo con sonido propio y largo, vibración larga, `FLAG_INSISTENT` con límite de tiempo, `contentIntent`, pantalla completa opcional o reproducción por el canal de alarma.
- **B2 (nativo):** filtro de precisión, intervalo adaptativo (2–5 s en movimiento, latido de 30–60 s quieto), Fused Location si se autoriza Play Services, `WakeLock` corto en cada pedido HTTP, sondeo de 10 s en turno.
- **B4 opcional:** push con FCM para avisos instantáneos.
- El Camino A (solo Pi Browser) no puede cubrir la pantalla apagada.

**Restricciones del proyecto:**
- Un bloque por vez con autorización del fundador.
- Sin commits automáticos.
- No tocar `.env`, claves, esquema de base de datos ni pagos sin mostrar el diff y pedir confirmación.
- No modificar `Pi.init`, `Pi.authenticate` ni `Pi.createPayment`.
- Comprobación obligatoria: `tsc --noEmit --incremental false`.

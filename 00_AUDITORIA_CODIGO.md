# Auditoría técnica OmniDrop π — estado actualizado (post-Bloques 1, 2, 3 y 3B)

> Este archivo tiene dos partes:
> - **Parte A (vigente):** el estado real tras los Bloques 1, 2, 3 y 3B, verificado contra el código el 01/12/2026.
> - **Parte B (histórica):** la auditoría integral del corte post-Fase 5, sin cambios. Sus hallazgos se marcan acá como cerrados, parciales o abiertos.
>
> Lo que sigue siendo demo se dice explícitamente. Nada de esto es un pago real, una liquidación ni un escrow.

---

# Parte A — Estado vigente

## A1. Cabecera

| Dato | Valor |
|---|---|
| Fecha | 01/12/2026 |
| Rama | `main` (commits locales, sin push) |
| Commits de esta etapa | `178d3d9` Bloque 0 · `4ac48b1` Bloque 1 · `01bd7d4` Bloque 2 · `130aebb` Bloque 3 · Bloque 3B (checkpoint "bloque 3b tesoreria discrecional, tarifas por tramos y auditoria actualizada") |
| TypeScript | `tsc --noEmit --incremental false` → 0 errores |
| Build / tests / lint | `next build` no se ejecutó (convive con `pnpm dev`). No hay tests automáticos ni ESLint. |
| Supabase | El fundador corrió el SQL del Bloque 2: `/api/health/supabase` informa `omnidrop_order_secrets` = ok. Falta confirmar que corrió el SQL del Bloque 3 (`omnidrop_users`, contadores de intentos, función `omnidrop_custody_attempt`, columnas `updated_by`). Sin ese SQL, la sincronización con `?sync=` falla al escribir. |

## A2. Qué cambió en esta etapa

**Bloque 1 — Modo demo separado** (`4ac48b1`)
- Hay una sola bandera de demo: `previewMode`, la Vista Previa en el navegador.
- El PIN demo `1234` y el cartel de credenciales solo existen en la demo.
- En Pi Browser, Comercio y Rider quedan cerrados con el aviso "Acceso con rol verificado", y "Registrarme" solo registra la solicitud. Antes, fuera de la demo, la compuerta dejaba entrar sin nada.
- En `/admin`, las bases simuladas se suman solo en la demo y llevan el rótulo "Base simulada · Demo": analíticas, GMV y comisión de hoy, embudo, integridad, historial, flota y chat.

**Bloque 2 — Custodia en servidor** (`01bd7d4`)
- **PINs y QR:** ningún pedido sincronizado lleva PINs ni el token QR. Se guardan como hash SHA-256 en `omnidrop_order_secrets`, una tabla sin Realtime y solo accesible desde el servidor.
- **Retiro y entrega:** se validan en el servidor en `POST /api/orders/custody`. El PATCH normal ya no puede marcar "retirado" ni "entregado".
- **`POST /api/orders`:** solo crea pedidos `new`, con una excepción: los mandados pueden llegar `ready`, pero sin rider asignado.
- **Fechas del servidor:** creación, toma, entrega y eventos nuevos usan el reloj del servidor.
- **Código de retiro:** si el dispositivo del comercio no tiene el código, lo emite al aceptar el pedido.
- **Chequeo de salud:** `/api/health/supabase` exige la clave y detecta bien las tablas faltantes.
- **"Ventas Hoy" del Comercio:** suma la base simulada solo en la demo.

**Bloque 3 — Identidad Pi y límite de intentos** (`130aebb`)
- **Inicio de sesión (`POST /api/session`):**
  - Verifica el `accessToken` con Pi Platform (`GET https://api.minepi.com/v2/me`, 8 s).
  - Registra al usuario en `omnidrop_users`. Los nuevos entran como `customer`, y un rol asignado nunca se pisa.
  - Emite una cookie httpOnly firmada con HMAC que dura 12 h.
  - `GET` consulta la sesión y `DELETE` la cierra.
- **Token de Pi:** `pi-auth-context` lo pide con una segunda llamada a `Pi.authenticate` en segundo plano (autorizado por el fundador) y nunca bloquea el inicio de sesión. `lib/pi.ts` no se tocó.
- **Actor en cada llamada (custodia y GPS):** `demo_sync` (clave compartida) o `pi:<uid>` (sesión), y queda guardado en `updated_by`. Con sesión Pi, el rider solo actúa como el rider vinculado a su cuenta (`actor_id`).
- **Límite de intentos de PIN:** 5 por pedido y por tipo. El sexto devuelve 429 durante 15 minutos. El conteo es atómico en la base (`omnidrop_custody_attempt`).
- **Apagar el modo demo:** la variable `OMNIDROP_DEMO_SYNC=off` desactiva la clave de prueba.

**Bloque 3B — Tesorería y tarifas por tramos** (checkpoint de este bloque)
- **Tesorería:** la tarjeta se llama "Tesorería OmniDrop · Asignación Presupuestaria". El 100 % de la comisión ingresa a OmniDrop.
  - El Propietario ajusta dos partidas orientativas: Operación, Infraestructura y Soporte (40 %) y Reserva, Equipamiento y Crecimiento (30 %).
  - El Margen Operativo / Fundador es el resto, y hay un botón para restablecer 40/30/30.
  - Soporte y moderación se contratan por acuerdo fijo o por ticket, sin participación porcentual automática.
- **Tarifa del rider por distancia:**
  - Hasta 2 km: 0,50 π.
  - De 2 a 4 km: 0,75 π.
  - Más de 4 km: 1,00 π más 0,15 π por cada km extra.
  - Los cuatro valores se editan en el Motor de comisiones. Los pedidos existentes conservan la tarifa guardada en el pedido (`riderFeePi` / `split_rider_pi`).
  - El texto de Mandados del cliente muestra los tramos en los 5 idiomas.
- **Base simulada en Comisiones:** en la demo, "Ingresos en tiempo real" y la Tesorería suman 30 días simulados, rotulados "Base simulada · Demo". Fuera de la demo, solo pedidos reales: arrancan en π 0.00.

## A3. Estado de los hallazgos de la Parte B

| Hallazgo | Estado | Detalle |
|---|---|---|
| C1. La sincronización entregaba los PINs | **Cerrado** | Respuestas sin secretos; validación en servidor con hash y límite de intentos. |
| C2. El servidor no sabía quién llama | **Parcial** | Existe una sesión Pi verificada, una tabla de roles y el registro del actor. Pero `/api/orders` sigue aceptando solo la clave compartida, y la app sincroniza solo con `?sync=`: `store.tsx` todavía no usa la sesión Pi. Quien tenga la clave sigue operando como `demo_sync`. |
| C3. Estado del negocio repartido entre navegadores | **Abierto** | Reembolsos, $OMNI, promociones, catálogo, configuración (incluidas las tarifas y la tesorería del 3B) y turnos siguen en cada navegador. |
| A1. PIN demo `1234` en Pi Browser | **Cerrado** | Solo en la demo; fuera de ella no hay acceso operativo. |
| A2. Datos simulados sin bandera | **Cerrado** | Una sola bandera y rótulos en `/admin`, en Comisiones y en "Ventas Hoy" del Comercio. Siguen en el navegador las reservas simuladas de la agenda de publicidad. |
| A3. Secretos y operación | **Parcial** | `PI_API_KEY` es solo de servidor y el chequeo de salud está protegido. **Pendiente del fundador: rotar** la clave secreta de Supabase y la de sincronización, compartidas en el chat. Rotar la clave de Supabase cierra las sesiones, porque la firma deriva de ella salvo que exista `OMNIDROP_SESSION_SECRET`. |
| A4. Reloj del cliente | **Parcial** | Los pedidos usan la hora del servidor. El Rate Lock sigue con el reloj del navegador. |
| A5. Reglas de dinero duplicadas | **Abierto** | Igual que antes; la tarifa del rider sí está centralizada en `calculateRiderFee`. |
| A6. Sin tests ni lint | **Abierto** | |
| M1–M9, B1–B3 | Sin cambios | B1 se cerró en el Bloque 0. B2 queda en parte: un pedido sincronizado sin PIN de entrega se entrega sin PIN, igual que en local. |

## A4. Mapa vigente del servidor

| Ruta | Quién puede | Qué hace |
|---|---|---|
| `GET/POST/PATCH /api/orders` | Solo la clave de prueba | Pedidos sin secretos; POST solo `new` (los mandados, `ready`); fechas del servidor; `updated_by = demo_sync`. |
| `POST /api/orders/custody` | Clave de prueba, o sesión Pi con rol rider y `actor_id` igual al `riderId` | Retiro o entrega con PIN o QR validado en el servidor; 403 si es incorrecto; 429 tras 5 intentos; 409 si el estado no corresponde. |
| `GET/POST /api/rider-location` | Clave de prueba; con sesión Pi: el rider solo su posición, el staff lee todas | GPS con `updated_by`. |
| `POST/GET/DELETE /api/session` | Público (POST exige un token Pi válido) | Sesión Pi verificada. |
| `GET /api/health/supabase` | Solo la clave de prueba | Estado de variables y tablas, sin valores. |

**Tablas de Supabase en uso:**
- `omnidrop_orders` (+ `updated_by`)
- `omnidrop_order_secrets` (+ contadores de intentos)
- `omnidrop_users`
- `omnidrop_rider_locations` (+ `updated_by`)

`support_tickets`, `merchant_applications` y `rider_registrations` siguen sin uso. En todas las tablas, RLS niega todo a la clave pública.

## A5. Limitaciones conocidas de esta etapa
- **Sin probar en Pi Browser:** ni la sesión Pi ni la segunda llamada a `Pi.authenticate`. Hay que comprobar que Pi no vuelva a pedir permiso.
- **Bloqueo 429:** no se probó contra la base hasta que el fundador corra el SQL del Bloque 3.
- **Mensaje del rider:** ante un PIN incorrecto o un bloqueo por intentos, el rider ve el mismo mensaje.
- **Código de retiro:** solo lo ve el dispositivo del comercio que aceptó el pedido.
- **Roles:** se asignan a mano en el SQL Editor (`role`, `actor_id`). No hay pantalla para eso.
- **Configuración por navegador:** tarifas por tramo y tesorería se guardan en el `localStorage` de cada navegador (C3). Cambiarlas en la PC no cambia el celular.
- **Base simulada de Comisiones:** usa una mezcla fija de viajes (60 % hasta 2 km, 30 % de 2 a 4 km y 10 % a unos 5,5 km) para estimar lo pagado a riders. Es solo para presentación.

## A6. Plan restante (aprobar de a uno)

| # | Bloque | Alcance |
|---|---|---|
| 4 | Sesión Pi en la sincronización y entidades compartidas | `store.tsx` y `/api/orders` aceptan la sesión Pi con filtros por rol. Promociones, campañas, catálogo, stock y configuración (tarifas y tesorería) pasan a Supabase. |
| 5 | Efectos en el servidor | Reembolsos, registro de $OMNI y saldos. |
| 6 | Pagos Testnet | `Pi.createPayment` con aprobación y completado en servidor, tabla `payments` y recuperación de pagos incompletos (requiere autorizar `lib/pi.ts`). |
| 7 | Deploy | https, dominio, Developer Portal (Testnet) y GPS en el celular. |
| 8 | Calidad | Tests de precios, tramos, reparto, transiciones y custodia; ESLint; dividir `control-tower-view`. |
| 9 | i18n | `/admin` y los textos fijos de Comercio y Rider al diccionario. |

---

# Parte B — Auditoría del corte post-Fase 5 (histórica, sin cambios)

## Auditoría técnica OmniDrop π — corte post-Fase 5 (solo lectura)

## Contexto
El fundador pidió una auditoría integral y autocrítica del estado real (HEAD + cambios sin commit) antes de una segunda revisión externa. No se modificó ningún archivo: solo `git`, `tsc`, `grep` y lecturas. Los valores de `.env.local` no se imprimieron; solo se verificó qué claves existen y si su valor aparece en los archivos del navegador. El informe se revisó en el chat y se guardó acá por autorización del fundador (Bloque 0, 01/12/2026).

> Reemplaza a la auditoría del 27/11/2026 que ocupaba este archivo (sigue disponible en el historial de Git). `OMNIDROP_PASO_01_BASELINE.md` (28/11) se conserva sin cambios como referencia histórica.

---

## 1. Cabecera

| Dato | Valor |
|---|---|
| Fecha | 01/12/2026 17:37 |
| Rama | `main` |
| HEAD | `69aee282cec4378e8898dfb15470c2bc89014c1d` ("checkpoint: catalogo publicidad Pi, consola admin completa, golden ticket e i18n") |
| Working tree | **10 archivos modificados sin commit**: `cart-sheet`, `control-tower-view`, `customer-view`, `merchant-view`, `store-menu`, `merchant-operations-context`, `currency-context`, `i18n`, `financials`, `store` (+ `tsconfig.tsbuildinfo`). Incluyen reglas de negocio: $OMNI, saldo inicial, débito por publicidad y descuento por producto. |
| TypeScript | `tsc --noEmit --incremental false` → **exit 0, 0 errores** |
| Claves en `.env.local` (solo nombres) | `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_PI_API_KEY`, `NEXT_PUBLIC_PI_BACKEND_URL`, `NEXT_PUBLIC_PI_SANDBOX`, `NEXT_PUBLIC_PI_SDK_LITE_URL`, `NEXT_PUBLIC_PI_SDK_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `OMNIDROP_SYNC_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` |
| Fuga al navegador | Se revisaron los 235 archivos de `.next/static`: el valor de `NEXT_PUBLIC_PI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y `OMNIDROP_SYNC_TOKEN` **no aparece en ninguno** (0/235). |

---

## 2. Mapa actual del sistema

**Proveedores** (`components/app-wrapper.tsx:32-40`): PiAuth → I18n → Currency → PlatformConfig → SubAccount → MerchantOperations → RiderOperations → OmnidropProvider (`omnidrop-app.tsx`, `app/admin/page.tsx`).

**Dónde vive cada dato (la fuente de verdad está repartida):**

| Dato | Dónde se guarda | ¿Se comparte entre dispositivos? |
|---|---|---|
| Pedidos | `store.tsx` + `localStorage` (demo) o App Studio `pi.userState` (Pi real, `store.tsx:1676/1948`) + espejo en Supabase si hay `?sync=` | Solo pedidos y solo con la clave de prueba |
| Saldo Test-Pi, $OMNI, beneficios, tickets | `store.tsx` (navegador) | **No** |
| Catálogo, stock, fotos, promociones, campañas, tarifas, pausas | `merchant_operations` (`localStorage`) | **No** |
| Config de plataforma, estado de actores, comisión, tasa | `platform_config` (`localStorage`) | **No** |
| Turnos, métricas, perfiles y documentos de riders | `rider_operations` / `rider_metrics` + IndexedDB (`rider-operations-context.tsx:511`) | **No** |
| Altas, mensajes internos, decisiones y premios de `/admin` | Varios `localStorage` (`omnidrop_*`) | **No** |
| GPS del rider | `/api/rider-location` → Supabase | Sí (pero ninguna pantalla lo muestra) |

**Rutas:**
- `/`, `/admin`, `/privacy`, `/terms`.
- APIs:
  - `GET /api/health/supabase`: **pública**.
  - `GET/POST/PATCH /api/orders` y `GET/POST /api/rider-location`: protegidas por `x-omnidrop-sync-token`.

**Supabase** (`supabase/schema.sql`):
- **Tablas:** 5. Solo **2 se usan** (`omnidrop_orders`, `omnidrop_rider_locations`). `support_tickets`, `merchant_applications` y `rider_registrations` existen, pero ningún código las usa.
- **Pedidos:** se guardan completos en `payload jsonb` (línea 97), con los PINs.
- **Permisos:** RLS niega todo a la clave pública. Solo el servidor accede, con `service_role`.
- **Realtime:** activado, pero no se usa. La app consulta cada 3,5 s (pedidos) y cada 5 s (GPS).

**Pi** (detalle en la sección 5):
- `Pi.init` y `Pi.authenticate` con el alcance `payments`.
- Login y guardado de datos contra el backend de App Studio.
- SDKLite solo con compras de productos fijos.
- Sin `Pi.createPayment`.

---

## 3. Estado por funcionalidad

| Funcionalidad | Estado | Evidencia |
|---|---|---|
| Ciclo de pedido local: crear, aceptar, listo, retiro con PIN/QR, entrega con PIN | **Verificado (local)** | `store.tsx:489-520` (validación de PIN/QR), `459-464` (QR aleatorio con `crypto`) |
| Liberar o reasignar con historial | **Verificado** | `store.tsx:~880-906` limpia `claimedByRiderId` y guarda `previousRiderAssignments` |
| Cancelación con reembolso | **Parcial** | `store.tsx:736-763`: solo reembolsa si el pedido es `mine` **en el dispositivo que cancela** |
| Sincronización de pedidos entre dispositivos | **Parcial (demo)** | `store.tsx:1748-1900` sondea cada 3,5 s con comparación de versión; `orders/route.ts` |
| GPS real del rider compartido | **Parcial** | Se envía (`rider-operations-context`), pero ninguna pantalla lee `sharedRiderLocations`; además requiere https |
| Multiciudad (8 ciudades) | **Verificado (demo)** | `cities.ts:90-261`: 1 `pilot_active` (Mar del Plata) y 7 `under_review` |
| i18n en 5 idiomas | **Parcial** | Diccionario completo para la base. Quedan textos fijos español/inglés: merchant 113, rider 89, order-card 53, control-tower 29, customer 27. `/admin` está casi todo en español. |
| Onboarding contractual y documental | **Simulado** | `localStorage` + IndexedDB; firma tipeada; el aviso legal dice "demo" |
| Roles de `/admin` (Propietario/Moderador/Soporte) | **Simulado** | El selector de rol está en el navegador (`subaccount-context`); acceso con PIN demo |
| Acceso a Comercio/Rider/Admin | **Simulado** | `preview-access-screen.tsx:12,73,228`: PIN `1234` fijo y visible en pantalla |
| Pagos | **Ausente (real) / Simulado (demo)** | El pago descuenta un saldo local de 40 Test-Pi (`store.tsx:2828`); no hay `createPayment` |
| Rate Lock | **Simulado** | 15 min con el reloj del navegador (`cart-sheet.tsx`); la tasa la define la config local |
| Reparto a tres bandas | **Simulado y rotulado** | `financials.ts` y `order-settlement`: "cálculo informativo, no liquidación" |
| $OMNI y canjes | **Simulado** | Registro local; saldo inicial de 45 por comercio (`store.tsx`, sin commit) |
| Publicidad (catálogo, cupos, oferta, aprobación) | **Simulado** | `merchant-operations-context` en `localStorage`; agenda con reservas simuladas |
| Analíticas, flota de riders, registro de auditoría | **Simulado** (rotulado en paneles; **no** en las tarjetas "GMV Hoy") | `control-tower-view.tsx:5123, 5403-5413` |
| Páginas legales | **Parcial** | `/privacy` y `/terms` existen; sin canal de contacto (`privacy:153`, `terms:145`) |

**Superado desde las auditorías del 27/11 (`00_AUDITORIA_CODIGO.md`) y el 28/11 (`OMNIDROP_PASO_01_BASELINE.md`):**
- Los PINs y el QR ahora se guardan al recargar y se validan en la lógica central.
- El token del QR es aleatorio.
- "Liberar" limpia el rider asignado.
- El build falla ante errores de tipos (`ignoreBuildErrors: false`).
- El banner Express es un botón accesible.
- Se eliminó la función de PIN duplicada.

**Sigue abierto:**
- ESLint ignorado en el build y sin pruebas automáticas.
- `tsconfig.tsbuildinfo` versionado y a la vez en `.gitignore`.
- `pnpm-workspace.yaml` con `allowBuilds: "set this to true or false"`.
- Archivos gigantes (ver Medio).

---

## 4. Autocrítica y hallazgos críticos

### CRÍTICO (antes de cualquier uso real o multi-dispositivo)

**C1. La sincronización entrega los PINs de retiro y entrega a cualquiera que tenga la clave.**
- **Dónde:** `GET /api/orders` devuelve `payload` completo (`orders/route.ts:37, 174, 205-219`; `schema.sql:97`).
- **Riesgo:**
  - Un rider ve el PIN de entrega y puede marcar "entregado" sin el cliente, lo que anula la custodia.
  - Viajan además direcciones y teléfonos (datos personales).
- **Propuesta:**
  - Sacar los PINs del pedido sincronizado (columna privada o hash).
  - Agregar endpoints de servidor para "retirar" y "entregar" que reciban el PIN y lo validen ahí.
  - Que cada rol reciba una vista distinta del pedido.

**C2. El servidor no sabe quién llama.**
- **Dónde:**
  - Una sola clave compartida (`orders/route.ts:56-63`, `rider-location/route.ts:44-51`).
  - La clave viaja en la dirección (`?sync=`) y queda en `localStorage` (`rider-operations-context.tsx:41-53`).
  - `POST` acepta un pedido en **cualquier estado**, con cualquier total y cualquier "cliente" (`orders/route.ts:96-112`).
  - `checkTransition` no valida ni el actor ni el PIN (`118-131`).
- **Riesgo:** quien tenga la clave lee y modifica todos los pedidos, crea pedidos "entregados" o falsea montos.
- **Propuesta:**
  - Sesión por usuario Pi verificada en el servidor (ver la sección 5).
  - Roles en base de datos.
  - `POST` solo acepta pedidos "new", con el precio recalculado en el servidor.
  - Transiciones validadas por rol.

**C3. El estado del negocio está repartido entre navegadores y produce errores reales en multi-dispositivo.** Solo los pedidos se sincronizan; todo lo demás es local (ver la tabla de la sección 2). Casos concretos:
- **Reembolsos perdidos.** Si `/admin` cancela en la PC, el reembolso se aplica en la PC: solo si `o.mine` (`store.tsx:747, 763`). El celular del cliente recibe el pedido cancelado por la sincronización, pero sin devolución, porque `applyRows` hidrata sin ejecutar la lógica de reembolso (`store.tsx:1779-1812`).
- **$OMNI en el dispositivo equivocado.** Los $OMNI de una entrega se acreditan en el dispositivo del rider (`store.tsx:691-721`), así que cliente y comercio nunca los reciben en el suyo.
- **Promociones y campañas inexistentes en el celular.** Si se aprueban en la PC, en el celular del cliente no existen: el pago las valida contra la lista local (`store.tsx:2112`).
- **Pausas, suspensiones, stock y productos quitados** desde la PC no llegan al celular.
- **Propuesta:** el servidor como única fuente de verdad para promociones, campañas, catálogo, config, saldos y registro de $OMNI. Los efectos (reembolso y créditos) se ejecutan en el servidor al cambiar de estado.

### ALTO

**A1. Acceso a Comercio, Rider y Admin con el PIN demo `1234`, mostrado en pantalla.**
- **Dónde:** `preview-access-screen.tsx:12, 228`. La compuerta (`omnidrop-app.tsx:33`) no distingue entre modo demo y Pi real. En Pi Browser cualquiera entra como comercio o rider con `1234`. El rol de `/admin` se elige en el navegador.
- **Propuesta:** roles ligados al usuario Pi verificado; PIN demo solo en modo demo.

**A2. Datos simulados mezclados con reales sin una bandera central.**
- **Dónde:** "GMV Hoy" y "Comisión Neta" suman una base simulada sin rótulo (`control-tower-view.tsx:5123, 5403-5413`). Lo mismo pasa con la flota simulada, el registro de auditoría simulado, las analíticas base y las reservas simuladas de la agenda.
- **Riesgo:** confundir a jurado o inversores, o que llegue a producción.
- **Propuesta:** un único "modo demo" que encienda todas las simulaciones, y rótulo "simulado" en cada indicador que lleve base.

**A3. Secretos y operación.**
- `NEXT_PUBLIC_PI_API_KEY` existe con prefijo público. Hoy no se usa y no está en el bundle, pero el primer `process.env.NEXT_PUBLIC_PI_API_KEY` la publicaría. Hay que renombrarla a `PI_API_KEY`, solo de servidor.
- La clave secreta de Supabase y la de sincronización se compartieron en el chat, así que hay que rotarlas.
- `/api/health/supabase` es pública (`route.ts:29`).

**A4. El reloj del cliente es la fuente de verdad.**
- **Dónde:** `createdAt`, `claimedAt`, `deliveredAt` y el vencimiento del Rate Lock salen de `Date.now()` del navegador, y el servidor los acepta (`toColumns`).
- **Riesgo:** fechas manipulables y desfase entre dispositivos.
- **Propuesta:** fechas de servidor (`now()`) y Rate Lock firmado en el servidor.

**A5. Las reglas de dinero están duplicadas.**
- **Dónde:** el descuento se calcula en `cart-sheet.tsx:147-160` y otra vez en `store.tsx:~2136`. Las validaciones de la lógica central y de la API ya difieren.
- **Riesgo:** este patrón ya produjo el error del descuento por producto.
- **Propuesta:** un único módulo de precios compartido, con el servidor como autoridad.

**A6. Sin pruebas automatizadas ni lint**, mientras crecen las reglas financieras (`next.config.mjs`: `eslint.ignoreDuringBuilds`; no hay herramienta de tests).

### MEDIO

- **M1. Archivos gigantes.** `control-tower-view.tsx` tiene 6.131 líneas; `rider-view` 3.267; `store` 3.008; `merchant-view` 2.734; `customer-view` 2.344; `i18n` 3.756. Son difíciles de revisar y tienen alto riesgo de regresiones. Conviene dividirlos por sección.
- **M2. i18n incompleto.** Ver los números de la sección 3. En chino, hindi y coreano, buena parte de Comercio y Rider se ve en inglés. `/admin` está en español.
- **M3. Esquema desalineado.**
  - 3 tablas sin uso.
  - En pedidos, el mismo dato vive dos veces (columnas y `payload`).
  - Realtime está activado pero no se usa.
  - Las consultas periódicas multiplican la carga por cada dispositivo.
- **M4. La sincronización hidrata pedidos remotos sin pasar por la lógica central** (`store.tsx:1779-1812`).
  - **Efectos que se pierden:** reembolsos, créditos y eventos.
  - **Pedidos de ejemplo:** tienen IDs fijos y pueden subir a la nube.
  - **"Reiniciar demo":** no borra la nube, así que los pedidos vuelven.
- **M5. El estado de sincronización y las posiciones compartidas no se ven en pantalla.** `cloudSync` y `sharedRiderLocations` no tienen ninguna pantalla que los use. El GPS del celular exige https, y no hay deploy.
- **M6. Las promociones de campañas se vencen solo a la vista.** Cliente las oculta al terminar, pero siguen `approved` y el pago las aceptaría (`store.tsx:2112`). Falta validar la ventana de fechas en el servidor.
- **M7. Moneda por defecto en USD**, cuando el piloto es en ARS. Fue decisión del fundador del 01/12, pero choca con el `CLAUDE.md` ("conservar precios en moneda local"). Conviene registrarla en el masterplan.
- **M8. Bitácora y Git atrasados.**
  - La tabla 4.1 del masterplan no tiene filas desde "permisos service_role": faltan 3 commits y unos 10 bloques sin commit.
  - Los 10 archivos sin commit incluyen `financials.ts` y `store.tsx`.
- **M9. Sin cabeceras de seguridad (CSP).** Las fotos de producto aceptan cualquier enlace https (rastreo y privacidad). Conviene una lista de dominios permitidos o almacenamiento propio.

### BAJO

- **B1.** `tsconfig.tsbuildinfo` versionado e ignorado a la vez. `allowBuilds` sin definir.
- **B2.** Los pedidos de ejemplo tienen PINs predecibles (`data.ts:805`). Un pedido sin `deliveryPin` se entrega sin PIN (`store.tsx:489-492`). Solo afecta la demo.
- **B3.** El rechazo de publicidad crea un ticket con origen "merchant", y eso contamina las métricas de reclamos.
- **Revisado y bien:** `dangerouslySetInnerHTML` aparece solo con contenido fijo (`layout.tsx:53`, `ui/chart.tsx:83`). React escapa el contenido de los pedidos remotos.

---

## 5. Preparación para Pi Network (Fase 6)

**Estado actual, verificado en el código:**
- **`Pi.init`:** `Pi.init({version:"2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX})` con `SANDBOX: false` fijo (`pi-auth-context.tsx:258-261`, `system-config.ts:5`). `NEXT_PUBLIC_PI_SANDBOX` no se usa.
- **`Pi.authenticate`:** se llama con `["username","payments"]` y con `onIncompletePaymentFound` **vacío** (`lib/pi.ts:47, 116, 123`).
  - El token se canjea en el backend de App Studio (`piappengine`, `lib/pi.ts:124`).
  - **Nuestras APIs no verifican la identidad Pi.**
- **Pagos:**
  - Solo existe SDKLite `makePurchase(productSlug)`, para productos de precio fijo de App Studio (`pi-payment.ts:28-34`), y la app no lo usa.
  - **No hay `Pi.createPayment`**, ni las funciones `onReadyForServerApproval`, `onReadyForServerCompletion`, `onCancel` y `onError`.
  - Tampoco hay rutas de aprobación y completado, ni `PI_API_KEY` de servidor.
- **Checkout:** descuenta un saldo local "Test-Pi" de 40.

**Bloqueos para conectar `Pi.createPayment`:**
1. **Modelo de pago incompatible.** SDKLite cobra productos de precio fijo. Un pedido de delivery tiene total variable. La decisión del masterplan (29/11) es usar `Pi.createPayment` (de usuario a la app) con backend propio, y conviven dos dueños del pago.
2. **Pagos incompletos sin recuperar.** `onIncompletePaymentFound` está vacío en `lib/pi.ts`, que es un archivo bloqueado y requiere tu autorización. Con pagos propios, un pago que quede incompleto no se recupera y puede trabar los siguientes. Hay que verificar ese comportamiento en la documentación oficial de Pi.
3. **Sin identidad verificada en el servidor.** Hay que validar el `accessToken` contra la API de Pi Platform (confirmar el endpoint en la documentación) y emitir una sesión propia, que reemplace la clave compartida.
4. **El precio no es autoritativo.** El total y el Rate Lock salen del cliente. El servidor tiene que recalcular desde el catálogo y firmar el Rate Lock antes de crear el pago.
5. **Falta el registro de pagos.** No hay tabla `payments` (paymentId, txid, orderId, estado) ni control de duplicados.
6. **Falta infraestructura.** No hay deploy https ni dominio registrado en el Developer Portal. En `public/` no hay archivo de validación de dominio; hay que verificar ese requisito en el checklist oficial.
7. **Demo y real no están separados.** En Pi Browser real hoy aparecen saldo simulado, PIN demo y datos simulados (A1, A2).

**Orden recomendado:**
1. Decidir entre SDKLite y `createPayment`, y autorizar `lib/pi.ts`.
2. Implementar la identidad verificada en el servidor.
3. Implementar el precio autoritativo y la tabla `payments`.
4. Agregar las rutas de aprobación y completado (con `PI_API_KEY` solo de servidor).
5. Implementar el flujo de pedido: `pending_payment` → `createPayment` → aprobación del servidor → completado con txid → el pedido llega al comercio. `onCancel` y `onError` liberan el pedido.
6. Implementar la recuperación de pagos incompletos.
7. Hacer el deploy https con dominio en Testnet.
8. El reparto a comercio y rider (pagos de la app al usuario) queda fuera de esta primera etapa. **No prometerlo.**

**Encaje con el ecosistema Pi (opinión crítica):**
- **Lo fuerte como demo:** el reparto es transparente y está rotulado como informativo; el Rate Lock visible, los textos "Test-Pi" y las páginas legales suman confianza.
- **Lo débil como producto Pi:** hoy no mueve Pi real ni Test-Pi de Testnet. Sin pagos de Testnet ni identidad en el servidor, la "utilidad en Pi" no se puede demostrar.

---

## 6. Plan de acción por bloques (aprobar de a uno)

| # | Bloque | Alcance | Archivos principales |
|---|---|---|---|
| 0 | Higiene | Commit de lo pendiente + filas del masterplan; renombrar `NEXT_PUBLIC_PI_API_KEY`→`PI_API_KEY`; rotar claves (fundador); definir `allowBuilds`; decidir sobre `tsbuildinfo` | `.env.local`, `OMNIDROP_MASTERPLAN_CONTINUIDAD.md`, `pnpm-workspace.yaml` |
| 1 | Bandera demo | Simulaciones solo en modo demo; rótulo "simulado" en GMV y Comisión; PIN demo oculto en Pi real | `control-tower-view`, `preview-access-screen`, `omnidrop-app` |
| 2 | Sincronización segura | PINs fuera del pedido sincronizado; retiro y entrega validados en el servidor; `POST` solo "new"; fechas de servidor; health protegido | `app/api/orders`, `schema.sql`, `store.tsx` |
| 3 | Identidad Pi en el servidor | `/api/session` verifica el `accessToken` (confirmar en la documentación) → sesión; roles en una tabla; reemplaza `OMNIDROP_SYNC_TOKEN` | `app/api/session`, `schema.sql`, contextos |
| 4 | Entidades compartidas | Promociones, campañas, catálogo, stock y config a Supabase (una por sub-bloque) | `merchant-operations-context`, `platform-config-context`, nuevas APIs |
| 5 | Efectos en el servidor | Reembolsos y registro de $OMNI y saldos en el servidor | `store.tsx`, APIs |
| 6 | Pagos Testnet | Decisión SDKLite vs `createPayment`; `lib/pi.ts` (autorizado); tabla `payments`; aprobación y completado; recuperación de incompletos | `lib/pi.ts`, `cart-sheet`, `app/api/payments/*` |
| 7 | Deploy | https, dominio, Developer Portal (Testnet), GPS del celular | infraestructura |
| 8 | Calidad | Tests de precios, reparto y transiciones; ESLint; dividir `control-tower-view` | nuevos tests, `next.config.mjs` |
| 9 | i18n | `/admin` y textos fijos de Comercio y Rider al diccionario | `lib/i18n.tsx`, vistas |

---

## Verificación de este informe
- **Comandos de lectura:** `git branch/rev-parse/log/status`, `tsc --noEmit --incremental false` (exit 0) y `grep` con números de línea.
- **Claves:** búsqueda del valor en `.next/static` imprimiendo solo conteos.
- **Archivos:** no se modificó nada fuera de este archivo de plan. `pnpm dev` siguió corriendo.
- **Pi:** las afirmaciones sobre la plataforma marcadas "verificar/confirmar" deben contrastarse con la documentación oficial antes de implementar.

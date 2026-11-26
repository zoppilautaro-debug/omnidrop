# Auditoría técnica de OmniDrop

**Alcance:** lectura del estado actual del repositorio; no se modificó código fuente ni la integración Pi. Las conclusiones describen el prototipo presente, no las funciones futuras del plan maestro.

## 1. Stack y estructura

- **Paquete:** `pi-network-app` `0.1.0`, privado. Next.js App Router, React, TypeScript estricto, Tailwind CSS 4 y pnpm (lockfile v9). Scripts: `dev`, `build`, `start` y `lint`; no hay script de typecheck. Versiones declaradas en [`package.json`](./package.json):
  - `dependencies`: `@hookform/resolvers ^3.10.0`; Radix: `accordion 1.2.2`, `alert-dialog 1.1.4`, `aspect-ratio 1.1.1`, `avatar 1.1.3`, `checkbox 1.1.3`, `collapsible 1.1.2`, `context-menu 2.2.4`, `dialog 1.1.4`, `dropdown-menu 2.1.4`, `hover-card 2.2.4`, `label 2.1.1`, `menubar 1.1.2`, `navigation-menu 1.2.3`, `popover 1.1.4`, `progress 1.1.2`, `radio-group 1.2.2`, `scroll-area 1.2.2`, `select 2.1.4`, `separator 1.1.2`, `slider 1.2.2`, `slot 1.1.2`, `switch 1.1.2`, `tabs 1.1.2`, `toast 1.2.4`, `toggle 1.1.1`, `toggle-group 1.1.1`, `tooltip 1.1.6`; `autoprefixer ^10.4.20`, `class-variance-authority ^0.7.1`, `clsx ^2.1.1`, `cmdk 1.0.4`, `date-fns 4.1.0`, `embla-carousel-react 8.5.1`, `geist latest`, `input-otp 1.4.1`, `leaflet ^1.9.4`, `lucide-react ^0.454.0`, `next 15.5.12`, `next-themes ^0.4.6`, `qrcode.react ^4.2.0`, `react ^19`, `react-day-picker 9.8.0`, `react-dom ^19`, `react-hook-form ^7.60.0`, `react-leaflet ^5.0.0`, `react-resizable-panels ^2.1.7`, `recharts 2.15.4`, `sonner ^1.7.4`, `tailwind-merge ^2.5.5`, `tailwindcss-animate ^1.0.7`, `vaul ^0.9.9`, `zod 3.25.67`.
  - `devDependencies`: `@tailwindcss/postcss ^4.1.9`, `@types/leaflet ^1.9.22`, `@types/node ^22`, `@types/react ^19`, `@types/react-dom ^19`, `postcss ^8.5`, `tailwindcss ^4.1.9`, `tw-animate-css 1.3.3`, `typescript ^5`.
  - En el entorno revisado estaban instalados Next `15.5.12`, React/React DOM `19.0.0` y TypeScript `5.0.2`. Los valores con `^` son rangos del manifiesto, no versiones fijadas exactamente.
- **Rutas:** [`app/page.tsx`](./app/page.tsx) sirve `/`; [`app/admin/page.tsx`](./app/admin/page.tsx) sirve `/admin`. No hay rutas `/comercio` ni `/rider`: son vistas del selector de rol en `/`. No existe `src/`.
- **Árbol principal:**

  ```text
  app/
    page.tsx
    layout.tsx
    globals.css
    admin/page.tsx
  components/
    app-wrapper.tsx  auth-loading-screen.tsx  theme-provider.tsx
    omnidrop/
      app-header.tsx  bottom-nav.tsx  omnidrop-app.tsx
      customer-view.tsx  merchant-view.tsx  rider-view.tsx
      control-tower-view.tsx  preview-access-screen.tsx
      cart-sheet.tsx  order-card.tsx  order-settlement.tsx
      rider-map.tsx  store-menu.tsx  store-icon.tsx
      status-badge.tsx  price.tsx
    ui/ (primitivas compartidas Radix/UI)
  contexts/
    pi-auth-context.tsx  platform-config-context.tsx
    merchant-operations-context.tsx  rider-operations-context.tsx
    subaccount-context.tsx
  hooks/
    use-mobile.ts  use-toast.ts
  lib/
    omnidrop/{data.ts,financials.ts,store.tsx}
    pi.ts  pi-payment.ts  sdklite-types.ts  system-config.ts
    i18n.tsx  currency-context.tsx  product-config.ts  utils.ts
    USER_STATE_USAGE.md  PAYMENT_USAGE.md
  ```

- [`app/layout.tsx`](./app/layout.tsx) monta [`AppWrapper`](./components/app-wrapper.tsx), que provee autenticación Pi, idioma, moneda, configuración de plataforma, subcuentas y operaciones de Comercio/Rider. [`components/omnidrop/omnidrop-app.tsx`](./components/omnidrop/omnidrop-app.tsx) añade `OmnidropProvider` al flujo de `/`; `/admin` monta otra instancia propia.

## 2. Estado, modelos y persistencia

| Dominio | Modelo/clave | Qué guarda y quién lo consume |
|---|---|---|
| Pedidos, carrito y saldo | `pi.userState` bajo `omnidrop` ([`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx)) | El blob v1 incluye saldo Test‑Pi, carrito y pedidos; el rol de navegación no se persiste. Cada pedido conserva productos/precios codificados, estado, `pickupPin`, distancia, comisión, `pi_rate_locked` y `split_merchant_pi`, `split_rider_pi`, `split_admin_pi`. Con usuario Pi se lee/escribe en el backend App Studio. |
| Vista Previa | estado React y pedidos semilla | Se omite la lectura inicial de `pi.userState` y se usa estado en memoria. Sin embargo, las mutaciones aún programan `flush()` y este llama a `pi.userState.set("omnidrop", ...)`; en navegador local puede intentar autenticar con Pi y quedar en estado `offline` con reintentos. |
| Configuración financiera/actores | `localStorage.platform_config` ([`contexts/platform-config-context.tsx`](./contexts/platform-config-context.tsx)) | Valores predeterminados: comisión global 5%, tarifa base Rider 0.5 π, bono/km 0 y tasa Pi 1; además guarda actores activos/pausados. No hay porcentaje individual por comercio. Cambios se reflejan en los proveedores del navegador y se sincronizan entre pestañas vía evento `storage`. |
| Operaciones de Comercio | `localStorage.merchant_operations` ([`contexts/merchant-operations-context.tsx`](./contexts/merchant-operations-context.tsx)) | Productos personalizados, stock, propuestas de promoción/aprobación y datos editables del comercio. El catálogo combinado se sirve al Cliente y se usa al validar el carrito. |
| Operaciones de Rider | `localStorage.rider_operations` ([`contexts/rider-operations-context.tsx`](./contexts/rider-operations-context.tsx)) | Turnos, conexión/horas, incidencias, perfiles (vehículo, póliza, aceptación del acuerdo) y preferencias. Admin consulta incidencias y verificación del perfil desde este mismo contexto. |
| Subcuentas demo | `localStorage.omnidrop_subaccounts` ([`contexts/subaccount-context.tsx`](./contexts/subaccount-context.tsx)) | Solo nombres de usuario de Mostrador y Soporte. No guarda credenciales ni crea usuarios Pi. La sesión de acceso, modo de vista y rol activo son estado en memoria. |
| Preferencias de Cliente | `omnidrop_delivery_address`, `omnidrop_customer_favorites`, `omnidrop_customer_notifications` ([`customer-view.tsx`](./components/omnidrop/customer-view.tsx)) | Dirección, comercios favoritos y preferencia de notificaciones. |
| Idioma y moneda | `I18nProvider` y `CurrencyProvider` ([`lib/i18n.tsx`](./lib/i18n.tsx), [`lib/currency-context.tsx`](./lib/currency-context.tsx)) | Estado en memoria; idioma ES/EN y monedas de referencia USD, ARS, EUR, BRL y MXN. La tasa editable de `CurrencyProvider` no es `platform_config.piExchangeRate` ni se persiste. |

El modelo [`Order`](./lib/omnidrop/data.ts) define solo `new`, `preparing`, `ready` y `delivered`; no contempla cancelación ni guarda un `riderId`. Hay cinco comercios y dos Riders de demostración, con productos y direcciones/coordenadas semilla en Nueva York.

## 3. Inventario por pantalla y rol

### Cliente — `/` → Cliente

En [`components/omnidrop/customer-view.tsx`](./components/omnidrop/customer-view.tsx) hay cinco pestañas inferiores:

- **Inicio:** dirección, buscador, categorías, favoritos, apertura de local y menú. `StoreMenu` permite agregar/quitar productos si el comercio está activo y el producto en stock.
- **Súper:** búsqueda, filtros fijos y tarjetas de comercios con rating/ETA/envío. Los filtros corresponden a asignaciones estáticas de los comercios demo; los ratings son constantes de presentación, no reseñas registradas.
- **Promociones:** permite sumar al carrito productos de una lista fija. El `% OFF` mostrado es fijo (15% para IDs seleccionados); no se deriva de las propuestas aprobadas del Comercio ni descuenta el precio del checkout.
- **Pedidos:** filtros y pedidos del usuario, desglose de tres bandas y botón **Repetir** que restaura sus productos al carrito. El filtro **Cancelados** siempre queda vacío: el modelo no tiene estado ni acción de cancelar.
- **Mi Perfil:** dirección y favoritos persistentes, saldo/botón de recarga Test‑Pi, preferencias y notificaciones simuladas con pedidos recientes. “Ayuda” lleva a notificaciones; OmniDrop Plus es informativo/demo, sin suscripción o cobro. “Registrar mi negocio” y “Quiero ser Rider” cambian el rol.

El carrito de [`components/omnidrop/cart-sheet.tsx`](./components/omnidrop/cart-sheet.tsx) edita cantidades, limpia, calcula total y Rate Lock de 15 minutos. **Pagar** llama al checkout interno, que descuenta Test‑Pi; “recargar” suma una cantidad fija de demostración. No inicia una transacción Pi.

### Comercio — `/` → Comercio

[`components/omnidrop/merchant-view.tsx`](./components/omnidrop/merchant-view.tsx) tiene cinco pestañas para Dueño: **Pedidos**, **Mi Menú**, **Promos**, **Tablero/Ventas** y **Mi Local**. Abre inicialmente en Tablero. En Mostrador solo aparece Pedidos; muestra la cola y oculta precios/liquidación.

- **Ya funciona:** seleccionar comercio; pausar/abrirlo (afecta el catálogo del Cliente y nuevos pedidos); aceptar (`new → preparing`) y marcar listo (`preparing → ready`); alternar stock; crear productos que aparecen en el catálogo del Cliente; editar datos del local; proponer descuentos/envío gratis; alternar vista Dueño/Mostrador. **? Ayuda** registra una incidencia compartida con Admin.
- Al estar listo, el pedido muestra un QR SVG y PIN de cuatro dígitos, generados/derivados en el prototipo. No hay lector ni validación del código en la vista Rider: confirmar retiro es un botón que solo cambia `pickedUp`.
- **Solo visual/heurístico:** la calificación figura como “—” y no existe sistema de ratings. Cancelados no pueden originarse en el flujo actual. “Con demora” es un cálculo aproximado con ETA, no un evento de demora registrado.
- Las promociones se guardan como `pending/approved/rejected` y Admin puede aprobarlas, pero el carrusel de promociones del Cliente no consume esos estados.

### Repartidor — `/` → Rider

[`components/omnidrop/rider-view.tsx`](./components/omnidrop/rider-view.tsx) ofrece mapa OSM/Leaflet, estado conectado, menú lateral, ayuda y tarjeta inferior. El menú contiene Mensajes, Horas, Balance, Pagos, Perfil, Rendimiento y Configuración.

- **Ya funciona en el estado compartido de `/`:** comenzar/finalizar turno; agendar/cancelar turnos semanales de 3–4 h; consultar pedidos listos; reclamar uno; confirmar retiro; marcar entrega. El cierre solo se habilita en el modelo después de reclamar y confirmar retiro. Balance y puntos se calculan a partir de pedidos/tiempos; vehículo, póliza, acuerdo, turnos e incidencias se guardan en `rider_operations`.
- Ayuda registra incidentes visibles en Admin. Preferencias de notificaciones internas e idioma se pueden cambiar.
- **Placeholder/no liquidado:** Pagos muestra “retiro no programado” e historial “pendiente”; no hay retiro a Pi Wallet. Las ganancias y bonos son cálculos locales, no pagos recibidos. Los puntos/niveles son reglas locales derivadas de entregas y puntualidad; no hay aceptación/rechazo con efecto financiero real.
- Los dos Riders demo comparten la misma cola y los pedidos solo tienen `claimed: boolean`, no un identificador de Rider asignado. Por ello, no se puede atribuir cada entrega/saldo a una cuenta concreta.
- El mapa usa coordenadas semilla de Nueva York; “GPS externo” abre Google Maps. No hay geolocalización real, cálculo de ruta vial ni cobertura mundial de ubicaciones.

### Admin — rol `Admin` en `/` y ruta `/admin`

[`components/omnidrop/control-tower-view.tsx`](./components/omnidrop/control-tower-view.tsx) presenta tablero con GMV/comisión del día y secciones **Ingresos y Motor de Comisiones**, **Comercios y Repartidores**, **Auditoría/Disputas/Promos** y **Equipo Administrativo**.

- **Ya funciona localmente:** cambiar comisión global, tarifa base/bono por km y tasa `platform_config`; pausar/activar los cinco comercios y dos Riders; ver totales calculados de los pedidos disponibles; revisar pedidos/incidencias; aprobar/rechazar promociones; guardar nombre de Soporte; cambiar a Vista Soporte, que oculta finanzas y ofrece operaciones, disputas/incidencias, promociones y lectura de pedidos.
- Las cifras son cálculos sobre el estado cargado, no movimientos monetarios. La auditoría muestra el estado actual y algunos tiempos; no existe registro append-only de cada transición ni motivo/actor por evento.
- El listado de actores es fijo: comercios y Riders semilla; no administra un registro real de clientes/usuarios Pi.
- `/admin` usa `PreviewAccessGate`, pero el acceso de producción todavía no está implementado: [`app/admin/page.tsx`](./app/admin/page.tsx) muestra un aviso y bloquea la consola si `previewMode` es falso. En `/`, Admin solo aparece en el selector dentro de Vista Previa.
- La pantalla de acceso ([`preview-access-screen.tsx`](./components/omnidrop/preview-access-screen.tsx)) usa PIN demo fijo `1234` y compara nombres guardados localmente. Es una simulación visual de roles, no autenticación ni autorización segura; ocultar secciones en cliente no sustituye permisos de servidor.
- El botón residual “Entrar en Modo Vista Previa (Demo)” de [`app/page.tsx`](./app/page.tsx) solo cambia un estado local para ocultarse; no activa la Vista Previa. La entrada funcional está en [`AuthLoadingScreen`](./components/auth-loading-screen.tsx), que llama a `enterPreviewMode()` de `PiAuthProvider`.

## 4. Ciclo de pedido, desconexiones y pendientes

1. **Cliente crea:** checkout separa el carrito por comercio, valida activo/stock/saldo y crea un pedido por comercio. Guarda `pi_rate_locked`, PIN y snapshots de la comisión/split. El botón cobra saldo **Test‑Pi** local; no llama a `Pi.createPayment`.
2. **Comercio procesa:** aceptar y marcar listo actualiza el estado compartido de pedidos. El QR/PIN se presenta para retiro, pero no se consume ni valida.
3. **Rider retira/entrega:** reclamar fija `claimed`; confirmar retiro pone `pickedUp`; marcar entregado guarda hora y bono. Admin/Cliente ven las actualizaciones cuando comparten el mismo `OmnidropProvider`.
4. **Liquidación:** [`lib/omnidrop/financials.ts`](./lib/omnidrop/financials.ts) calcula comercio = subtotal − comisión, Rider = tarifa y OmniDrop = comisión. Es un desglose auditable visual; no hay custodia, transferencia ni liquidación en blockchain. La tasa congelada se guarda y calcula valor de referencia, pero el cargo del checkout sigue siendo el total Test‑Pi, no una conversión efectiva a la tasa congelada.

**Cortes importantes:**

- La vista Admin integrada en `/` comparte el proveedor con Cliente/Comercio/Rider. La ruta aparte `/admin` monta un `OmnidropProvider` nuevo; en Vista Previa no hidrata desde Pi, así que los cambios en memoria entre ambas rutas no constituyen una fuente común.
- La dirección editable del Cliente se guarda en sus preferencias, pero `checkout` crea el pedido con la cadena fija `"Your saved address"` y coordenadas demo; no envía la dirección escrita al Rider. Asimismo, editar el texto de dirección de un local no geocodifica ni actualiza sus coordenadas base del mapa.
- Aunque la carga inicial de `OmnidropProvider` omite `pi.userState.get` en Vista Previa, el guardado programado por las acciones sigue llamando `pi.userState.set`. En navegador sin sesión Pi, [`lib/pi.ts`](./lib/pi.ts) exige login para ese endpoint; puede fallar y quedar reintentando en vez de persistir la demo local.
- Cambiar la comisión/tarifa afecta pedidos futuros que toman snapshot. Los pedidos existentes usan los valores guardados cuando están presentes; algunos pedidos semilla no tienen todos los snapshots y calculan con configuración actual.
- No existe comisión particular por comercio, historial de eventos inmutable, validación de QR/PIN, validación de seguro/KYC ni flujo de cancelación/disputa con resolución transaccional.
- Se encontró `Pi.init` en [`contexts/pi-auth-context.tsx`](./contexts/pi-auth-context.tsx), `Pi.authenticate` en [`lib/pi.ts`](./lib/pi.ts), y la envoltura SDKLite `makePurchase` en [`lib/pi-payment.ts`](./lib/pi-payment.ts). No se encontró una llamada a `Pi.createPayment` ni un uso del hook de compra en el checkout; los puntos de integración no se modificaron.

**Funciones del plan maestro:** no se encontró implementación de token `$OMNI`, Split Bill, Mandados Express, referidos ni insignias KYC. Hay puntos/niveles del Rider, pero no programa de lealtad del Cliente. El [`PLAN_DE_DESARROLLO v4 (1).md`](./PLAN_DE_DESARROLLO%20v4%20(1).md) mantiene como pendientes Supabase/API y RLS, permisos server-side, tablas `users`/`orders`/`order_events`, snapshots auditables, pagos/dispersiones Pi, Rate Lock de conversión real, comprobantes PDF/CSV, Split Bill, canje de lealtad, privacidad KYC/chat e interoperabilidad Map of Pi/Fireside. El texto del plan sobre “una sola ruta” y “sin localStorage” está desactualizado frente a `/admin` y los contextos locales actuales. No hay dependencia de Supabase en `package.json`.

## 5. Verificación

Se ejecutó `npx tsc --noEmit` sobre el estado actual del proyecto: **código de salida 0, sin errores de TypeScript**.

## 6. Actualización Fase 1 (Estado Actual)

Resumen de funcionalidades incorporadas en `lib/omnidrop/` y `components/omnidrop/` posteriores al corte inicial de esta auditoría (sin modificar la integración Pi):

- **Persistencia `omnidrop_preview_state_v1`:** [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx) serializa el estado de dominio (`v: 2`) en `localStorage.omnidrop_preview_state_v1` cuando `previewMode` está activo, con hidratación inicial, sincronización entre pestañas mediante evento `storage` y acción `resetPreviewDemo()` (evitando llamadas a `pi.userState` en Vista Previa; `pi.userState` queda reservado para sesiones autenticadas con Pi). Además, `checkout` toma por defecto `localStorage.omnidrop_delivery_address` y [`lib/omnidrop/data.ts`](./lib/omnidrop/data.ts) ubica los comercios y puntos demo en Mar del Plata.
- **Economía `$OMNI`:** [`lib/omnidrop/financials.ts`](./lib/omnidrop/financials.ts) calcula recompensas al entregar (`calculateOmniTokenRewards`, `isOrderDeliveredOnTime`, `isRiderRecordTime`) y [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx) gestiona `omniBalances`, `omniEvents` (`earned`, `redeemed`, `penalty`), `omniRedemptions`, `omniBenefits`, `redeemOmniTokens` y `penalizeRider`. En UI: Cliente ([`customer-view.tsx`](./components/omnidrop/customer-view.tsx)) canjea `15 $OMNI` por cupones de envío gratis (aplicados en carrito y Mandados Express); Comercio ([`merchant-view.tsx`](./components/omnidrop/merchant-view.tsx)) canjea `20 $OMNI` por bonificación de comisión (`-1` punto porcentual) y `15 $OMNI` para destacar el local 7 días; Rider ([`rider-view.tsx`](./components/omnidrop/rider-view.tsx)) canjea `25 $OMNI` por Pases de Prioridad aplicados al reclamar pedidos.
- **Validación PIN de 4 dígitos en Rider:** los pedidos y mandados generan `pickupPin` de 4 dígitos (`crypto.getRandomValues` en [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx)). Comercio ([`merchant-view.tsx`](./components/omnidrop/merchant-view.tsx)) exhibe el QR y PIN al estar `ready`; Rider ([`rider-view.tsx`](./components/omnidrop/rider-view.tsx)) exige ingresar el PIN coincidente en `handlePickupConfirmation` (con botón `Autocompletar PIN (Demo)` en `previewMode`) antes de habilitar `confirmPickup`, registrando el evento `picked_up`.
- **Cancelaciones y trazabilidad de eventos:** [`lib/omnidrop/data.ts`](./lib/omnidrop/data.ts) agrega el estado `"cancelled"` y `OrderEvent[]`. [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx) implementa `cancelOrder` (reembolsa `o.total` en Test-Pi si `o.mine` y registra evento `cancelled`) y `releaseOrder` (libera pedido del Rider con evento `reassigned`, marcando `delayed` si es demora del local o aplicando penalidad de `5 $OMNI` en otras incidencias). Cliente cancela pedidos en estado `new` y consulta la pestaña **Cancelados** ([`customer-view.tsx`](./components/omnidrop/customer-view.tsx)); Comercio cancela pedidos `new`/`preparing` con motivo ([`merchant-view.tsx`](./components/omnidrop/merchant-view.tsx)); Admin audita la cronología con `OrderEventAudit` ([`control-tower-view.tsx`](./components/omnidrop/control-tower-view.tsx)).
- **Split Bill:** [`components/omnidrop/cart-sheet.tsx`](./components/omnidrop/cart-sheet.tsx) permite dividir el total entre 2 y 8 participantes (`beginSplitBill`), persiste el plan en `localStorage.omnidrop_split_bill_v1`, genera código `QRCodeSVG` y enlace `?split=...` copiable, simula pagos individuales (`markSplitParticipantPaid`) y habilita `confirmSplitCheckout` cuando todos los participantes figuran pagados.
- **Mandados Express:** [`components/omnidrop/customer-view.tsx`](./components/omnidrop/customer-view.tsx) ofrece un formulario de envío punto a punto (retiro, entrega, descripción y distancia) calculando la tarifa con `calculateRiderFee` o cupón `$OMNI`. `createCourierOrder` en [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx) crea la orden con `isCourier: true`, `storeId: "courier-express"`, `pickupPin`, estado inicial `"ready"` y `split_admin_pi: 0` (100% de la tarifa para el Rider), visible en [`rider-view.tsx`](./components/omnidrop/rider-view.tsx) y `rider-map.tsx`.
- **Centro de Ayuda:** [`lib/omnidrop/store.tsx`](./lib/omnidrop/store.tsx) incorpora `supportTickets`, `createSupportTicket` y `resolveSupportTicket`. Cliente ([`customer-view.tsx`](./components/omnidrop/customer-view.tsx)), Comercio ([`merchant-view.tsx`](./components/omnidrop/merchant-view.tsx)) y Rider ([`rider-view.tsx`](./components/omnidrop/rider-view.tsx)) emiten tickets categorizados (con pedido o comercio asociado cuando aplica), y Admin/Soporte los revisa y marca como resueltos mediante `SupportTicketAudit` ([`control-tower-view.tsx`](./components/omnidrop/control-tower-view.tsx)).

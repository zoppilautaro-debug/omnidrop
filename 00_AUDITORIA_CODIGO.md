# Auditoría técnica de OmniDrop

**Alcance:** lectura del estado actual del repositorio; no se modificó código fuente ni la integración Pi. Las conclusiones describen el prototipo presente, no las funciones futuras del plan maestro.

**Fecha de auditoría:** 27/11/2026  
**Rama:** main, HEAD 7ba58cf (acomodo de pantallas principales en proceso)  
**git status:** working tree limpio, sincronizado con origin/main.

---


## 1. Stack y estructura

### 1.1 Stack tecnológico

- Paquete: pi-network-app 0.1.0, privado.
- Framework: Next.js 15.5.12 (App Router), React 19, TypeScript estricto.
- Estilos: Tailwind CSS 4, Geist Sans/Mono.
- Gestor de paquetes: pnpm (lockfile v9).
- Scripts: dev, build, start, lint; no hay script de typecheck dedicado.
- No existe carpeta src/.

### 1.2 Rutas

| Ruta | Archivo | Descripción |
|------|---------|-------------|
| / | app/page.tsx | Página principal con selector de rol |
| /admin | app/admin/page.tsx | Consola de Admin protegida por PreviewAccessGate |

No hay rutas propias /comercio ni /rider: son vistas del selector de rol en /.

### 1.3 Árbol de carpetas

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
  ui/ (primitivas Radix/UI)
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

app/layout.tsx monta AppWrapper, que provee autenticación Pi, idioma, moneda, configuración de plataforma, subcuentas y operaciones de Comercio/Rider. omnidrop-app.tsx añade OmnidropProvider al flujo de /; /admin monta otra instancia propia.





## 2. Estado global ("cerebro") — contexts y lib

### 2.1 lib/omnidrop/store.tsx — OmnidropProvider (estado central)

Núcleo del estado compartido con `useReducer` y modelo de dominio (`DomainState`):

- `cart: Record<string, number>` — carrito (id → qty)
- `orders: Order[]` — pedidos con estado, eventos, coordenadas, splits, PIN de retiro
- `supportTickets: SupportTicket[]` — tickets de centro de ayuda
- `balance: number` — saldo Test-Pi del cliente
- `omniBalances: Record<string, number>` — balances $OMNI por rol (customer, merchant_<storeId>, rider_<riderId>)
- `omniEvents: OmniTokenEvent[]` — historial de eventos $OMNI (earned, redeemed, penalty)
- `omniRedemptions: OmniRedemption[]` — canjes de tokens
- `omniBenefits: Record<string, OmniBenefits>` — beneficios por rol (cupones envío, descuento comisión, pases prioridad, destacado local)

Acciones del reducer: hydrate, setQty, clearCart, placeOrders, accept, setStatus, claim, pickup, deliver, cancel, release, createSupportTicket, resolveSupportTicket, createCourier, redeem, riderPenalty, topUp.

checkout: separa el carrito por comercio, valida activo/stock/saldo, aplica rate lock de 15 min, snapshots de comisión, splits merchant/rider/admin, genera PIN de 4 dígitos (crypto.getRandomValues). Descarta saldo Test-Pi local; no llama a Pi.createPayment.

Persistencia dual: localStorage.omnidrop_preview_state_v1 (vista previa, blob v:2) y pi.userState (sesión autenticada con Pi, backend App Studio). En previewMode se omite pi.userState.get pero las mutaciones siguen llamando a pi.userState.set, lo que puede fallar en navegador sin sesión Pi.

### 2.2 Contextos (5 archivos en contexts/)

A) pi-auth-context.tsx — PiAuthProvider
- Autenticación con Pi Network SDK y SDKLite. Soporta credenciales de ventana padre (iframe/App Studio).
- Modo vista previa (previewMode, enterPreviewMode) sin tocar SDK de Pi.
- Expone: isAuthenticated, user, sdk (SDKLiteInstance), products, restoredPurchases, isPiBrowser, previewMode, reinitialize.
- Hook: usePiAuth().

B) platform-config-context.tsx — PlatformConfigProvider
- Configuración financiera global: comisión 5%, tarifa base rider 0.5π, bono/km 0, tasa Pi 1.
- actorStatuses para pausar/activar comercios y riders.
- Persistencia: localStorage.platform_config con validación y sincronización entre pestañas.
- Hook: usePlatformConfig().

C) merchant-operations-context.tsx — MerchantOperationsProvider
- customProducts, stockStatus, promotions (pending/approved/rejected), storeDetails.
- Operaciones: addProduct, setProductInStock, addPromotion, setPromotionApproval, updateStoreDetails.
- Persistencia: localStorage.merchant_operations con parseo y validación estricta.
- Hook: useMerchantOperations().

D) rider-operations-context.tsx — RiderOperationsProvider
- isOnline, connectedSince, totalConnectedMs, weeklySchedule (turnos 3-4h), incidents (máx. 100), riderProfiles, preferences.
- Operaciones: startShift, endShift, saveWeeklySchedule, reportIncident, updateRiderProfile, signIndependentAgreement.
- Persistencia: localStorage.rider_operations.
- Hook: useRiderOperations().

E) subaccount-context.tsx — SubAccountProvider
- Modos preview: adminPreviewMode (owner/support), merchantPreviewMode (owner/counter).
- previewAccess, saveMerchantEmployee, saveAdminSupport.
- Persistencia: localStorage.omnidrop_subaccounts.
- Hook: useSubAccounts().

### 2.3 Lib adicional

| Archivo | Responsabilidad |
|---------|-----------------|
| lib/pi.ts | Cliente Pi compartido (pi singleton): pi.auth y pi.userState. Backend App Studio con timeout 10s. |
| lib/pi-payment.ts | Hooks usePurchase y useAds sobre SDKLite. No usados en checkout. |
| lib/system-config.ts | URLs de SDK Pi, SDKLite y backend App Studio. |
| lib/omnidrop/data.ts | Tipos (Order, Product, Store...), 5 comercios, 25 productos, 2 riders demo, buildSeedOrders. |
| lib/omnidrop/financials.ts | calculateRiderFee, calculateOrderFinancials, calculateOmniTokenRewards. |
| lib/currency-context.tsx | Conversión Pi ↔ monedas locales (USD, ARS, EUR, BRL, MXN). Estado en memoria, no persistido. |
| lib/product-config.ts | VACÍO: solo export const PRODUCT_CONFIG = {} as const. |



## 3. Avance real por rol

### 3.1 Cliente (customer-view.tsx + cart-sheet.tsx)

Cinco pestañas: Inicio, Súper, Promociones, Pedidos, Mi Perfil.
- Inicio: dirección, buscador, categorías, favoritos, StoreMenu para agregar/quitar productos.
- Súper: búsqueda y filtros fijos con tarjetas de comercios (rating/ETA estáticos).
- Promociones: carrusel con % OFF fijo (15%); no consume estados approved del comercio.
- Pedidos: filtros activo/entregados/cancelados, botón Repetir.
- Mi Perfil: dirección y favoritos en localStorage, saldo Test-Pi con recarga, balance $OMNI, canje de cupones (15 $OMNI), enlace de referido estático, centro de ayuda.

Carrito (cart-sheet.tsx): edición de cantidades, rate lock de 15 min, Split Bill (2-8 participantes, localStorage.omnidrop_split_bill_v1, QR copiable), pago con Test-Pi (no inicia transacción Pi).
Mandados Express: formulario punto a punto con tarifa via calculateRiderFee o cupón $OMNI.

### 3.2 Comercio (merchant-view.tsx)

Cinco pestañas (dueño): Pedidos, Mi Menú, Promos, Tablero/Ventas, Mi Local. Modo Mostrador solo muestra Pedidos.
- Funciona: seleccionar comercio, pausar/abrir (afecta catálogo), aceptar (new→preparing), marcar listo (preparing→ready), cancelar con motivo, alternar stock, crear productos custom, editar datos del local, proponer promociones, dashboard analítico con recharts, niveles de socio, alternar Dueño/Mostrador, tickets de ayuda.
- Limitaciones: no hay lector/validador de QR/PIN real; calificación "—" sin sistema de ratings; "con demora" es heurístico; carrusel de promociones del cliente no consume estados approved.

### 3.3 Rider (rider-view.tsx + rider-operations-context.tsx)

Mapa OSM/Leaflet con coordenadas demo.
- Funciona: iniciar/finalizar turno, turnos semanales 3-4h, consultar pedidos listos, reclamar, confirmar retiro con PIN de 4 dígitos, marcar entregado, métricas de rendimiento (niveles bronce/plata/oro/platino), billetera $OMNI, canje de Pase de Prioridad (25 $OMNI), centro de ayuda con incidencias, penalidades por reasignación, mandados express.
- Limitaciones: los 2 riders demo comparten cola, pedidos solo tienen claimed (no atribución financiera por rider), no hay geolocalización real ni cálculo de ruta vial, pagos no liquidados (no hay retiro a Pi Wallet).

### 3.4 Admin (control-tower-view.tsx + app/admin/page.tsx)

Tablero con GMV, comisión, totales a comercios y riders, bonos de rendimiento.
- Secciones: Dashboard, Ingresos y Motor de Comisiones, Comercios y Repartidores, Auditoría/Disputas/Promos, Equipo Administrativo.
- Funciona: cambiar comisión/tarifa/tasa, pausar/activar actores, aprobar/rechazar promociones, revisar tickets/incidencias, modo Owner/Soporte, guardar cuenta de soporte.
- Limitaciones: cifras son cálculos no movimientos monetarios, no hay registro append-only de transiciones, listado de actores fijo, acceso de producción no implementado (bloquea si previewMode es falso), PIN demo fijo 1234 (simulación, no autenticación segura).



## 4. Ciclo de pedido (end-to-end)

1. Cliente crea: checkout separa el carrito por comercio, valida activo/stock/saldo, crea un pedido por comercio. Guarda pi_rate_locked, PIN y snapshots de comisión/split. Cobra saldo Test-Pi local; no llama a Pi.createPayment.
2. Comercio procesa: aceptar y marcar listo actualiza el estado compartido. QR/PIN se presenta pero no se consume ni valida.
3. Rider retira/entrega: reclamar fija claimed; confirmar retiro pone pickedUp; marcar entregado guarda hora y bono.
4. Liquidación: financials.ts calcula comercio = subtotal − comisión, Rider = tarifa, OmniDrop = comisión. Desglose auditable visual; no hay custodia ni liquidación en blockchain.

### Cortes importantes y problemas conocidos

| Área | Problema |
|------|----------|
| Persistencia dual | Admin en / comparte proveedor con Cliente/Comercio/Rider; /admin monta un OmnidropProvider nuevo. En previewMode no hidrata desde Pi, así que los cambios entre rutas no son fuente común. |
| Dirección de entrega | El Cliente guarda su dirección en preferencias, pero checkout usa "Your saved address" fija y coordenadas demo; no se envía al Rider. |
| Vista previa + pi.userState | En previewMode se omite pi.userState.get pero las mutaciones llaman a pi.userState.set; puede fallar en navegador sin sesión Pi y quedar en offline con reintentos. |
| Snapshots de comisión | Cambiar comisión afecta pedidos futuros. Pedidos existentes usan valores guardados; algunos pedidos semilla no tienen todos los snapshots. |
| Integración Pi | Se encontró Pi.init, Pi.authenticate y makePurchase, pero NO se encontró llamada a Pi.createPayment ni uso del hook de compra en checkout. |
| Seguridad | No existe comisión particular por comercio, historial inmutable, validación QR/PIN, validación seguro/KYC ni flujo de disputa transaccional. |



## 5. Funciones pendientes, placeholders y archivos vacíos

### 5.1 Archivos vacíos / placeholders

| Archivo | Estado |
|---------|--------|
| lib/product-config.ts | VACÍO: solo export const PRODUCT_CONFIG = {} as const. Sin utilidad actual. |

### 5.2 Integración Pi / pagos no liquidados

- No se llama a Pi.createPayment en ningún lado. El checkout descarta saldo Test-Pi local, nunca inicia una transacción Pi real.
- Los hooks usePurchase / useAds de lib/pi-payment.ts existen (SDKLite: makePurchase, purchases, consume, restore, showInterstitial, showRewarded) pero NO se usan en el flujo de pago.
- Rider: pagos muestran "retiro no programado" e historial "pendiente". No hay retiro a Pi Wallet. Ganancias y bonos son cálculos locales.
- No existe custodia, transferencia ni liquidación en blockchain.

### 5.3 Funciones del plan maestro ausentes

Según PLAN_DE_DESARROLLO v4 (1).md y la auditoría previa, NO se encontró implementación de:
- Token $OMNI real (solo puntos/niveles locales del rider).
- Split Bill real (solo simulación visual en cart-sheet).
- Referidos funcionales (solo enlace estático https://pinet.com/ref/...).
- Insignias KYC reales (solo flags visuales kycVerified).
- Comprobantes PDF/CSV.
- Supabase / API / RLS (no está en package.json).
- Tablas users/orders/order_events con snapshots auditables.
- Rate Lock de conversión real a moneda fiat.

### 5.4 Huecos funcionales detectados

| Área | Hallazgo |
|------|----------|
| Rider | Los 2 riders demo comparten la misma cola; los pedidos solo llevan claimed (no atribución financiera por rider concreto). No hay geolocalización real ni cálculo de ruta vial. |
| Cliente | La dirección editable se guarda en preferencias, pero checkout usa "Your saved address" fija. El carrusel de promociones no consume estados approved del comercio (muestra 15% fijo estático). |
| Vista previa | En previewMode se omite pi.userState.get pero las mutaciones llaman a pi.userState.set; puede fallar en navegador sin sesión Pi. |
| Admin | Acceso de producción no implementado. Pantalla de acceso usa PIN fijo 1234 (simulación, no autenticación segura). |
| Seguridad | No hay comisión particular por comercio, historial inmutable, validación QR/PIN, validación seguro/KYC ni flujo de disputa transaccional. |

### 5.5 Errores de TypeScript

Ninguno. npx tsc --noEmit terminó con código de salida 0, sin errores. El código compila limpiamente bajo TypeScript estricto.

---

## 6. Resumen ejecutivo

El proyecto tiene un estado compartido robusto y bien tipado (lib/omnidrop/store.tsx + 5 contextos con validación y persistencia en localStorage) que cubre el ciclo completo de pedidos, economía $OMNI simulada, operaciones de comercio y rider, y consola de admin. Las pantallas de Cliente, Comercio, Rider y Admin están funcionalmente implementadas para un prototipo/demo en modo vista previa.

Los principales elementos sin terminar están en la capa de pagos reales (Pi Network), persistencia/server-side (no hay Supabase ni backend propio más allá de App Studio), geolocalización real, y varios elementos del plan maestro ($OMNI token real, Split Bill real, referidos, KYC, comprobantes). No hay errores de TypeScript y el árbol de trabajo está limpio.

No se modificó ningún archivo durante esta auditoría.


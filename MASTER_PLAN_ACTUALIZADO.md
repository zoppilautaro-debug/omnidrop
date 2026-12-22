# OmniDrop π — Master Plan actualizado

## Contexto para Nuevo Chat

> **Corte del proyecto:** 22 de diciembre de 2026. Rama `main`, revisión `8cf2a72`. Al preparar este documento, `8cf2a72` era un commit local todavía no publicado y `origin/main` seguía en `faf2eff`. Confirmar la revisión vigente al retomar porque puede haber trabajo posterior.

OmniDrop π es una plataforma móvil de delivery y mandados para la comunidad Pi Network. El piloto comercial se centra en Mar del Plata, Argentina. Hay perfiles de ocho ciudades y 51 catálogos de idiomas. Solo la ciudad piloto está habilitada en la cotización actual de entregas. No anunciar operación mundial efectiva.

**Objetivo inmediato.** Preservar la demostración, confirmar la integridad del ciclo de pagos y preparar el registro Mainnet sin habilitar fondos reales. La base técnica es Next.js y TypeScript, sesiones Pi verificadas, Supabase, API de pagos Testnet, custodia mediante PIN y QR, ledger, consola administrativa y la compañera Android OmniDrop π Rider.

**Estado entregado hasta `8cf2a72`**

- Núcleo local 2A–2D, interfaz móvil, alta de comercios y riders, persistencia, roles, backend compartido, cotizaciones y pruebas automatizadas.
- Remediaciones R1–R11 incorporadas. F6.1, F6.2 y F6.3 implementadas. El Notification Center y Web Push de F6.3b siguen pendientes.
- GPS y alarma Android v1.2.2, versionCode 5. Falta comprobar el binario publicado y completar pruebas físicas con pantalla bloqueada y conectividad intermitente.
- Cierres A–D y Cierre-E de internacionalización. 46 idiomas adicionales más los cinco originales. RTL para árabe, hebreo, persa y urdu. Validación lingüística pendiente.
- Selector alineado a la izquierda y carrito con scroll único. El pie conserva total y acciones.
- HOR-1 `9d26fb8` implementa horarios semanales, apertura confirmada por franja, cierre automático, pausas, alerta visual y puntualidad privada. Los comercios sin horario habilitado siguen disponibles salvo cierre, pausa o suspensión.
- HOR-E `0cf7c1f` está publicado. Verifica cada local antes de una aprobación nueva de Pi y en reintentos que Pi todavía no aprobó. La recuperación de pagos ya aprobados debe conservarse.
- `a129e50` limita el selector de comercios a la demo. `27c9754` añade `/merchant` y `/rider`. El acceso por código corresponde a Comercio cuando no hay un local fijado fuera de demo. La selección se resuelve en el cliente y dura en la pestaña. Verificar siempre la autorización del servidor.
- `faf2eff` retira el cartel de portada y restringe el tracking visible al cliente a sus pedidos `ready` con rider asignado y `picked_up = true`. El trayecto al comercio es privado. La guía de Cierre-D ya no debe describirse como portada vigente.
- `8cf2a72` corrige H-HOR-02 en HOR-E: confirma la cancelación en Pi antes de eliminar borradores y conserva la recuperación de pagos aprobados o firmados. Verificado en código con Pi y Supabase simulados.

**Riesgo de cancelación corregido (H-HOR-02).** En `8cf2a72`, `blockedByStore` (`app/api/pi/approve/route.ts:158-232`) vuelve a consultar Pi ante fallo o timeout, conserva los borradores si el pago ya fue aprobado o firmado, responde `503 store_cancel_unconfirmed` si Pi no confirma la cancelación y `503 store_cancel_write_failed` ante error o conflicto de escritura en Supabase. Solo responde `422 store_paused` después de confirmar y guardar la cancelación. Verificado en código con Pi y Supabase simulados, sin probar la API real de Pi. **Sigue prohibido operar con Pi real o Mainnet, con R6 activo:** restan la autenticación Mainnet, billeteras y liquidaciones, el APK y las pruebas físicas.

**Protecciones vigentes.** `NEXT_PUBLIC_OMNIDROP_ENV` acepta `demo_local`, `pi_testnet` o `pi_mainnet`. El último está bloqueado. R6 devuelve `mainnet_blocked` en creación de pedidos y el control de pagos devuelve `payments_disabled` fuera de Testnet. `NEXT_PUBLIC_PI_SANDBOX=false` corresponde a Pi Browser. No levantar las protecciones como atajo para el registro en Pi. No otorgar privilegios mediante una supuesta variable `PI_ADMIN_UID`. La identidad y el rol se comprueban en `omnidrop_users`.

**Accesos y responsabilidades.** `/` abre la experiencia principal, `/merchant` Comercio, `/rider` Rider, `/admin` la torre de control, `/privacy` y `/terms` los textos públicos. Roles internos: `customer`, `merchant`, `rider`, `admin`, `moderator` y `support`. Las rutas inicializan una vista y no conceden permisos.

**Próximas decisiones.** Verificar el release Android y la privacidad del tracking, preparar un segundo origen verificable y un build independiente sin sustituir Testnet. Registrar otra app Pi Mainnet, separar Supabase y secretos, revisar el login propio frente a App Studio, confirmar KYC, App Wallet e Incoming Multisig. Resolver la autorización de salidas, liquidaciones, comisiones y devoluciones antes del primer cobro. Revisar requisitos de publicación, puntos `$OMNI`, conversiones informativas, enlaces externos, idiomas y páginas legales.

**Evidencia.** En este corte, sobre `8cf2a72`: TypeScript 0 errores, 7/7 reglas críticas, 16/16 suites con 338 comprobaciones (34 en R03 Payments), i18n 4/4 pruebas con 51 idiomas, 1.736 claves y 0 errores, y build de producción exitoso con 9/9 páginas generadas. Las pruebas financieras corrieron con Pi y Supabase simulados. La batería debe repetirse sobre el commit que se pretenda desplegar.

**Forma de trabajo.** Verificar el alcance autorizado en la conversación, proteger los cambios de otros agentes y trabajar por bloques. Este archivo no autoriza cambios, publicación ni uso de fondos. No exponer credenciales o frases de recuperación. Preservar SDK Pi, `complete`, `supabase/schema.sql`, `rider-companion/` y `demo-video/` salvo que un trabajo autorizado los incluya. No hacer commit o push sin autorización.

**Documentación para continuar.** Leer `AUDITORIA_ACTUALIZADA.md` y `CHECKLIST_MAINNET.md` para el diagnóstico y la transición. El plan histórico está en `OMNIDROP_MASTERPLAN_CONTINUIDAD.md`. Consultar `AUDITORIA_CRITICA_PRE_ENTREGA.md`, `PLAN_HORARIOS_COMERCIOS.md`, `OMNIDROP_I18N_STATUS.md` y `AUDITORIA_GPS_Y_SEGUNDO_PLANO.md` cuando corresponda. Si solo se dispone de este bloque, comenzar por el siguiente bloque pendiente de la sección 8 y pedir los archivos necesarios antes de dar por verificadas condiciones externas.

---

## 1. Propósito y límites del piloto

El producto conecta al cliente que compra o solicita un mandado, al comercio que prepara el pedido, al rider que realiza el traslado y al equipo que administra las operaciones. La experiencia de demostración permite enseñar el circuito completo sin exigir fondos reales.

| Participante | Capacidad principal | Límite que se debe mantener |
|---|---|---|
| Cliente | Catálogo, promociones, carrito, mandados, contacto y seguimiento | Solo sus pedidos y ubicación autorizada desde el retiro |
| Comercio | Catálogo, stock, horarios, preparación, demoras y entrega al rider | Solo su local asignado en operación real |
| Rider | Franjas, ofertas, mapa, retiro y entrega verificados | Datos mínimos antes de aceptar y GPS según el turno |
| Propietario | Control de operación, tesorería, permisos y revisión de altas | Acceso verificado por servidor |
| Moderación | Revisión y gestión operativa autorizada | Respetar restricciones de tesorería |
| Soporte | Atención, comunicaciones e incidencias | Acceso limitado a sus funciones |

Las cifras de demostración deben mantenerse identificadas como tales. El alcance multiciudad y las equivalencias monetarias no habilitan ventas ni pagos fuera de los límites efectivos.

## 2. Mapa de fases y estado

Se mantiene la numeración del plan de continuidad. Algunos bloques operativos de Android también se denominan 7A–7E. Su cierre no implica que todos los objetivos de la fase general de excepciones se hayan completado.

| Fase | Entregas documentadas | Estado al corte |
|---|---|---|
| 0 · Preservación | Checkpoints, línea base y registro de avances | Base establecida. Práctica continua. |
| 1 · Flujo de trabajo | Instrucciones del proyecto, roles del equipo y comandos de trabajo | Base establecida. |
| 2A · Persistencia | Recuperación y conservación del estado local | Cerrada en el plan histórico. |
| 2B · Retiro | Retiro obligatorio y separación del código de entrega | Cerrada. |
| 2C · Asignación y custodia | Toma de pedidos, identidad, códigos y transiciones | Cerrada y reforzada en servidor. |
| 2D · Recorrido compartido | Coordinación de roles y estados hasta la entrega | Cerrada y ampliada con sincronización. |
| 3 · Calidad | Validación TypeScript, reglas críticas, simulaciones y controles i18n | Implementada en los bloques indicados. Lint y verificación final independientes. |
| 4 · Demo local | Separación de simulación, roles, recorrido visual, inicio y reinicio | Disponible. Portada actualizada en `faf2eff`. |
| 5 · Supabase | Entidades, permisos, sesiones, custodia, operaciones, cotizaciones, pedidos y GPS | Integración incorporada. Verificar instalaciones y permisos externos por entorno. |
| 6 · Pi Testnet | Autenticación, cotización y pago de prueba, recuperación y ledger | Flujo Testnet implementado. Riesgos y alcance Mainnet separados. |
| 7 · Excepciones | Incidencias, atención, demoras, alertas y casos de custodia | Parcial. Completar políticas de cliente ausente, disputa y prueba alternativa autorizada. |
| 8 · Soporte automatizado | Centro de ayuda, tickets y escalamiento a operadores | Base operativa. Automatización avanzada pendiente. |
| 9 · Piloto y expansión | Ciudad piloto, zonas, ocho perfiles e internacionalización | Piloto preparado. Expansión, operación económica y autorización pendientes. |

## 3. Evolución del producto y backend

### 3.1. Experiencia y operaciones

- Identidad visual, cabecera móvil, navegación entre roles, promociones, categorías, fotografías, favoritos, supermercados y catálogo multirrubro.
- Registro de comercios, contratación y documentación de riders, prefijos internacionales, revisión de vehículos y visor administrativo.
- Comercio con vista de propietario y mostrador, preparación por minutos, demora, pausa, stock, menú, promociones y solicitudes de publicidad.
- Rider con turnos, cupos por zona, grupos de rendimiento, pausas, oportunidades, ganancias, ayuda y registro de incidencias.
- Cliente con carrito por comercio, dirección, teléfono opcional, cupones, seguimiento, chat y recibos. Mandados mantienen un recorrido propio.
- Administración con embudo operativo, tesorería, soporte, auditoría cronológica, gestión de actores, altas y promociones.

### 3.2. Componentes de referencia

| Responsabilidad | Ubicación |
|---|---|
| Entorno y SDK | `lib/system-config.ts`, `lib/pi.ts`, `contexts/pi-auth-context.tsx` |
| Sesión y roles | `app/api/session/route.ts`, `app/api/orders/shared.ts`, `components/omnidrop/preview-access-screen.tsx` |
| Núcleo cliente | `lib/omnidrop/store.tsx`, `components/omnidrop/omnidrop-app.tsx` |
| Experiencia de compra | `components/omnidrop/customer-view.tsx`, `store-menu.tsx`, `cart-sheet.tsx` en la misma carpeta |
| Comercio y horarios | `contexts/merchant-operations-context.tsx`, `components/omnidrop/merchant-view.tsx`, `components/omnidrop/store-hours.tsx` |
| Disponibilidad | `lib/omnidrop/store-availability.ts`, `lib/omnidrop/store-availability-server.ts` |
| Sincronización | `lib/omnidrop/shared-state-client.ts`, `app/api/shared-state/route.ts` |
| Precio y cotización | `lib/omnidrop/pricing.ts`, `app/api/quotes/route.ts` |
| Pedidos y custodia | `app/api/orders/route.ts`, `app/api/orders/order-rules.ts`, `app/api/orders/custody/` y `app/api/orders/codes/` |
| Pagos y ledger | `app/api/pi/payments.ts`, `app/api/pi/approve/`, `app/api/pi/complete/`, `lib/omnidrop/pi-payment-client.ts`, `lib/omnidrop/ledger-server.ts` |
| Reparto | `components/omnidrop/rider-view.tsx`, `components/omnidrop/rider-map.tsx`, `app/api/rider-location/`, `app/api/rider-device/` |
| Android | `rider-companion/`, proyecto independiente de la web |
| Torre de control | `components/omnidrop/control-tower-view.tsx`, `/admin` |
| Idiomas | `lib/i18n.tsx`, `lib/i18n/` y `components/omnidrop/language-selector.tsx` |
| Infraestructura | `supabase/schema.sql`, `.env.example`, `next.config.mjs` |

### 3.3. Recorrido financiero que debe conservarse

1. El comercio publica disponibilidad y stock. El cliente puede consultar locales cerrados sin aumentar cantidades.
2. El carrito valida artículos y solicita la cotización de servidor. La vigencia comercial se limita por el próximo cierre.
3. El servidor comprueba identidad, importes, cotización, pedidos, red y disponibilidad antes de una aprobación nueva.
4. Las operaciones previamente aprobadas conservan su vía de recuperación. Una confirmación de fondos exige trazabilidad hasta la orden o la conciliación.
5. El comercio prepara y marca el pedido listo. El rider verifica el retiro con PIN o QR.
6. El cliente puede consultar el recorrido de su pedido tras el retiro. La entrega final requiere su código independiente.
7. Se conserva el historial de eventos, importes y movimientos del ledger. Las excepciones y devoluciones exigen seguimiento verificable.

## 4. Remediación R1–R11 cerrada en el repositorio

| Bloque | Commit | Resultado implementado |
|---|---|---|
| R1 | `5e662b4` | Vinculación guiada en Pi Browser, confirmación en pantalla, credencial pendiente y protección de doble inicio. |
| R2 | `281dd15` | APK v1.1.0, versión visible, reinicio, actualización, recomendaciones Xiaomi y respaldo de aplicación desactivado. |
| R3 | `6f4be58` | Precio, envío y comisión determinados por el servidor, creación de pedidos pagados en `complete`, uso atómico de cotización y control de duplicados. |
| R4 | `46e48ce` | Integridad de mandados y estados por rol, importes congelados y límites al bono de puntualidad del rider. |
| R5 | `82f85b7` | Escritura comercial limitada al local, revisiones y lectura filtradas por rol, restricciones de cupones en mandados. |
| R6 | `164ad8c` | Sincronización de demo solo local, bloqueo de pedidos Mainnet y diagnóstico Supabase protegido. |
| R7 | `247728a` | Datos mínimos antes de tomar un pedido, protección de campos privados y filtros de ubicación. |
| R8 | `9ae85d8` | Vencimiento por inactividad, revisión de señal reciente y visibilidad administrativa del estado del rider. |
| R9 | `d72f545` | Reintentos de finalización, protección de doble toque, red Testnet y gestión de pagos abandonados. |
| R10 | `ce5153d` | Límites de sesión, cotización y aprobación. Revocación de sesiones en todos los dispositivos, reforzada en Cierre-B. |
| R11 | `35eac83` | Silencio inicial de alertas, visor de documentos Admin, límites de importes, distancias y tiempos, simulaciones. |

## 5. Fase 6, bloques de GPS y compañera Android

| Bloque | Entrega inicial |
|---|---|
| 7A | GPS con sesión verificada y credencial de dispositivo. La política de lectura del cliente se endureció posteriormente en `faf2eff`. |
| 7B | Compañera Android con Capacitor, ubicación en segundo plano y aviso de nuevos pedidos. |
| 7C | Paquete `com.omnidrop.pi.rider`, vinculación persistente revocable y reactivación desde la app. |
| 7D | Validación de credencial antes de guardarla, confirmación de copia, servicio nativo y recuperación de actividad. |
| 7E-1 | Estado de vínculo persistente, señal reciente, recuperación y descarga desde el perfil. |

| Hito | Referencia | Resultado |
|---|---|---|
| F6.1 | `ca16cc3` | Instalación guiada y vinculación del Rider. Se conserva la credencial pendiente y se espera la primera señal real del teléfono. |
| GPS 1 | `2743e91` | Fuente coherente para el punto propio del rider y estabilización de la cámara del mapa. |
| GPS 2a | `ffe3d9e` | Prioridad de la fuente móvil reciente, descarte de lecturas antiguas, asociación del pedido en servidor y estado de la app. |
| GPS 3 y 4 | `73d48fd` | APK v1.2.0, versionCode 3, ubicación fusionada, trabajo de red separado, bloqueo de suspensión durante el turno y alarma nativa. |
| Ajustes de campo | `ebe5ec9`, `b264809`, `23d3429` | Radio de 14 km aplicado al inicio del turno en el piloto, perfil y reactivación, altas sin nombre, recuperación de PIN y coincidencia de rider en GPS. |
| F6.2 | `75c351b` | Vencimiento automático de turnos, ventana final de cinco minutos y protección de repartos en curso. |
| Alertas v1.2.1 | `e3a931c` | Detección más frecuente de pedidos, prueba de alarma y desbloqueo del audio web. |
| APK v1.2.2 | `4728c3e` | versionCode 5. Alarma del 20 % al 100 % en siete segundos, hasta 30 segundos, prueba de 12 segundos y sonido de Comercio tras interacción. |
| F6.3 | `7465380` | Timbre y vibración para Cliente, teléfono opcional y WhatsApp del Rider después del retiro. |
| Piloto | `8762cf7` | Ajuste de ubicación de la heladería de demostración en Mar del Plata. |

**Ensayo físico pendiente.** Comprobar versión firmada, enlace de descarga, reinstalación, revocación, permisos, GPS con bloqueo de pantalla, alarma en bolsillo, pérdida de internet, Xiaomi/HyperOS y final de turno. Diferenciar captura operativa de ubicación y visibilidad para el cliente. Que un rider esté de turno no habilita a cualquier cliente a consultarlo.

## 6. Cierres de preentrega y ampliaciones recientes

| Hito | Commit | Alcance del cambio |
|---|---|---|
| Cierre-A | `4374a1e` | Pago pendiente de verificación si faltan pedidos confirmados, cancelación anterior verificada y devoluciones pendientes de conciliación. |
| Cierre-B | `c5b278a` | Recuperación de PIN/QR, reconexión, corrección de colisión temporal de revocación y aviso de cierre global incompleto. |
| Cierre-C | `3fb4b6e` | Presentación del piloto Testnet, errores comprensibles, distinción de modalidades de compra y páginas legales actualizadas. |
| Cierre-D | `8160931` | Guía inicial de cuatro pasos y controles de mapa de 44 px. La portada se volvió a modificar en `faf2eff`. |
| Cierre-E | `9a861cb` | 51 catálogos, carga diferida, respaldo en inglés, persistencia y dirección RTL. |
| Selector | `5682b54` | Filas alineadas a la izquierda incluso para nombres RTL. Se conserva la dirección del documento. |
| Carrito | `366bcf8` | Desplazamiento único y pie compacto con total y acciones. |
| HOR-1 | `9d26fb8` | Horarios semanales, confirmación, alerta, puntualidad, bloqueo en cliente, cotización y creación directa. |
| HOR-E | `0cf7c1f` | Revalidación de disponibilidad antes de aprobar nuevos pagos Pi y en reintentos aún sin aprobación remota. |
| Comercio | `a129e50` | Selector de establecimientos reservado a demostración sin local fijado. |
| Accesos por rol | `27c9754` | Rutas `/merchant` y `/rider` con rol inicial y acceso por código de local en Comercio cuando corresponde. |
| Portada y tracking | `faf2eff` | Retiro del cartel inicial, acceso del cliente al GPS después del retiro y mensaje de pedido retirado. |
| HOR-E · Cancelación segura | `8cf2a72` | Corrección de H-HOR-02: confirmación de la cancelación en Pi antes de eliminar borradores, errores 503 recuperables y conservación de pagos aprobados o firmados. |

### 6.1. Cierre-E, selector y carrito

El checkpoint de idiomas documentó 1.736 claves por catálogo y 88.536 entradas. La carga bajo demanda evita incluir todos los diccionarios en el inicio. Se guarda la preferencia del usuario. Los nombres nativos del selector quedan alineados uniformemente y el documento ajusta su dirección. Persisten textos en español e inglés fuera de los diccionarios. Verificar en particular los agregados posteriores de horarios y acceso por código.

La interfaz de carrito mantiene dirección, contacto, productos, banner, desglose, modalidad y nota promocional en un solo scroll. El total y las acciones quedan disponibles en el pie. Se preservan decremento, eliminación y limpieza cuando un comercio deja de aceptar pedidos.

### 6.2. HOR-1 y HOR-E

- Motor compartido para Cliente, Comercio y servidor. Estados `open`, `high_demand`, `paused`, `closed`, `opening_soon`, `awaiting_confirmation`, `suspended` y `unknown`.
- Franjas de lunes a domingo, copia entre días, pausa rápida y cruce de medianoche. Para el piloto se utiliza hora de Buenos Aires. Las excepciones de apertura duran hasta una hora o hasta la próxima franja.
- El comercio confirma cada apertura programada. Los recordatorios actuales son visuales. La puntualidad admite cinco minutos de tolerancia, contempla franjas omitidas y queda separada de `$OMNI`.
- Persistencia en `merchant_operations` mediante `storeSchedules`, `storeOpeningStates` y `storeOpeningMetrics`. Una lectura fallida no debe convertirse en permiso implícito.
- El servidor rechaza cotizaciones y nuevas aprobaciones de locales indisponibles. HOR-E protege el reintento sin aprobación remota y conserva la recuperación de pagos ya aprobados. H-HOR-02 quedó corregido y verificado en código en `8cf2a72`: ante fallo o timeout se vuelve a consultar Pi, los borradores se conservan si el pago ya fue aprobado o firmado, `503 store_cancel_unconfirmed` cubre la cancelación no confirmada y `503 store_cancel_write_failed` el error o conflicto de escritura en Supabase. `422 store_paused` solo llega tras confirmar y guardar la cancelación. Las pruebas usaron Pi y Supabase simulados. No habilita fondos reales: R6 sigue activo.
- Postpiloto, evaluar horarios por zona IANA, feriados y excepciones por fecha, historial auditable, avisos externos, reservas de disponibilidad y automatización según [el plan de horarios](PLAN_HORARIOS_COMERCIOS.md).

### 6.3. Roles y último cambio de privacidad

El selector de locales queda disponible en vista previa si no existe un establecimiento fijado. Una cuenta vinculada queda asociada a su establecimiento. El acceso de Comercio sin local fijado utiliza un código y conserva la selección en `sessionStorage`. La autorización final debe verificarse en cada API. La ruta Rider inicializa su vista y sigue sus reglas de vinculación.

Para un cliente, la API de ubicación filtra por su UID, pedido `ready`, retiro verificado y rider asignado. Comprobar de forma negativa el tramo al comercio y la consulta tras entregar o cancelar. El texto actual anuncia el retiro. No recrear el cartel inicial eliminado sin decisión de producto.

## 7. Material del hackathon

Último video informado en el espacio local, conservado fuera del control de versiones:

```text
demo-video/omnidrop-hackathon-vertical-en.mp4
```

Formato informado de 1080×1920, 9:16, 30 FPS, 2:40 y narración en inglés con Andrew Multilingual Neural. El video se preparó antes de los cambios finales. Revisar si corresponde volver a grabar el selector, carrito, horarios, acceso al local, portada y seguimiento. El archivo multimedia no se inspeccionó ni se modificó al preparar este documento.

## 8. Fases siguientes y responsables de decisión

| Orden | Bloque propuesto | Entrega y condición de salida |
|---:|---|---|
| 1 | HOR-E · Cancelación segura | Hecho en `8cf2a72`: fallos inyectados en simulación sin pérdida de borradores. El ensayo con Pi Testnet queda en MN-7. |
| 2 | QA · Acceso, GPS y APK | Revisar permisos de códigos, roles, aislamiento de locales, tracking y binario Android realmente distribuido. |
| 3 | DOC · Continuidad | Mantener este archivo, auditoría y checklist alineados con cada checkpoint y resultados acreditados. |
| 4 | MN-1 · Infraestructura | Conservar Testnet y preparar origen Mainnet con build y secretos independientes. Verificar cupo y uso comercial del hosting. |
| 5 | MN-2 · Developer Portal | Crear registro Mainnet separado, verificar propiedad de URL y revisar identidad, marca, privacidad y términos. |
| 6 | MN-3 · Supabase | Base aislada, esquema revisado, RLS, recuperación, identidad del fundador y permisos de servidor. |
| 7 | MN-4 · Wallet | App Wallet, solicitud Incoming Multisig y segunda dirección cuando el formulario lo requiera. Confirmar firmantes y recuperación. |
| 8 | MN-5 · Autenticación | Validar el login de Mainnet, eliminar dependencias accidentales del flujo heredado y conservar las restricciones de R6. |
| 9 | MN-6 · Economía | Acreditar capacidad autorizada de salida, liquidaciones, devoluciones, conciliación, soporte y revisión fiscal y legal. |
| 10 | MN-7 · Ensayo | Pruebas técnicas y físicas, fallos de red, dobles solicitudes, operaciones pendientes y rollback seguro. |
| 11 | MN-8 · Listing | Preparar material fiel, revisar KYC, idioma, transacciones en Pi, enlaces externos, `$OMNI` y minimización de datos. |
| 12 | MN-9 · Decisión | El fundador decide la activación limitada con evidencia. Enviar la solicitud de publicación cuando la app sea elegible. |

El detalle operativo está en [CHECKLIST_MAINNET.md](CHECKLIST_MAINNET.md). La verificación de la cuenta, los dominios, el release y el portal requiere acceso a esos sistemas. No se deduce del historial del repositorio.

## 9. Verificación reproducible en el próximo bloque autorizado

```bash
./node_modules/.bin/tsc --noEmit --incremental false
node --no-warnings --test scripts/test-critical-rules.mjs
node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
node --no-warnings --experimental-strip-types --test scripts/test-i18n.mjs
node --no-warnings --experimental-strip-types scripts/check-i18n.mjs
pnpm build
```

- Evitar que Next regenere los tipos al mismo tiempo que la comprobación de TypeScript.
- Registrar suite, comprobaciones efectivas, revisión probada, resultados y fallos reproducibles. El build omite ESLint según `next.config.mjs`. Revisarlo por separado.
- Probar en Pi Browser, no depender únicamente de emulación. Incluir carga inicial, idiomas RTL, códigos de local, apertura, carrito multicomercio, pago Testnet, custodia, entrega y consola.
- Volver a probar cierres simultáneos con la compra, pérdida de red, reintento de pagos sin repetir cobro, lectura privada del GPS, devolución y conciliación.
- Verificar los estados de rechazo Mainnet sin mover fondos reales. Registrar evidencias sin secretos ni datos personales.

## 10. Registro de continuidad y referencias

Antes de iniciar otro bloque, identificar revisión de partida, cambios ajenos, objetivo, archivos permitidos, restricciones, casos de prueba y criterio de cierre. Al terminar, documentar cambios, pruebas efectivamente realizadas, limitaciones y referencia del commit si se autorizó su creación. Mantener separados el estado del código, la publicación de una versión, las pruebas de campo y las aprobaciones externas.

- [Master Plan histórico](OMNIDROP_MASTERPLAN_CONTINUIDAD.md)
- [Auditoría crítica inicial](AUDITORIA_CRITICA_PRE_ENTREGA.md)
- [Auditoría técnica actualizada](AUDITORIA_ACTUALIZADA.md)
- [Plan de horarios comerciales](PLAN_HORARIOS_COMERCIOS.md)
- [Internacionalización](OMNIDROP_I18N_STATUS.md)
- [Auditoría de GPS](AUDITORIA_GPS_Y_SEGUNDO_PLANO.md)
- [Preparación de Mainnet](CHECKLIST_MAINNET.md)

**Definición de éxito.** El equipo puede reproducir el recorrido completo sin perder pedidos, exponer ubicaciones indebidas ni duplicar cargos. Puede explicar cada movimiento económico y recuperar operaciones interrumpidas. La transición Mainnet necesita autorización específica, infraestructura aislada y procedimientos verificables para cobros, liquidaciones y devoluciones.

# OmniDrop π — Master Plan actualizado

## Contexto para Nuevo Chat

> **Corte del proyecto:** 24 de diciembre de 2026. Rama `main`, base `1fe8126`, más el horario estándar del piloto, los reintentos de configuración y los permisos del pedido. Confirmar la revisión vigente al retomar porque puede haber trabajo posterior.

OmniDrop π es una plataforma móvil de delivery y mandados para la comunidad Pi Network. El piloto comercial se centra en Mar del Plata, Argentina. Hay perfiles de ocho ciudades y 51 catálogos de idiomas. Solo la ciudad piloto está habilitada en la cotización actual de entregas. No anunciar operación mundial efectiva.

**Objetivo inmediato.** Preservar la demostración, confirmar la integridad del ciclo de pagos y preparar el registro Mainnet sin habilitar fondos reales. La base técnica es Next.js y TypeScript, sesiones Pi verificadas, Supabase, API de pagos Testnet, custodia mediante PIN y QR, ledger, consola administrativa y la compañera Android OmniDrop GPS.

**Estado entregado hasta este corte**

- Núcleo local 2A–2D, interfaz móvil, alta de comercios y riders, persistencia, roles, backend compartido, cotizaciones y pruebas automatizadas.
- Remediaciones R1–R11 incorporadas. F6.1, F6.2 y F6.3 implementadas. El Notification Center y Web Push de F6.3b siguen pendientes.
- OmniDrop para Android v1.5.4, tres apps (Cliente, Comercio y Rider), versionCode 18, firma Release y sin modo depuración. Se conectan a la URL oficial del piloto Testnet, `https://omnidrop-git-testnet-taro-36e3.vercel.app`. Quien tenga v1.2.4 debe actualizar y volver a vincular el teléfono. Faltan las pruebas físicas con los 3 dispositivos, con pantalla bloqueada y conectividad intermitente.
- Cierres A–D y Cierre-E de internacionalización. 46 idiomas adicionales más los cinco originales. RTL para árabe, hebreo, persa y urdu. Validación lingüística pendiente.
- Selector alineado a la izquierda y carrito con scroll único. El pie conserva total y acciones.
- HOR-1 `9d26fb8` implementa horarios semanales, apertura confirmada por franja, cierre automático, pausas, alerta visual y puntualidad privada. Los comercios sin horario habilitado siguen disponibles salvo cierre, pausa o suspensión.
- HOR-E `0cf7c1f` está publicado. Verifica cada local antes de una aprobación nueva de Pi y en reintentos que Pi todavía no aprobó. La recuperación de pagos ya aprobados debe conservarse.
- `a129e50` limita el selector de comercios a la demo. `27c9754` añade `/merchant` y `/rider`. El acceso por código corresponde a Comercio cuando no hay un local fijado fuera de demo. La selección se resuelve en el cliente y dura en la pestaña. Verificar siempre la autorización del servidor.
- `faf2eff` retira el cartel de portada y restringe el tracking visible al cliente a sus pedidos `ready` con rider asignado y `picked_up = true`. El trayecto al comercio es privado. La guía de Cierre-D ya no debe describirse como portada vigente.
- `8cf2a72` corrige H-HOR-02 en HOR-E: confirma la cancelación en Pi antes de eliminar borradores y conserva la recuperación de pagos aprobados o firmados. Verificado en código con Pi y Supabase simulados.
- `fcfc05b` y `05ef829` añaden el registro y el ingreso de Comercio y Rider con cuenta Pi, validados en servidor. `09c3194` y `1545de5` ordenan el Atrás en los tres roles. `d16fb5a` compacta la cabecera.
- **Altas y revocaciones en `/admin`.** El Propietario aprueba, rechaza o revoca el acceso de Comercio y Rider desde Actores, sin editar tablas. Un comercio nuevo existe desde el alta, en revisión: su dueño lo configura y al aprobarlo se publica con su propio nombre. Un empleado se vincula a un comercio y un rider a uno de los 20 del piloto. Revocar la devuelve a Cliente y libera los pedidos que el rider no retiró. Las claves y sus hashes nunca llegan al navegador.
- **Desglose por pedido en `/admin`.** Reparto calculado con `lib/omnidrop/financials.ts`, control de que las partes sumen el total y conciliación con `paymentId`, `txid` y estado del pago. Es información contable, no una liquidación.
- **Historial completo de pedidos.** El servidor entrega los pedidos antiguos por páginas. El Rider los carga en Pagos y ganancias, y el Propietario en la auditoría de pedidos.
- **Dos entradas sin confusión.** Demo Local, de acceso libre a los tres roles, y Piloto Testnet, con cuenta Pi y altas aprobadas. La demo quedó aislada: ya no puede escribir en la configuración compartida del piloto aunque haya una sesión Pi abierta en el navegador.
- **Primera visita más corta.** La bienvenida se abre en el idioma del teléfono y muestra juntas las dos entradas. La demo ya no vuelve a preguntar el idioma.
- **Punto exacto en el mapa.** El cliente confirma su dirección, y el origen y destino de un mandado, con un pin, el GPS o la búsqueda de dirección. El servidor calcula distancia (en línea recta) y tarifa con esos puntos. El Rider recibe los mismos puntos en su mapa y en Google Maps.
- **Mandados sin choques.** Cada mandado tiene un número único. Si el servidor lo rechaza, el cliente ve un aviso y sus demás pedidos se siguen actualizando.
- **Guía para evaluadores.** Debajo de las dos entradas explica en tres pasos el recorrido Cliente, Comercio, Rider y Admin, en los 51 idiomas.
- **`/admin` completo en 51 idiomas.** Barra inferior, resumen, finanzas, analítica, tickets, mensajería, altas y fichas, también en los idiomas que se leen de derecha a izquierda.
- **Atrás en los tres roles.** El Atrás del teléfono y el botón Volver cierran también los menús de la cabecera, el alta con su contrato, la ayuda y las confirmaciones. Siguen protegidos el carrito, el pago Pi en curso y los cambios sin guardar de Comercio.

**Riesgo de cancelación corregido (H-HOR-02).** En `8cf2a72`, `blockedByStore` (`app/api/pi/approve/route.ts:158-232`) vuelve a consultar Pi ante fallo o timeout, conserva los borradores si el pago ya fue aprobado o firmado, responde `503 store_cancel_unconfirmed` si Pi no confirma la cancelación y `503 store_cancel_write_failed` ante error o conflicto de escritura en Supabase. Solo responde `422 store_paused` después de confirmar y guardar la cancelación. Verificado en código con Pi y Supabase simulados, sin probar la API real de Pi. **Sigue prohibido operar con Pi real o Mainnet. R6 (`mainnet_blocked`) sigue activo** hasta ejecutar el bloque de Mainnet y completar las pruebas físicas con los 3 dispositivos. Restan también billeteras y liquidaciones.

**Protecciones vigentes.** `NEXT_PUBLIC_OMNIDROP_ENV` acepta `demo_local`, `pi_testnet` o `pi_mainnet`. El último está bloqueado. R6 devuelve `mainnet_blocked` en creación de pedidos y el control de pagos devuelve `payments_disabled` fuera de Testnet. `NEXT_PUBLIC_PI_SANDBOX=false` corresponde a Pi Browser. No levantar las protecciones como atajo para el registro en Pi. No otorgar privilegios mediante una supuesta variable `PI_ADMIN_UID`. La identidad y el rol se comprueban en `omnidrop_users`.

**Accesos y responsabilidades.** `/` abre la experiencia principal, `/merchant` Comercio, `/rider` Rider, `/admin` la torre de control, `/privacy` y `/terms` los textos públicos. Roles internos: `customer`, `merchant`, `rider`, `admin`, `moderator` y `support`. Las rutas inicializan una vista y no conceden permisos. El rol de operador se obtiene al aprobar el alta en `/admin` y se quita con **Revocar acceso**, en la misma pantalla.

**Próximas decisiones.** Completar las pruebas físicas con los 3 dispositivos, verificar la privacidad del tracking, preparar un segundo origen verificable y un build independiente sin sustituir Testnet. Registrar otra app Pi Mainnet, separar Supabase y secretos, revisar el login propio frente a App Studio, confirmar KYC, App Wallet e Incoming Multisig. Resolver la autorización de salidas, liquidaciones, comisiones y devoluciones antes del primer cobro. Revisar requisitos de publicación, puntos `$OMNI`, conversiones informativas, enlaces externos, idiomas y páginas legales.

**Evidencia.** En este corte: TypeScript 0 errores, 8/8 reglas críticas, 24/24 suites con 528 comprobaciones (34 en R03 Payments, 20 en mandados, puntos del mapa y app Android, 16 en horarios estándar y permisos del pedido, 24 en la vinculación de la app Android), i18n 14/14 pruebas con 51 idiomas, 2.136 claves y 0 errores, cabecera compacta 14/14 y build de producción exitoso con 10/10 páginas generadas. Las pruebas corrieron con Pi y Supabase simulados. La batería debe repetirse sobre el commit que se pretenda desplegar.

**Forma de trabajo.** Verificar el alcance autorizado en la conversación, proteger los cambios de otros agentes y trabajar por bloques. Este archivo no autoriza cambios, publicación ni uso de fondos. No exponer credenciales o frases de recuperación. Preservar SDK Pi, `complete`, `supabase/schema.sql`, `rider-companion/` y `demo-video/` salvo que un trabajo autorizado los incluya. No hacer commit o push sin autorización.

**Documentación para continuar.** Leer `AUDITORIA_ACTUALIZADA.md` y `CHECKLIST_MAINNET.md` para el diagnóstico y la transición. El plan histórico está en `OMNIDROP_MASTERPLAN_CONTINUIDAD.md`. Consultar `OMNIDROP_I18N_STATUS.md` y `AUDITORIA_GPS_Y_SEGUNDO_PLANO.md` cuando corresponda. La auditoría crítica inicial y el plan de horarios los conserva el fundador fuera del repositorio. Si solo se dispone de este bloque, comenzar por el siguiente bloque pendiente de la sección 8 y pedir los archivos necesarios antes de dar por verificadas condiciones externas.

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
| 4 · Demo local | Separación de simulación, roles, recorrido visual, inicio y reinicio | Disponible. Separada del Piloto Testnet en la bienvenida y en cada acceso. |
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
- Administración con embudo operativo, tesorería, soporte, auditoría cronológica, desglose contable por pedido, gestión de actores, aprobación y revocación de accesos, y promociones.

### 3.2. Componentes de referencia

| Responsabilidad | Ubicación |
|---|---|
| Entorno y SDK | `lib/system-config.ts`, `lib/pi.ts`, `contexts/pi-auth-context.tsx` |
| Sesión y roles | `app/api/session/route.ts`, `app/api/orders/shared.ts`, `components/omnidrop/preview-access-screen.tsx` |
| Bienvenida y accesos | `components/auth-loading-screen.tsx`, `components/omnidrop/testnet-access.tsx`, `components/omnidrop/preview-access-screen.tsx`, `components/omnidrop/evaluator-guide.tsx` |
| Sesión de la app Android | `app/api/device-link/`, `lib/omnidrop/device-link.ts` y `components/omnidrop/native-entry.tsx` |
| Altas de operadores | `app/api/operator-access/`, `app/api/admin/operator-requests/` y la sección Actores de `control-tower-view.tsx` |
| Comercios propios | `lib/omnidrop/own-stores.ts`, `lib/omnidrop/own-stores-server.ts`, `app/api/stores/`, `components/omnidrop/own-store.tsx` y `store-review.tsx` en la misma carpeta |
| Navegación y Atrás | `contexts/omnidrop-navigation-context.tsx`, `lib/omnidrop/navigation-stack.ts` |
| Núcleo cliente | `lib/omnidrop/store.tsx`, `components/omnidrop/omnidrop-app.tsx` |
| Experiencia de compra | `components/omnidrop/customer-view.tsx`, `store-menu.tsx`, `cart-sheet.tsx` en la misma carpeta |
| Comercio y horarios | `contexts/merchant-operations-context.tsx`, `components/omnidrop/merchant-view.tsx`, `components/omnidrop/store-hours.tsx` |
| Disponibilidad | `lib/omnidrop/store-availability.ts`, `lib/omnidrop/store-availability-server.ts` |
| Sincronización | `lib/omnidrop/shared-state-client.ts`, `app/api/shared-state/route.ts` |
| Precio y cotización | `lib/omnidrop/pricing.ts`, `app/api/quotes/route.ts` |
| Pedidos y custodia | `app/api/orders/route.ts`, `app/api/orders/order-rules.ts`, `app/api/orders/custody/` y `app/api/orders/codes/` |
| Desglose contable | `lib/omnidrop/financials.ts`, `components/omnidrop/order-settlement.tsx` |
| Historial de pedidos | `app/api/orders/route.ts`, `components/omnidrop/order-history.tsx` |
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
| R11 | `35eac83` | Silencio inicial de alertas (revertido en v1.5.1 por decisión del fundador), visor de documentos Admin, límites de importes, distancias y tiempos, simulaciones. |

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
| Versión instalada | `44335a3` | La app Android informa su versión y el perfil del Rider ofrece descargar, actualizar o muestra que está al día. |
| OmniDrop GPS v1.2.3 | `62b0a7f`, `88a3fd1` | versionCode 6. Nombre e ícono nuevos, firma Release y GPS encendido solo durante el turno o un reparto en curso. |
| Franjas | `61170c7` | Cuatro franjas de 4,5 horas, de 8:00 a 0:30, con 30 minutos de relevo entre una y otra. |
| OmniDrop GPS v1.2.4 | `e3e4fcc` | versionCode 7. Pi Browser queda a la vista al iniciar o terminar el turno y el mapa muestra solo el trabajo activo. |
| Rider | `3b94d09`, `3dfce68` | Entregas terminadas en Pagos y ganancias. Pausa inmediata o hasta el fin del turno. Botones dentro del área segura del teléfono. |
| OmniDrop GPS v1.2.5 | Posterior a `410bdfd` | versionCode 8. Se conecta a la URL oficial del piloto Testnet. Exige volver a vincular el teléfono. |
| App Android unificada v1.3.0 | Posterior a `7fba6e5` | versionCode 9. Abre la web completa en una pantalla aislada, con Atrás sincronizado y la pantalla de GPS y turno aparte. Mismo paquete y firma. Sin probar en teléfonos. |
| Vinculación de cuenta en Android v1.3.1 | Posterior a `9d857eb` | versionCode 10. Código de 5 minutos y un solo uso, con verificador en el teléfono y confirmación en Pi Browser. La app recibe una sesión propia para los cuatro roles en Testnet. Test-Pi se sigue pagando en Pi Browser. Sin probar en teléfonos. |
| Alarma en las tres apps v1.5.1 | Posterior a `14b29f9` | versionCode 15. Suena todo lo que espera respuesta, al máximo y en bucle. Comercio y Cliente también escuchan con el teléfono bloqueado. Los permisos se piden al entrar al rol. Reemplazada por la v1.5.2. |
| Portada, fotos, sesión y v1.5.2 | Posterior a `9bcbb9d` | Inicio sin "Nuevos en OmniDrop": cada comercio propio aparece en su categoría. Foto del local y de los productos guardadas en el servidor, visibles para todos los clientes. Sesión de las apps que se renueva con el uso, sin el límite de 12 horas del equipo, y `/admin` cerrado para esas sesiones. Asistente de permisos paso a paso y reporte de problemas de sonido o app con los datos del teléfono, que llega a `/admin`. versionCode 16: la bocina arranca suave y sube sola al máximo por decisión del fundador. En la prueba del 2 de enero de 2027 no sonó con el teléfono bloqueado. Reemplazada por la v1.5.3. |
| Alarma con el teléfono bloqueado y actualizaciones v1.5.3 | Posterior a `261f563` | versionCode 17. OmniRider escucha los pedidos por su cuenta desde que empieza el turno, sin depender del GPS vinculado. El panel avisa si el teléfono no está escuchando. Las apps anteriores piden actualizarse con un cartel fijo arriba de todas sus pantallas, y con una ventana al entrar y antes de iniciar un turno o abrir el local. Falta repetir la prueba con el teléfono bloqueado. Reemplazada por la v1.5.4. |
| Actualización dentro de la app v1.5.4 | Posterior a `6b3a8da` | versionCode 18. Un cartel chico, "Hay una actualización", con un solo botón, reemplaza al cartel fijo y a la ventana larga, y nunca interrumpe un turno, un pedido o una compra. La app baja el archivo antes de avisar y Android lo instala encima sin pasar por el navegador. La primera vez pide un permiso. Falta probarlo en teléfonos, con una versión siguiente. **Versión vigente.** |
| Libro contable y comisión | Posterior a `6b3a8da` | El libro incluye el bono del rider, no anota deudas en Pi de pedidos sin pago en Pi y reintenta si el guardado falla. En `/admin` el cambio de comisión se confirma y queda en un historial, y la comisión neta sale de un solo cálculo. |

**APK vigente.** OmniDrop para Android v1.5.4, versionCode 18. La versión, la firma Release y la dirección del piloto están verificadas en los tres archivos. El detalle figura en la sección 3 de la auditoría.

**Ensayo físico pendiente con los 3 dispositivos.** Comprobar instalación y reinstalación, revocación, permisos, GPS con bloqueo de pantalla, alarma en bolsillo, pérdida de internet, Xiaomi/HyperOS y final de turno. Diferenciar captura operativa de ubicación y visibilidad para el cliente. Que un rider esté de turno no habilita a cualquier cliente a consultarlo.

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
| Altas Testnet | `fcfc05b`, `05ef829` | Registro e ingreso de Comercio y Rider con cuenta Pi, validados en servidor. Sin aprobación no hay acceso. |
| NAV-1 y NAV-2 | `09c3194` | Historial único de navegación, botón Volver y protección del Atrás de Android en Rider. |
| Cabecera compacta | `d16fb5a` | Una sola fila en Cliente, Comercio y Rider. Idioma y moneda pasan al perfil o a la cuenta. |
| Idioma, NAV-3 y NAV-4 | `1545de5` | Selector de idioma en Cliente, pregunta en la primera visita y Atrás en Cliente y Comercio con aviso de cambios sin guardar. |
| Altas, desglose y accesos | `d1553b2` | Aprobación de operadores en `/admin`, reparto contable por pedido, separación de Demo Local y Piloto Testnet, y demo aislada del piloto. |
| Revocación, historial y guía | `4f284be` | Revocación de accesos desde `/admin`, 20 lugares de rider, historial de pedidos por páginas, secciones nuevas de `/admin` en 51 idiomas y guía para evaluadores en la bienvenida. |
| Altas en 51 idiomas y video | `7288aff` | Solicitudes, aprobaciones, bajas y fichas de `/admin` en los 51 idiomas, enlaces de la documentación corregidos y video de presentación rehecho en borrador. |
| Idiomas, Atrás y primera visita | `b7f03aa` | Resto de `/admin` en los 51 idiomas, textos fijos en español o inglés pasados al catálogo, Atrás en las ventanas que faltaban y bienvenida en el idioma del teléfono. |
| Mandados, mapa y APK | Posterior a `410bdfd` | Número único por mandado, punto confirmado en el mapa, distancia y tarifa calculadas en el servidor y OmniDrop GPS v1.2.5 conectado al piloto. |

### 6.1. Cierre-E, selector y carrito

En este corte hay 2.136 claves por catálogo y 108.936 entradas. La carga bajo demanda evita incluir todos los diccionarios en el inicio. Se guarda la preferencia del usuario. Los nombres nativos del selector quedan alineados uniformemente y el documento ajusta su dirección. Una prueba rechaza textos fijos en los componentes. Siguen solo en español e inglés el contrato de adhesión y las páginas legales. Falta la revisión de hablantes nativos y corregir las traducciones viejas fuera de `/admin` que usan la palabra equivocada (unas 370 solo con «pedido»).

La interfaz de carrito mantiene dirección, contacto, productos, banner, desglose, modalidad y nota promocional en un solo scroll. El total y las acciones quedan disponibles en el pie. Se preservan decremento, eliminación y limpieza cuando un comercio deja de aceptar pedidos.

### 6.2. HOR-1 y HOR-E

- Motor compartido para Cliente, Comercio y servidor. Estados `open`, `high_demand`, `paused`, `closed`, `opening_soon`, `awaiting_confirmation`, `suspended` y `unknown`.
- Franjas de lunes a domingo, copia entre días, pausa rápida y cruce de medianoche. Para el piloto se utiliza hora de Buenos Aires. Las excepciones de apertura duran hasta una hora o hasta la próxima franja.
- El comercio confirma cada apertura programada. Los recordatorios actuales son visuales. La puntualidad admite cinco minutos de tolerancia, contempla franjas omitidas y queda separada de `$OMNI`.
- Persistencia en `merchant_operations` mediante `storeSchedules`, `storeOpeningStates` y `storeOpeningMetrics`. Una lectura fallida no debe convertirse en permiso implícito.
- El servidor rechaza cotizaciones y nuevas aprobaciones de locales indisponibles. HOR-E protege el reintento sin aprobación remota y conserva la recuperación de pagos ya aprobados. H-HOR-02 quedó corregido y verificado en código en `8cf2a72`: ante fallo o timeout se vuelve a consultar Pi, los borradores se conservan si el pago ya fue aprobado o firmado, `503 store_cancel_unconfirmed` cubre la cancelación no confirmada y `503 store_cancel_write_failed` el error o conflicto de escritura en Supabase. `422 store_paused` solo llega tras confirmar y guardar la cancelación. Las pruebas usaron Pi y Supabase simulados. No habilita fondos reales: R6 sigue activo.
- Postpiloto, evaluar horarios por zona IANA, feriados y excepciones por fecha, historial auditable, avisos externos, reservas de disponibilidad y automatización.

### 6.3. Roles y último cambio de privacidad

El selector de locales queda disponible en vista previa si no existe un establecimiento fijado. Una cuenta vinculada queda asociada a su establecimiento. El acceso de Comercio sin local fijado utiliza un código y conserva la selección en `sessionStorage`. La autorización final debe verificarse en cada API. La ruta Rider inicializa su vista y sigue sus reglas de vinculación.

Para un cliente, la API de ubicación filtra por su UID, pedido `ready`, retiro verificado y rider asignado. Comprobar de forma negativa el tramo al comercio y la consulta tras entregar o cancelar. El texto actual anuncia el retiro. No recrear el cartel inicial eliminado sin decisión de producto.

## 7. Material del hackathon

El material está en `demo-video/`, en la computadora del fundador y fuera del repositorio:

```text
demo-video/omnidrop-hackathon-vertical-en-v2-draft.mp4   borrador nuevo
demo-video/omnidrop-hackathon-vertical-en.mp4            video anterior, del 21 de diciembre
demo-video/phones/                                       grabaciones de los 3 teléfonos (pendientes)
```

El borrador mide 1080×1920, dura 2:40 y está en inglés. Sus 11 escenas se capturaron con la app de `7288aff`: 51 idiomas y lectura de derecha a izquierda, 10 monedas de referencia, cabecera compacta y Atrás, compra, preparación, turnos de 4,5 h, OmniDrop GPS v1.2.4, doble PIN, aprobación de altas y auditoría por pedido.

Falta grabar los 3 teléfonos y generar la voz definitiva: la actual es provisoria. Cada grabación reemplaza a su escena al guardarla en `demo-video/phones/` con el nombre indicado en `LEEME.md`. El video anterior muestra pantallas que ya cambiaron.

## 8. Fases siguientes y responsables de decisión

| Orden | Bloque propuesto | Entrega y condición de salida |
|---:|---|---|
| 1 | HOR-E · Cancelación segura | Hecho en `8cf2a72`: fallos inyectados en simulación sin pérdida de borradores. El ensayo con Pi Testnet queda en MN-7. |
| 2 | ADM · Altas, desglose y accesos | Hecho en `d1553b2` y `4f284be`: aprobación y revocación en `/admin`, 20 riders, reparto e historial de pedidos, y separación de Demo Local y Piloto Testnet. Falta aprobar y revocar una cuenta real en Testnet. |
| 3 | QA · 3 dispositivos | Instalar OmniDrop para Android v1.5.4, vincular la cuenta Pi y el GPS y probar con Cliente, Comercio y Rider: roles, aislamiento de locales, turno, GPS con pantalla bloqueada, alarma y tracking. |
| 4 | DOC · Continuidad | Mantener este archivo, auditoría y checklist alineados con cada checkpoint y resultados acreditados. |
| 5 | MN-1 · Infraestructura | Conservar Testnet y preparar origen Mainnet con build y secretos independientes. Verificar cupo y uso comercial del hosting. |
| 6 | MN-2 · Developer Portal | Crear registro Mainnet separado, verificar propiedad de URL y revisar identidad, marca, privacidad y términos. |
| 7 | MN-3 · Supabase | Base aislada, esquema revisado, RLS, recuperación, identidad del fundador y permisos de servidor. |
| 8 | MN-4 · Wallet | App Wallet, solicitud Incoming Multisig y segunda dirección cuando el formulario lo requiera. Confirmar firmantes y recuperación. |
| 9 | MN-5 · Autenticación | Validar el login de Mainnet, eliminar dependencias accidentales del flujo heredado y conservar las restricciones de R6. |
| 10 | MN-6 · Economía | Acreditar capacidad autorizada de salida, liquidaciones, devoluciones, conciliación, soporte y revisión fiscal y legal. |
| 11 | MN-7 · Ensayo | Pruebas técnicas y físicas, fallos de red, dobles solicitudes, operaciones pendientes y rollback seguro. |
| 12 | MN-8 · Listing | Preparar material fiel, revisar KYC, idioma, transacciones en Pi, enlaces externos, `$OMNI` y minimización de datos. |
| 13 | MN-9 · Decisión | El fundador decide la activación limitada con evidencia. Enviar la solicitud de publicación cuando la app sea elegible. |

El detalle operativo está en [CHECKLIST_MAINNET.md](CHECKLIST_MAINNET.md). **R6 (`mainnet_blocked`) sigue activo** hasta ejecutar los bloques MN y completar las pruebas con los 3 dispositivos. La verificación de la cuenta, los dominios y el portal requiere acceso a esos sistemas. No se deduce del historial del repositorio.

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
- [Auditoría técnica actualizada](AUDITORIA_ACTUALIZADA.md)
- [Internacionalización](OMNIDROP_I18N_STATUS.md)
- [Auditoría de GPS](AUDITORIA_GPS_Y_SEGUNDO_PLANO.md)
- [Preparación de Mainnet](CHECKLIST_MAINNET.md)

**Definición de éxito.** El equipo puede reproducir el recorrido completo sin perder pedidos, exponer ubicaciones indebidas ni duplicar cargos. Puede explicar cada movimiento económico y recuperar operaciones interrumpidas. La transición Mainnet necesita autorización específica, infraestructura aislada y procedimientos verificables para cobros, liquidaciones y devoluciones.

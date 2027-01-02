# OmniDrop π — Auditoría técnica actualizada

**Corte:** 24 de diciembre de 2026 · `main` · base `1fe8126`, más el horario estándar del piloto, los reintentos de configuración y los permisos del pedido  
**Alcance:** revisión documental y de código. La auditoría original se conserva fuera del repositorio. El [plan maestro](MASTER_PLAN_ACTUALIZADO.md) organiza la continuidad y el [checklist Mainnet](CHECKLIST_MAINNET.md) reúne la preparación del despliegue.

## 1. Dictamen

El repositorio incluye el recorrido del piloto Testnet, simulación local, custodia de pedidos, operación comercial, GPS y controles financieros. Se verificó el historial hasta `7288aff`, incluidas la integración de HOR-E en `0cf7c1f`, la corrección de H-HOR-02 en `8cf2a72` y la aprobación de operadores con el desglose contable en `d1553b2`. `4f284be` agregó la revocación de accesos, 20 lugares de rider, el historial de pedidos por páginas y la guía para evaluadores (secciones 7 y 8). `7288aff` llevó a los 51 idiomas las altas, aprobaciones y bajas de `/admin`. `b7f03aa` hizo lo mismo con el resto del panel, conectó al Atrás las ventanas que faltaban en Cliente, Comercio y Rider, y simplificó la primera visita (secciones 7 y 8). Este corte corrige la numeración de los mandados, calcula la distancia desde puntos confirmados en el mapa y lleva la app Android a la URL del piloto (sección 3). **No autorizar la operación con Pi real en este corte.**

El riesgo de la ruta de cancelación por indisponibilidad (H-HOR-02) quedó corregido y verificado en código en `8cf2a72`. El servidor ya no marca una operación registrada como cancelada ni elimina sus borradores sin que Pi confirme la cancelación (sección 6). La verificación usó Pi y Supabase simulados. **Sigue prohibido operar con Pi real o Mainnet. R6 (`mainnet_blocked`) sigue activo** hasta ejecutar el bloque de Mainnet y completar las pruebas físicas con los 3 dispositivos. Faltan evidencias de autenticación Mainnet, billeteras, liquidaciones y devoluciones. El APK vigente se revisó (sección 3).

En este informe, «implementado» significa incorporado al código. Las verificaciones de checkpoints anteriores se identifican como históricas. Las pruebas de este corte figuran en la sección 10; las financieras corrieron con Pi y Supabase simulados. No se consultaron la base real ni la API de Pi, y no hubo movimientos de fondos. Consultas externas: la descarga pública del APK, las páginas públicas de los dos despliegues de Vercel (HTTP 200 sin sesión el 24 de diciembre de 2026) y dos búsquedas de direcciones de prueba en OpenStreetMap.

## 2. Remediación R1–R11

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

### Controles que deben sobrevivir a futuras versiones

- **Identidad y permisos.** Verificar la sesión en servidor, limitar actuaciones por rol y asociar comercio o rider al identificador autorizado.
- **Importes.** Usar los totales, comisiones, descuentos y entrega de la cotización del servidor. Las cantidades que envía el cliente no acreditan un pago.
- **Idempotencia.** Respetar el uso por comercio de la cotización, la identidad del pago y la recuperación de operaciones incompletas. No repetir cobros para resolver errores de creación.
- **Privacidad.** Diferenciar los datos de un candidato a reparto, los de un rider asignado y la información que puede ver el cliente.
- **Entorno.** `demo_local` es el único modo que puede utilizar la clave de sincronización de demo. En un despliegue público dejar `OMNIDROP_DEMO_SYNC=off` y retirar `OMNIDROP_SYNC_TOKEN`.

## 3. Onboarding, turnos, GPS y alarmas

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
| Alarma en las tres apps v1.5.1 | Posterior a `14b29f9` | versionCode 15. Por decisión del fundador se quitan el silencio inicial de R11 y la subida gradual de v1.2.2: suena todo lo que espera respuesta, al máximo y en bucle. Comercio y Cliente también escuchan con el teléfono bloqueado. Los permisos se piden al entrar al rol. Reemplazada por la v1.5.2. |
| Portada, fotos, sesión y v1.5.2 | Posterior a `9bcbb9d` | versionCode 16. Inicio sin "Nuevos en OmniDrop". Fotos del local y de los productos en el servidor (sección 7). La sesión de las apps dura 30 días sin uso y se renueva sola; ya no vence a las 12 horas para el equipo, y a cambio `/api/admin`, `/api/applications`, `/api/health` y la conciliación de Pi no aceptan esas sesiones. Por decisión del fundador la alarma arranca al 25 % durante 5 segundos en OmniRider y al 40 % durante 3 en OmniStore, y después sube al máximo en bucle. Asistente de permisos y reporte de problemas (sección 7). En la prueba del fundador del 2 de enero de 2027 sonó con la pantalla encendida y no con el teléfono bloqueado: sin el GPS vinculado, OmniRider no escuchaba por su cuenta. Reemplazada por la v1.5.3. |
| Alarma con el teléfono bloqueado y actualizaciones v1.5.3 | Posterior a `261f563` | versionCode 17. Desde que empieza el turno OmniRider escucha por su cuenta con la sesión de su página (`GET /api/device-alerts?app=rider`), aunque el GPS no esté vinculado ni la ubicación permitida; con el GPS vinculado sigue escuchando su servicio de siempre. El panel de Rider y de Comercio avisa si el teléfono no está escuchando, y el reporte a `/admin` lo dice junto con el mayor tiempo sin respuesta. Una app anterior muestra un cartel fijo arriba de todas sus pantallas, también antes de ingresar, y al entrar una ventana, los dos con la descarga directa de su APK; en Rider y Comercio la ventana vuelve a salir antes de iniciar un turno o abrir el local. Pi Browser y los demás navegadores no lo muestran: no pueden saber qué versión hay instalada. Falta repetir la prueba con el teléfono bloqueado. Reemplazada por la v1.5.4. |
| Actualización dentro de la app v1.5.4 | Posterior a `6b3a8da` | versionCode 18. Por decisión del fundador se quitan el cartel fijo y la ventana larga: queda un cartel chico, "Hay una actualización", con un solo botón, una vez por apertura. Espera si hay un turno, un reparto, un pedido sin responder, el carrito o una compra. Desde esta versión la app baja sola el archivo nuevo, únicamente de las releases de este repositorio y comprobado por SHA-256, paquete y versión; al tocar "Actualizar" Android lo instala encima, con la sesión y los datos, y avisa "Ya está lista. Tocá para abrir". La primera vez pide permitir "Instalar apps desconocidas". Después, Android 12 o posterior no pregunta nada y los anteriores confirman cada vez. Si el teléfono no lo acepta, abre su propio instalador o la descarga de siempre. Solo una app anterior a la v1.5.3 no puede iniciar un turno ni abrir el local sin actualizarse. Para llegar a la v1.5.4 hay que instalarla una última vez desde el navegador. Sin probar en teléfonos. **Versión vigente.** |
| Libro contable y comisión | Posterior a `6b3a8da` | El bono por nivel del rider sale de la comisión de OmniDrop también en `omnidrop_ledger`. Un pedido sin pago en Pi, como un mandado con saldo de demostración, ya no anota deudas en Pi. Si el libro no responde, el pedido queda marcado y se anota en la lectura siguiente, sin duplicar. En `/admin` el cambio de comisión se confirma y queda en un historial. Lo ya anotado no se modifica. |
| Mandados | Posterior a `410bdfd` | Número único por mandado. Un mandado rechazado se cancela con aviso, devuelve el saldo de demostración y no frena la lectura de pedidos. |
| Resiliencia y permisos | Posterior a `1fe8126` | La configuración compartida reintenta siempre (8 s, 16 s, 32 s y luego cada minuto). Horario estándar en los 6 locales piloto. Aviso al cliente tras 5 minutos sin comercio o sin rider. Un rider pausado, suspendido o sin turno no toma pedidos, y cada rol modifica solo su parte del pedido, con control en servidor. |
| Punto en el mapa | Posterior a `410bdfd` | El cliente confirma el punto exacto con pin, GPS o búsqueda de dirección. El servidor calcula distancia y tarifa con esos puntos, que también usan el mapa del Rider y Google Maps. Sin punto confirmado no se cotiza ni se paga. |

La línea anterior 7A–7E-1 introdujo sesión Pi y GPS, Android con Capacitor, token de dispositivo revocable, vinculación verificada, actividad y recuperación. F6.1 completa la experiencia de instalación. F6.3b, Notification Center y Web Push quedan fuera de lo acreditado.

### APK vigente

Archivo de OmniRider, compilado y revisado el 2 de enero de 2027. Se descarga desde `releases/download/v1.5.4/omnidrop-pi-rider.apk`. OmniDrop y OmniStore llevan la misma versión y la misma firma.

| Dato | Resultado |
|---|---|
| Release | Etiqueta `v1.5.4`. 1.295.722 bytes |
| Paquete | `com.omnidrop.pi.rider`, OmniRider v1.5.4, versionCode 18 |
| Tipo de build | Release, sin modo depuración (`debuggable=false`) |
| Firma | Válida, esquema v2, certificado `CN=OmniDrop GPS, O=OmniDrop, C=AR` |
| SHA-256 del certificado | `caffe790d9d894d41c4993cae86c760c0e4c44489db7a0ff312c04071497ecd8` |
| SHA-256 del archivo | `039ad0631306879a86fdd6c3a1caaee2c421cbceb4f25f17fc6b66ce7ebcd404` (`rider-companion/dist/omnidrop-pi-rider.apk`) |
| Servidor | `https://omnidrop-git-testnet-taro-36e3.vercel.app`, única dirección de OmniDrop dentro del APK |

Esto acredita el binario. No acredita su comportamiento en un teléfono.

### H08 y H09 — Pruebas físicas pendientes con los 3 dispositivos

- [ ] Instalar ese APK en los teléfonos de prueba. Quien tenga una versión Debug debe desinstalarla y volver a vincular el celular.
- [ ] Probar la instalación, actualización, reactivación y revocación al cambiar de teléfono. Verificar que el equipo anterior pierda acceso.
- [ ] Ensayar inicio, pausa, reanudación, cinco minutos finales, vencimiento con reparto activo y fin de turno. Verificar que dejen de publicarse posiciones fuera de turno.
- [ ] Android físico y Xiaomi/HyperOS con pantalla apagada, ahorro de batería, reinicio, permisos denegados, GPS apagado, pérdida y recuperación de internet. Verificar que una posición vieja no aparezca como actual.
- [ ] Medir retraso de alarma, volumen, segundo pedido y apagado al aceptar, pausar o perder la oferta. El botón "Probar alarma" es solo una parte del ensayo.

## 4. Cambios posteriores a la auditoría de preentrega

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
| H-HOR-02 · Cancelación segura | `8cf2a72` | Confirmación de la cancelación en Pi antes de eliminar borradores, errores 503 recuperables y conservación de pagos aprobados o firmados. |
| Altas Testnet | `fcfc05b`, `05ef829` | Registro e ingreso de Comercio y Rider con cuenta Pi, validados en servidor. Sin aprobación no hay acceso. |
| NAV-1 y NAV-2 | `09c3194` | Historial único de navegación, botón Volver y protección del Atrás de Android en Rider. |
| Cabecera compacta | `d16fb5a` | Una sola fila en Cliente, Comercio y Rider. Idioma y moneda pasan al perfil o a la cuenta. |
| Idioma, NAV-3 y NAV-4 | `1545de5` | Selector de idioma en Cliente, pregunta en la primera visita y Atrás en Cliente y Comercio con aviso de cambios sin guardar. |
| Altas, desglose y accesos | `d1553b2` | Aprobación de operadores en `/admin`, reparto contable por pedido, separación de Demo Local y Piloto Testnet, y demo aislada del piloto. |
| Revocación, historial y guía | `4f284be` | Revocación de accesos desde `/admin`, 20 lugares de rider, historial de pedidos por páginas, secciones nuevas de `/admin` en 51 idiomas y guía para evaluadores en la bienvenida. |
| Altas en 51 idiomas y video | `7288aff` | Solicitudes, aprobaciones, bajas y fichas de `/admin` en los 51 idiomas, enlaces de la documentación corregidos y video de presentación rehecho en borrador. |
| Idiomas, Atrás y primera visita | Posterior a `7288aff` | Resto de `/admin` en los 51 idiomas, textos fijos en español o inglés pasados al catálogo, Atrás en las ventanas que faltaban y bienvenida en el idioma del teléfono. |

### Trazabilidad de hallazgos

| Hallazgo | Tratamiento | Riesgo o comprobación restante |
|---|---|---|
| H01 · Pago sin pedido creado | A conserva `paymentId` y `txid` y evita el éxito local si faltan órdenes | Ensayar pedidos múltiples, creación parcial y recuperación sin volver a pagar. |
| H02 · Cancelación sin confirmar | A corrigió la cancelación de operaciones anteriores. `8cf2a72` extendió la confirmación al camino de HOR-E | Variante de HOR-E corregida y verificada en código (H-HOR-02). Ver sección 6. |
| H03 · Colisión de 1 ms | B corrigió revocación y emisión posterior | Mantener reloj fijo en R10. |
| H04 · Reembolso no registrado | A registra advertencia y conciliación pendiente en el evento | Un asiento no prueba devolución en la blockchain. |
| H05 · PIN y QR incompletos | B permite volver a solicitarlos y recuperación manual | Probar 401, 403, 429, respuesta parcial y recuperación. |
| H06 · Inicio de sync agotado | B reactiva al volver a estar visible o en línea y presenta reintento | Ensayar sesión tardía y desconexión prolongada en Pi Browser. |
| H07 · Cierre global incompleto | B distingue cierre local y confirmación en otros dispositivos | Probar fallo de revocación remota. |
| H08 · Turnos | F6.2 y R8 implementados | Pruebas físicas y de continuidad del reparto. |
| H09 · GPS y alarma | OmniDrop para Android v1.5.4 compilado y revisado (sección 3) | Comportamiento real en segundo plano con los 3 dispositivos. |
| H10 · Presentación de Mainnet bloqueado | C mejora el acceso al piloto y el manejo de errores. `d1553b2` separa Demo Local y Piloto Testnet en la bienvenida | Sigue bloqueado el flujo comercial Mainnet. |
| H11 · Documentación legal, apartado 2.5 | C publicó textos para Testnet | Revisar condiciones para fondos reales y la atención del canal de soporte. |
| H12 · Controles y recorrido, apartados 2.2 y 2.6 | D mejoró mapa y guía | El cartel se eliminó deliberadamente en `faf2eff`. Adaptar demo y capturas. |
| H-HOR-01 · Lectura desconocida | HOR-1 devuelve un error recuperable en vez de cotizar por defecto tras un fallo de lectura | Mantener distinción entre error y ausencia legítima de horarios. |
| H-HOR-02 · Cierre entre cotización y pago | HOR-E revalida antes de aprobar. `8cf2a72` confirma la cancelación en Pi antes de eliminar borradores | **Corregido y verificado en código**, con Pi y Supabase simulados. Resta ensayarlo en Pi Testnet. La lectura comercial y el llamado a Pi no son atómicos. |
| H-DEMO-01 · La demo podía escribir en el piloto | Encontrado y corregido en `d1553b2`. Con la cookie de una sesión Pi todavía abierta, un cambio hecho en la demo se guardaba en la configuración compartida con el rol de esa persona | **Corregido y verificado en navegador** con respuestas simuladas: 0 llamadas al piloto desde la demo. Revisar en `/admin` que la comisión y las tarifas del piloto sean las esperadas. |

H11 y H12 son identificadores de seguimiento para los apartados de experiencia de usuario y documentos de la auditoría original.

## 5. Horarios y cotización

### HOR-1

- `lib/omnidrop/store-availability.ts` resuelve disponibilidad, franjas semanales, cruce de medianoche, suspensión, cierre, pausa y confirmación por franja. Un comercio sin horario habilitado mantiene el modo manual y abre por defecto si nada lo bloquea. Desde este corte, fuera de la demo, un local piloto que no guardó horario sigue el horario estándar de `PILOT_STORE_HOURS` y abre sin confirmación. Lo que guarda el local tiene prioridad.
- El horario del piloto utiliza Buenos Aires, UTC−03. La expansión a otras zonas exige reglas por ciudad y pruebas de cambios estacionales.
- El comercio configura de lunes a domingo, puede copiar franjas, pausar y abrir fuera de hora durante un máximo de una hora o hasta la siguiente franja. El cierre programado no cancela pedidos ya aceptados.
- Los avisos son visuales dentro de la app. Se mide puntualidad con cinco minutos de tolerancia y se contemplan franjas omitidas. La métrica es privada e independiente de `$OMNI`.
- `app/api/shared-state/route.ts` procesa acciones por local. `storeSchedules`, `storeOpeningStates` y `storeOpeningMetrics` se almacenan en `merchant_operations` sin migración de tablas.
- El catálogo y el menú distinguen estados, y el cliente puede consultar productos sin comprar en un local indisponible. Se bloquean altas, incrementos, repetición y pago. Se conservan disminución, limpieza y retiro de los artículos del comercio.
- `lib/omnidrop/store-availability-server.ts` obtiene el estado compartido y `actorStatuses`. `lib/omnidrop/pricing.ts` y `app/api/quotes/route.ts` comprueban el carrito y limitan la vigencia al menor plazo entre la cotización y el próximo cierre. La creación directa aplicable en `app/api/orders/route.ts` se revalida sin incorporar un rechazo tardío a `complete`.

### HOR-E publicado

`app/api/pi/approve/route.ts` consulta el estado actual con `readStoreOperations` y evalúa cada local mediante `availabilityFor`, que usa `resolveStoreAvailability`. Comprueba una aprobación nueva y el reintento registrado mientras Pi no registre avance: aprobación, transacción, verificación o finalización. En el reintento se toman los locales de los borradores guardados.

| Escenario | Comportamiento previsto en el corte |
|---|---|
| Cerrado, alta demanda o suspensión posterior a la cotización | `422 store_paused` con identificación del local. No llamar a una aprobación nueva. |
| No se puede leer el estado | `503 availability_unavailable`. Permitir reintento sin cancelar por ese fallo. |
| Pi ya aprobó la operación | Respetar la recuperación idempotente. Evitar una segunda aprobación y una cancelación por cierre posterior. |
| Pago confirmado | Conservar `ignoreExpiry: true` de `app/api/pi/complete/route.ts` al recuperar el pedido. |
| Reintento registrado y todavía no aprobado por Pi | Revalidar. Si un local no acepta pedidos, cancelar en Pi y confirmar antes de modificar la fila. Ver sección 6. |

Las simulaciones de `scripts/simulations/r03-payments.mjs:441-659` incluyen cierres, alta demanda, suspensión, fallo de lectura con reintento, recuperación de pagos y los seis escenarios de H-HOR-02. En este corte R03 pasó con 34 comprobaciones, con Pi y Supabase simulados.

## 6. Riesgo corregido — Cancelación de HOR-E sin confirmación (H-HOR-02)

**Estado: corregido y verificado en código en `8cf2a72`.** Severidad original alta. Antes de la corrección, `blockedByStore` esperaba la llamada a `cancelPiPayment(paymentId)` sin validar su resultado y podía actualizar una fila registrada a `cancelled` con `drafts: null` aunque Pi no hubiera confirmado la cancelación.

**Impacto que se evita.** Ante fallo de red, respuesta incierta o cambio de estado concurrente, el servidor podía perder la información necesaria para recuperar una operación. Fue un riesgo observado en código, sin evidencia de pérdidas de fondos.

**Corrección implementada en `app/api/pi/approve/route.ts:158-232`**

1. Si el pago ya registra avance en Pi (aprobación, transacción, verificación o finalización), `blockedByStore` no lo cancela y conserva los borradores. Los demás rechazos de una aprobación nueva tampoco cancelan un pago con avance.
2. Ante fallo, timeout o respuesta ambigua de `cancelPiPayment`, `cancelForStore` vuelve a consultar Pi con `getPiPayment` y comprueba identificador y usuario. Si aparece una aprobación o firma concurrente, conserva la recuperación sin una segunda aprobación. Una consulta que no muestra un avance ya observado se considera incierta.
3. Si Pi no confirma la cancelación (identificador correcto, sin transacción y estado cancelado, según `cancellationConfirmed`), responde `503 store_cancel_unconfirmed` sin modificar la fila ni los borradores.
4. La fila registrada se actualiza con una única escritura condicional: `status = approved`, `order_status = pending` y `txid` nulo. Un error de Supabase o un conflicto sin filas afectadas responde `503 store_cancel_write_failed` y conserva los borradores. El reintento repara la escritura tras confirmar la cancelación en Pi, aunque el local haya reabierto.
5. Solo responde `422 store_paused`, con la identificación del local, después de confirmar la cancelación en Pi y, si la operación estaba registrada, guardarla.

**Pruebas.** `scripts/simulations/r03-payments.mjs` suma seis escenarios: cancelación rechazada con el pago abierto, cancelación y consulta no disponibles o contradictorias, timeout o identificador erróneo con aprobación o firma concurrente, fallo de escritura reparado en el reintento, `txid` concurrente y dos reintentos simultáneos de un carrito de dos locales con el segundo cerrado. R03 pasó con 34 comprobaciones. Corrieron con Pi y Supabase simulados: no acreditan el comportamiento de la API real de Pi.

**Riesgo residual.** La lectura comercial y el llamado a Pi no conforman una transacción atómica. Evaluar reservas temporales si el volumen o los requisitos del piloto lo exigen. Este cierre técnico no habilita fondos reales: R6 sigue activo y faltan la autenticación Mainnet, billeteras y liquidaciones, y las pruebas físicas con los 3 dispositivos (sección 9).

## 7. Operadores, desglose contable, historial y privacidad del seguimiento

### Altas de Comercio y Rider

1. La persona abre Comercio o Rider en el Piloto Testnet con su cuenta Pi, elige **Registrarme**, deja nombre, correo, teléfono/WhatsApp y ciudad, crea una clave de 8 caracteres o más con una mayúscula y un número, y acepta los Términos y su responsabilidad exclusiva. El titular de un comercio deja además el nombre de su local, la categoría y la dirección. `POST /api/operator-access` guarda la solicitud como pendiente, con la clave derivada mediante scrypt y la versión de los términos aceptada.
2. El comercio de un titular se crea en ese momento, **en revisión**. Su dueño entra enseguida con su clave y carga datos, puerta en el mapa, horarios, menú y una foto del local o de la habilitación. Los clientes no lo ven y la cuenta sigue comprando como Cliente. Un empleado o un rider esperan la aprobación.
3. El Propietario ve el aviso en el Tablero de `/admin` y abre **Actores → Solicitudes de Operadores (Comercios y Riders)**. Cada solicitud muestra nombre, usuario Pi, rol pedido, ciudad, correo, teléfono, fecha, términos aceptados y estado. La de un comercio propio muestra todo lo que cargó su dueño y qué le falta.
4. **Aprobar y publicar** pone el comercio en el catálogo con su propio nombre, sin elegir uno de los seis de muestra. Si todavía no marcó su puerta en el mapa, aparece solo cuando la marque. **Rechazar** acepta un motivo y también permite **Devolver para corregir**: al guardar los cambios, vuelve a revisión. Un empleado o un rider se vincula al comercio o al rider que elija el Propietario. `POST /api/admin/operator-requests` guarda `actorId` y actualiza `role` y `actor_id` en `omnidrop_users`.
5. Para quitar un acceso, el Propietario abre **Con acceso hoy**, toca **Revocar acceso** y confirma. La cuenta vuelve a `customer` sin `actor_id` y la solicitud queda en `revoked`. A un rider también se le corta el turno, se le desvincula el teléfono y se liberan los pedidos que no retiró. **Volver a dar acceso** lo restituye con la misma clave.

Controles de `app/api/admin/operator-requests/route.ts`:

- Solo responde en `pi_testnet` y a una sesión Pi con rol `admin`, leído de la base en cada llamada. Moderación, Soporte y la clave de demo reciben un rechazo.
- Nunca devuelve la clave, su hash ni su sal. Las respuestas salen de una lista cerrada de campos.
- No aprueba cuentas de administración, suspendidas o con otro rol operativo. Revocar quita solo el rol de Comercio o Rider. Cada rider del piloto admite una sola cuenta.
- Dos revisiones simultáneas no se pisan. Si falla la segunda escritura de una aprobación, la solicitud vuelve a su estado anterior. Revocar cierra primero la cuenta: si algo falla después, el acceso ya quedó cerrado.
- El servidor rechaza de inmediato a la cuenta revocada, porque lee su rol en cada llamada. La pantalla que tenía abierta se cierra en unos 30 segundos.

**Límites actuales**

- El piloto admite 20 riders (`RIDER_SLOTS` en `lib/omnidrop/data.ts`). Ningún rider ni comercio muestra insignia de KYC: OmniDrop no verifica identidades.
- El lugar de un rider queda reservado para quien lo usó, aunque se le revoque el acceso: sus pedidos y ganancias dependen de ese lugar.
- Una cuenta Pi tiene un solo rol. Al aprobarla deja de comprar como Cliente y al revocarla vuelve a serlo.
- Los pedidos que un rider ya retiró siguen a su nombre. `/admin` lo advierte antes de confirmar: conviene esperar la entrega.
- El teléfono de una cuenta revocada conserva la copia de los pedidos que ya había recibido.
- La aprobación y la revocación se probaron con Supabase simulado. Falta ensayarlas en Testnet con cuentas reales.

### Comercios propios

Las reglas están en `lib/omnidrop/own-stores.ts` y `lib/omnidrop/own-stores-server.ts`; la ruta de cada dueño es `/api/stores`. No hay tablas nuevas: todo se guarda en `omnidrop_shared_state`.

- El estado, el dueño y los datos del local los escribe solo el servidor. Un dueño cambia únicamente su comercio, y un equipo de `/admin` con una página vieja abierta no puede borrarle el menú.
- Un cliente recibe solo los comercios aprobados y con su puerta marcada: nombre, categoría, dirección, descripción, horarios y menú. El correo, el teléfono y la foto de respaldo no salen de ahí. La foto de respaldo la leen su dueño y el Propietario.
- La foto o logo del local y las de los productos sí son públicas. El teléfono las achica y las recorta cuadradas (en WebP o JPEG), el servidor comprueba que sean imágenes de verdad y guarda una por fila (`store_photo:<id>`, `/api/stores/photo`), aparte del estado compartido. La dirección de cada foto lleva una versión al azar: la de un local en revisión la conocen solo su dueño y el equipo. Las que un dueño tenía solo en su teléfono se suben solas al abrir su panel en ese teléfono.
- Arranca cerrado: recibe pedidos cuando su dueño lo abre o guarda sus horarios. El servidor cotiza desde su menú y su puerta.
- Si un comercio aprobado cambia de nombre, vuelve a revisión y deja de verse hasta la nueva aprobación. Si lo cambia mientras el equipo mira su ficha, la aprobación se frena y la ficha se actualiza.
- El piloto y Mainnet comparten la base, pero cada uno muestra y aprueba solo los suyos. En Mainnet se entra al panel sin clave, solo con la cuenta Pi que lo dio de alta, y R6 sigue bloqueando pedidos y pagos.
- Límites: hasta 80 productos por comercio, y no se envía ningún aviso automático por correo ni WhatsApp. Una foto cambiada después de la aprobación no vuelve a revisión: el equipo puede quitar la del local desde su ficha.

### Reporte de problemas de sonido o app

En Ayuda de Rider y de Comercio, y en la vista Mostrador, **Reportar problema de sonido o app** manda lo que la persona escribe y lo que su teléfono dice de sí mismo: modelo, versión de Android, versión de la app y estado de cada permiso. Se muestra antes de enviarlo. `/api/support` guarda quién lo manda según la sesión verificada, nunca según lo que llega, y descarta cualquier otro dato. En `/admin` → Tickets el equipo lo revisa, responde y cierra; la persona lee la respuesta en el mismo lugar.

- Solo en `pi_testnet`. Cinco reportes cada diez minutos y diez sin cerrar por cuenta. La bandeja no se abre con la sesión de las apps.
- Se guarda en `omnidrop_shared_state` (`support_ticket:<id>`). La tabla `omnidrop_support_tickets` del esquema no tiene columnas para la cuenta ni para los datos del teléfono: usarla exige cambiar la base.
- Los demás pedidos de Ayuda siguen guardados solo en el dispositivo que los crea.

### Desglose contable por pedido

En `/admin`, **Auditoría → Auditoría de pedidos (desglose)** muestra el reparto calculado por `lib/omnidrop/financials.ts` sobre los importes guardados con cada pedido: total pagado por el cliente, parte del comercio, parte del repartidor, comisión, subsidio de envío, comisión neta de OmniDrop, descuento y bono. Avisa si las partes no suman el total.

La conciliación con Pi muestra estado del pago, red, `paymentId`, `txid` e importe, y lo compara con todos los pedidos del mismo carrito. **Es información contable. No liquida, no retiene ni reparte fondos.** Un pago que nunca generó un pedido no aparece en ningún pedido: hay que buscarlo en `omnidrop_payments`.

La comisión neta es una sola en todo el panel: comisión menos bonos del rider (`netCommission` en `control-tower-view.tsx`). Un cambio de comisión muestra el valor anterior y el nuevo, pide confirmar y vale para los pedidos nuevos de todos los comercios. El servidor anota la cuenta que lo hizo, la fecha y los dos valores, y guarda los últimos 50 (`/api/shared-state`). Las tarifas de envío y el tipo de cambio siguen sin confirmación ni historial.

### Historial de pedidos por páginas

`GET /api/orders` acepta `limit` (de 1 a 150), `offset` y `before`, y devuelve `nextBefore` para pedir la página siguiente. Un valor inválido recibe `422 invalid_page`. Sin parámetros responde igual que antes: pedidos activos y de las últimas 24 horas, hasta 150.

- Cada rol recibe solo los pedidos que ya podía ver. En el historial, los pedidos terminados le llegan al rider sin nombre, teléfono ni dirección del cliente.
- **Cargar pedidos anteriores** trae el historial de a 50 en **Pagos y ganancias** del Rider y en la auditoría de pedidos de `/admin`. Aparece solo cuando hay sincronización con el servidor.
- Los totales del Tablero siguen sumando solo los pedidos que tiene el dispositivo.

### Demo Local y Piloto Testnet

La bienvenida se abre en el idioma del teléfono, o en el que la persona eligió antes, y lo deja cambiar arriba de todo. Presenta dos entradas separadas, a la vista en la primera pantalla. **Demo Local** es de acceso libre a Cliente, Comercio y Rider con saldo simulado. **Piloto Testnet** usa la cuenta Pi, y Comercio y Rider requieren un alta aprobada. Cada pantalla de acceso nombra su entorno y ofrece la puerta al otro. `/?demo=1` abre la demo directamente. En un build `pi_mainnet` se puede entrar con la cuenta Pi para explorar tiendas, carrito y mandados. Al pagar aparece un aviso con enlace al piloto y no se crea ningún pedido. Quien da de alta un comercio abre ahí mismo su panel, y el Propietario revisa las altas en `/admin`. Rider se recorre en la demo. R6 sigue bloqueando pedidos y pagos en el servidor.

Debajo de las dos entradas hay una guía para evaluadores en el idioma activo: tres pasos que recorren Cliente, Comercio, Rider y Admin. Cada pantalla de acceso de la demo repite su parte. Los nombres de los botones salen del mismo catálogo que los botones (`components/omnidrop/evaluator-guide.tsx`). La demo ya no vuelve a preguntar el idioma. La pregunta aparte (`components/omnidrop/language-welcome.tsx`) queda para quien entra directo con su cuenta Pi.

### Acceso por rol y por código

`app/merchant/page.tsx` y `app/rider/page.tsx` inicializan `OmnidropApp` en su rol correspondiente. Las rutas facilitan la navegación. La autorización reside en la identidad y las comprobaciones del servidor.

- En `components/omnidrop/merchant-view.tsx:651-662`, cuando existe `lockedStoreId` se fija el local vinculado. El selector libre requiere demostración sin local fijado.
- Fuera de la demo y sin local fijado, `StoreCodeAccess` pide el código del local. El mapeo se evalúa en el navegador y `sessionStorage` recuerda la selección de esa pestaña hasta cambiar o cerrar el local. No se reproducen códigos en este documento.
- El código comercial no es el PIN de retiro ni el de entrega. Tampoco concede autoridad al Rider. Validar que el servidor deniegue operaciones de terceros incluso con una selección local alterada.
- **Pendiente antes de producción.** Los operadores del piloto ya ingresan con un alta validada en servidor. Si además el código tiene que acreditar acceso, reemplazar la validación cliente por un mecanismo de servidor revocable, con límites de intentos, auditoría y vinculación de identidad. Revisar la limpieza de la selección al cambiar de usuario.

### Seguimiento desde el retiro

En `app/api/rider-location/route.ts:144-155`, la lectura del cliente selecciona pedidos de su UID, en estado `ready`, con `picked_up = true` y rider asignado. Queda privado el trayecto del repartidor al comercio. La tarjeta `components/omnidrop/order-card.tsx` anuncia que el pedido se retiró. Se actualizaron los catálogos de idioma correspondientes.

- [ ] Comprobar antes de la asignación, en camino al comercio, después del PIN de retiro, tras entregar y al cancelar.
- [ ] Probar otra cuenta, varios pedidos del mismo repartidor y un cambio de asignación. Confirmar que se borre de la vista la última posición al perder la autorización.
- [ ] Verificar red, caché, actualización de mapa y textos en dispositivos reales. La restricción de lectura del cliente es independiente de la captura GPS durante el turno.

## 8. Internacionalización y experiencia móvil

- **51 catálogos.** Las 46 incorporaciones se suman a cinco idiomas originales. En este corte hay 2.136 claves por catálogo, 108.936 entradas y cero faltantes estructurales. `b7f03aa` sumó 321 y quitó 40; `1fe8126` sumó 10 y `06fd0fa` sumó 14, `9d857eb` sumó 5 y quitó 1, y este corte suma 8 y quita 2. Distingue chino simplificado y tradicional. Árabe, hebreo, persa y urdu activan RTL en el documento. El selector conserva las filas alineadas a la izquierda.
- **Traducciones corregidas.** `4f284be` corrigió 689 textos traducidos automáticamente en 50 idiomas: importes, auditoría de pedidos y botones que nombra la guía. `7288aff` corrigió otros 317 de altas, documentos, vehículos y contacto. En `b7f03aa` cambiaron 4.516 entradas anteriores, la mayoría de `/admin`; las demás, de la bienvenida, los accesos y las pantallas del Rider. La traducción se hizo con IA, con controles automáticos y lectura parcial. Falta la revisión de hablantes nativos.
- **Cobertura.** Todo `/admin`, los horarios, el alta de operadores y el acceso por código salen del catálogo. `scripts/test-i18n.mjs` rechaza textos fijos y condiciones del tipo `lang === "es"` en los componentes.
- **Cobertura pendiente.** Siguen solo en español e inglés el contrato de adhesión y las páginas legales, a la espera de revisión legal. El aviso de WhatsApp del rider al cliente sale en español y la línea de la pantalla de carga, en inglés. Los registros de demo guardados antes conservan su texto. Fuera de `/admin` quedan traducciones viejas con la palabra equivocada: unas 370 usan «pedido» como orden o secuencia, y hay otras sin contar, como «ticket» o «propina». No declarar cobertura integral a partir del número de claves.
- **Atrás.** El Atrás del teléfono y el botón Volver usan un solo historial (`lib/omnidrop/navigation-stack.ts`). `b7f03aa` sumó los menús de la cabecera (cuenta, demo e idioma), el idioma de la cuenta de Comercio, la confirmación para quitar un producto, el formulario de ayuda, y el ingreso y el alta de operadores con su contrato. Siguen protegidos el carrito, el pago Pi en curso y los cambios sin guardar de Comercio. Los filtros, acordeones y períodos no agregan pasos. La navegación interna de `/admin` todavía no responde al Atrás.
- **Ancho de 360 px.** Se corrigieron desbordes en la fila superior de Comercio, en la cabecera con sesión Testnet y en `/admin`. El recorrido de la guía y todas las secciones de `/admin` entran en 360 px en los 51 idiomas. En los idiomas que se leen de derecha a izquierda, teléfonos, usuarios y pólizas conservan su orden.
- **Carrito.** Una zona desplazable reúne dirección, productos, precio garantizado, desglose y modalidad. Total y acciones permanecen fijos. El checkpoint móvil registró 342, 407 y 591 px útiles para pantallas de 320×568, 360×640 y 390×844. Repetir con teclado virtual, áreas seguras, textos largos y RTL en Pi Browser.
- **Jurado.** El guion, los textos y las escenas del video se rehicieron con la app de `7288aff`. Hay un borrador vertical de 2:40 con voz provisoria. Faltan las grabaciones de los 3 teléfonos y la voz definitiva. El video del 21 de diciembre muestra pantallas que ya cambiaron. El material está en `demo-video/`, fuera del repositorio.

## 9. Condiciones pendientes para operar con Pi real

| Prioridad | Riesgo | Evidencia para cerrarlo |
|---|---|---|
| P0 | Cancelación incierta y duplicados | H-HOR-02 corregido y verificado en código en `8cf2a72` con Pi y Supabase simulados (sección 6). Falta el ensayo en Pi Testnet y la conciliación documentada. |
| P0 | Autenticación Mainnet | Mainnet usa el login propio, solo para explorar. Falta probarlo en Pi Browser y retirar la ruta heredada App Studio. Verificar UID, roles, sesión y revocación. |
| P0 | Separación de entornos | Dos registros Pi, URLs distintas, secretos y datos aislados. Mantener `mainnet_blocked` y `payments_disabled` durante la preparación. |
| P0 | Control de acceso | Validar UID de fundador y permisos de servidor. No depender de `PI_ADMIN_UID`, rutas directas o códigos locales. Ensayar en Testnet, desde `/admin` y con cuentas reales, una aprobación, un rechazo y una revocación. |
| P0 | Recepción, liquidación y devoluciones | Multisig entrante aprobada, mecanismo de salida autorizado, conciliación U2A/A2U, fondos de terceros y devoluciones ensayadas. |
| P0 | Protección de datos y continuidad | RLS, permisos RPC y APIs, recuperación probada, registros sin secretos y ámbito de GPS verificado. |
| P1 | APK y GPS | Binario v1.5.4 revisado (sección 3). Faltan los ensayos físicos de H08 y H09 con los 3 dispositivos. |
| P1 | Listing y condiciones comerciales | KYC, marca, reglas de Pi, puntos promocionales, referencias fiat, enlaces externos, datos mínimos, políticas actualizadas y soporte operativo. |
| P1 | Calidad y alcance | Pruebas completas, lint independiente, revisión de idiomas y alcance geográfico, material actualizado. |

## 10. Evidencia y próxima validación

Resultados acreditados en este corte:

- TypeScript: 0 errores.
- Reglas críticas: 8/8.
- Simulaciones: 24/24 suites, 528 comprobaciones (34 en R03 Payments, 20 en mandados, puntos del mapa y app Android, 16 en horarios estándar y permisos del pedido, 24 en la aprobación y revocación de operadores, 9 en el historial por páginas, 24 en la vinculación de la app Android).
- i18n: 14/14 pruebas; 51 idiomas, 2.136 claves y 0 errores.
- Cabecera compacta: 14/14 pruebas.
- Build de producción: exitoso, 10/10 páginas generadas.
- Navegador, en modo demo y a 360 px: todas las secciones de `/admin` en los 51 idiomas, sin desbordes ni textos en otro idioma. Lectura visual completa en árabe.
- Navegador, con el Atrás real de Edge: compra, comercio, rider, mandado, cabecera, alta y páginas en modo demo; pago en curso en un build `pi_testnet` con Pi simulado.
- Navegador, sobre `4f284be` y con respuestas simuladas: aprobación, rechazo, revocación, errores, desglose e historial en un build `pi_testnet`, y R6 en un build `pi_mainnet`.
- Guía para evaluadores: recorrido completo en los 51 idiomas a 360 px de ancho, con 25 toques en cada uno.

Las pruebas corrieron con Pi y Supabase simulados. No acreditan el comportamiento de la API real de Pi, el estado del deploy ni las pruebas de la cuenta. Las cifras de cortes anteriores, como las 338 comprobaciones de `8cf2a72` o las 434 de `d1553b2`, son históricas.

**R6 (`mainnet_blocked`) sigue activo** hasta ejecutar el bloque de Mainnet y completar las pruebas físicas con los 3 dispositivos.

Antes de promover, ejecutar la batería de la [sección 12 del checklist](CHECKLIST_MAINNET.md), registrar la revisión exacta y completar la matriz física y financiera. No cerrar riesgos pendientes solo por obtener un build exitoso.

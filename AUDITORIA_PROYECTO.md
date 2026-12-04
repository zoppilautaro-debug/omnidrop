# OmniDrop π — Auditoría integral del proyecto

**Corte:** commit `62ffbf2` (03/12/2026), rama `main`.
**Alcance:** todo el código. Solo se leyó, no se tocó nada.
- Servidor: `app/api/*`, `supabase/schema.sql`.
- Web: componentes, contexts y `lib/omnidrop/`.
- App Android `rider-companion/`.
- Release publicado en GitHub.

**Cómo se hizo:**
- Dos auditorías independientes (`senior-opus`): servidor, y web + app Android.
- Verificación propia de los críticos en el código.
- Comparación byte a byte del APK publicado.

**Estado:** este es el documento de auditoría vigente.
- `00_AUDITORIA_CODIGO.md` y `OMNIDROP_PASO_01_BASELINE.md` quedan como históricos.
- El plan de arreglos está en `OMNIDROP_MASTERPLAN_CONTINUIDAD.md`, sección "Plan de Remediación".

**Cómo leer los hallazgos:**
- **CONFIRMADO:** se siguió el camino exacto en el código.
- **PROBABLE:** depende del dispositivo, de Pi Browser o de las variables del deploy; falta confirmarlo en vivo.
- Nada de esto se probó todavía en un celular real, salvo lo que reportó el fundador.

**Actualización 04/12/2026 (sin reauditar el repositorio):**
- Los hallazgos marcados ✅ se cerraron en la remediación R1–R11 (`5e662b4` … `35eac83`). El detalle está en `OMNIDROP_MASTERPLAN_CONTINUIDAD.md`.
- Después vinieron F6.1 (onboarding del rider, `ca16cc3`), la línea GPS (Bloques 1, 2a, 3 y 4, APK v1.2.0), F6.2 (cierre automático del turno, `75c351b`), la alerta de pedidos nuevos (APK v1.2.1, `e3a931c`) y el APK v1.2.2 (subida de volumen de la alarma y sonido desbloqueado en Comercio).
- Lo que no tiene ✅ sigue abierto o sin confirmar. Las marcas se basan en los registros de cada bloque, no en una nueva revisión completa.

---

## 1. Estado real por módulo

| Módulo | % | Funciona | Falla o falta |
|---|---|---|---|
| Sesión Pi (login propio Testnet) | 90 % | Pi.authenticate → `/api/session` (verifica con Pi), cookie con respaldo Bearer; roles leídos del servidor | La copia Bearer no se invalida al cerrar sesión (dura 12 h) |
| Cliente | 80 % | Catálogo, carrito, cotización del servidor, pago real con Pi y mapa en vivo del rider | Doble toque en pagar puede abrir dos pagos; el servidor le cree "envío gratis" (C1) |
| Comercio | 75 % | Pedidos sincronizados, código de retiro, bocina, catálogo compartido | Cualquier comercio puede pisar datos de todos los locales (C5); recibe pedidos sin pagar vía mandado falso (C3) |
| Rider web | 70 % | Turnos inteligentes, custodia con PIN/QR en el servidor, estado de la app compañera | "Reactivar" no funciona en Pi Browser (B1); "Iniciar turno" se puede disparar dos veces; el enlace `omnidrop-rider://` puede romper la página |
| Admin `/admin` | 75 % | Roles Propietario / Moderador / Soporte aplicados en el servidor | Abrir documentos (blob/`window.open`) probablemente falla en Pi Browser |
| Pagos Pi (6B) | 65 % | approve/complete, precio del servidor, recuperación de pagos incompletos | Precio manipulable (C1), pedido pagado rellenable (C2), errores temporales dejan pagos "missing" (M2), carrera de doble aprobación (M3) |
| Custodia y evidencias | 80 % | PINs con hash, intentos limitados por RPC, códigos recuperables | El bono de puntualidad no tiene tope (C4) |
| GPS en vivo | 70 % | El rider manda posición; el cliente ve solo al rider de su pedido listo | Un cliente puede forzar ver a cualquier rider (C7); el turno nunca vence |
| App compañera Android | 70 % | Servicio nativo START_STICKY, turno desde el servidor, asistente de 4 permisos, verificación de credencial | Sin reinicio tras apagar el celular; HyperOS puede matarla; sin versión visible; `allowBackup` activo |
| Base de datos | 85 % | `schema.sql` completo e idempotente; todas las columnas usadas existen en el archivo | Faltan correr en producción las columnas de 7C/7D (sección 4); `/api/health` no revisa columnas |

---

## 2. Fallos reportados en el Xiaomi 14T (Pi Browser)

### B1. "¿Borraste la app? Reactivar" descarga el APK varias veces y no muestra la credencial — ✅ resuelto en R1 (`5e662b4`)
**Causa más probable (PROBABLE, confianza alta):**
- El botón usa `window.confirm` (`components/omnidrop/rider-view.tsx`, tarjeta del Bloque 7E-1).
- La vista web de Pi Browser no muestra diálogos JavaScript: `confirm` devuelve "cancelar" al instante y la credencial nueva nunca se pide.
- Es el único `confirm` de toda la web. En la app compañera sí funciona, porque Capacitor muestra los diálogos.

**Las descargas (CONFIRMADO que no son automáticas):**
- Ningún temporizador ni efecto abre el APK. Las descargas salen de los 3 enlaces con `target="_blank"`.
- "Descargar / reinstalar" está pegado a "Reactivar", con el mismo estilo de letra chica subrayada.
- Como "Reactivar" no hace nada, el rider vuelve a tocar y cae en el enlace de descarga.

**Agravante (PROBABLE):**
- La credencial nueva vive solo en la memoria de la pantalla.
- Si Pi Browser recarga la página al volver de la descarga, se pierde. El celular anterior, en cambio, ya quedó revocado.

### B2. El APK del Release mostró la pantalla vieja en lugar del asistente de 4 permisos — ✅ resuelto en R2 (`281dd15`) y versiones siguientes del APK
**El Release está bien (CONFIRMADO):**
- `v1.0.0-rider` es público y no es pre-release.
- Su archivo `omnidrop-pi-rider.apk` (SHA-256 `b5a0bc3b754d…46cfc`, 5 105 101 bytes) es idéntico al APK compilado en el Bloque 7D y contiene el asistente "Prepará el celular para trabajar".

**Causas posibles:**
1. **Descarga anterior al reemplazo.** El Release se publicó a las 11:03 (hora de Argentina) con el APK del 7C, y el archivo se reemplazó a las 12:35. Una descarga anterior instaló el 7C, que se reconoce por su botón "▶ Iniciar turno (GPS en segundo plano)".
2. **Comportamiento normal del 7D.** El asistente aparece recién después de guardar una credencial válida. Antes se ve el formulario de vinculación, que se parece a la pantalla vieja.

**Problema de fondo (CONFIRMADO):**
- Todos los APK salen con `versionCode` 1 y sin versión visible, así que no hay forma de saber cuál está instalado.

### B3. Columnas SQL que faltan en producción — ✅ detección resuelta en R6 (`164ad8c`, tarjeta "Estado de la base de datos" en `/admin`); correr el SQL sigue a cargo del fundador
- No se pudo consultar la base de producción: el chequeo `/api/health/supabase` exige la clave de sincronización y no se usó.
- Todas las columnas que usa el código existen en `supabase/schema.sql`. Lo que falta es correr lo nuevo en Supabase (sección 4).
- **Qué falla sin el SQL de 7C:** vincular, el poll de la app y su envío de GPS responden `503 schema_update_required`. El resto de OmniDrop no se afecta.
- **Qué falla sin el SQL de 7D:** el poll de la app, el aviso de turno de Pi Browser y la señal de vida.

---

## 3. Hallazgos

### Críticos (dinero, datos o acceso)
| # | Dónde | Defecto | Escenario | Arreglo |
|---|---|---|---|---|
| C1 | `app/api/orders/order-rules.ts:184`, `lib/omnidrop/pricing.ts:276` | En pagos reales, "envío gratis" lo decide el celular del cliente | El cliente manda `freeDelivery:true`, paga menos y la plataforma pone el envío del rider | Ignorar el cupón del cliente salvo que el servidor lo verifique (CONFIRMADO) ✅ **Resuelto en R3 (`6f4be58`).** |
| C2 | `app/api/orders/route.ts:252-268`, `app/api/pi/approve/route.ts:139-159` | Un id de pedido con pago completado se puede "rellenar" con cualquier contenido | Pago con dos pedidos del mismo local: el segundo queda "missing" y el cliente lo crea a mano con otro local, otros productos y otro total | Solo `/api/pi/complete` crea pedidos pagados; no permitir dos pedidos del mismo local en un pago (CONFIRMADO) ✅ **Resuelto en R3 (`6f4be58`).** |
| C3 | `app/api/orders/route.ts:252`, `order-rules.ts:78` | Marcar el pedido como mandado (`isCourier`) saltea el cobro obligatorio | Pedido de un local real marcado como mandado: llega al comercio y a los riders sin pagar | Mandado = solo el local de mandados, sin productos y con cotización (CONFIRMADO) ✅ **Resuelto en R4 (`46e48ce`).** |
| C4 | `app/api/orders/route.ts:102-117`, `app/api/orders/custody/route.ts:160` | Los campos de dinero (reparto, tarifa del rider, comisión) se pueden cambiar después de creado el pedido; el bono no tiene tope | Un rider edita su parte a 1000 π y queda como obligación en el registro; un mandado con total enorme cancelado genera un reintegro enorme de Test-Pi | Congelar los campos de dinero al crear, poner tope al bono y exigir cotización a los mandados (CONFIRMADO) ✅ **Resuelto en R4 (`46e48ce`).** |
| C5 | `app/api/shared-state/route.ts:109-118` | Un comercio puede reescribir secciones enteras de todos los locales | Se autoaprueba una promo de envío gratis o un destacado; cierra o vacía otros locales | Guardar por local (solo el propio) y sacar los campos de aprobación a quien no es admin (CONFIRMADO) ✅ **Resuelto en R5 (`82f85b7`).** |
| C6 | `app/api/orders/shared.ts:47-49` | La clave de demo da acceso total en cualquier entorno si `OMNIDROP_SYNC_TOKEN` está cargada y no se apagó con `OMNIDROP_DEMO_SYNC=off` | Quien tenga la clave lee todos los códigos, cambia el tipo de cambio Pi (precio real) y saltea el cobro | Permitir la clave de demo solo en `demo_local` (código CONFIRMADO; variables del deploy sin verificar) ✅ **Resuelto en R6 (`164ad8c`).** |
| C7 | `app/api/orders/route.ts:110-138`, `app/api/rider-location/route.ts:95-105` | Un cliente puede marcar su propio pedido como "listo" y asignado a cualquier rider | Así ve en vivo el GPS de ese rider | Solo el propio rider puede reclamar; el cliente no puede avanzar el estado (CONFIRMADO) ✅ **Resuelto en R4 (`46e48ce`).** |

### Medios
- **M1.** Los cambios de estado no miran el rol: el cliente puede pasar su pedido a "listo" y el rider puede cancelar uno que lleva, lo que dispara el reintegro. *Fix:* tabla de qué rol puede hacer cada cambio de estado. (CONFIRMADO) ✅ **Resuelto en R4 (`46e48ce`).**
- **M2.** En `/api/pi/complete`, un error temporal deja el pago "missing" para siempre y el error al guardar se ignora. Alimenta C2. *Fix:* reintentar mientras queden pedidos por crear y revisar los errores. (CONFIRMADO) ✅ **Resuelto en R3 (`6f4be58`).**
- **M3.** Dos pagos sobre la misma cotización se pueden aprobar a la vez (carrera). Además, un pago marcado "cancelado" en la base no se cancela en Pi. *Fix:* índice único por cotización activa. (CONFIRMADO) ✅ **Resuelto en R3 (`6f4be58`).**
- **M4.** El cobro obligatorio solo existe en Testnet: un deploy Mainnet aceptaría pedidos sin pagar. *Fix:* cobrar siempre fuera de `demo_local`. (CONFIRMADO) ✅ **Resuelto en R6 (`164ad8c`).**
- **M5.** Los riders reciben teléfono y dirección de todos los pedidos listos antes de tomarlos. Además el límite de la lista se aplica antes de filtrar, y un rider puede perder sus propios pedidos. *Fix:* mostrar solo un resumen antes de tomar el pedido y filtrar en la base. (CONFIRMADO) ✅ **Resuelto en R7 (`247728a`).**
- **M6.** No hay límites de frecuencia en `/api/quotes`, `/api/session` ni `/api/pi/approve`. (PROBABLE) ✅ **Resuelto en R10 (`ce5153d`).**
- **M7.** Marcar una cotización como usada no es atómico, así que puede reutilizarse en una carrera. (CONFIRMADO) ✅ **Resuelto en R3 (`6f4be58`).**
- **M8.** El turno del rider nunca vence: si se cierra Pi Browser en turno, la app manda GPS para siempre. Además, "app activa" cuenta solo la señal de vida, no que el GPS ande. (CONFIRMADO) ✅ **Resuelto en R8 (`9ae85d8`); además F6.2 (`75c351b`) cierra solo el turno agendado al vencer.**
- **M9.** `startWithCompanion` (`rider-view.tsx`): ✅ **Resuelto en R1 (`5e662b4`).**
  - el botón no se bloquea mientras busca la app, y un doble toque inicia dos búsquedas (CONFIRMADO);
  - `window.location.href = "omnidrop-rider://start"` puede reemplazar la página por un error si Pi Browser no reconoce el enlace (PROBABLE).
- **M10.** Si `/api/pi/complete` falla por red, el cliente queda hasta 10 minutos esperando con el pago ya firmado. *Fix:* reintentar desde el cliente. (PROBABLE) ✅ **Resuelto en R9 (`d72f545`).**
- **M11.** App compañera: ✅ **Resuelto en R2 (`281dd15`)**; lo de HyperOS queda mitigado (paso "Inicio automático" en R2, bloqueo de suspensión en turno en v1.2.0) pero sigue a verificar en el celular.
  - no vuelve sola después de reiniciar el celular (CONFIRMADO);
  - HyperOS puede matarla aunque la batería figure "sin restricciones" (PROBABLE);
  - si fallara guardar la credencial, el servicio se cierra antes de mostrar su notificación y Android cierra la app (PROBABLE).

### Menores
- Doble toque en "Pagar" antes de que vuelva la cotización (`cart-sheet.tsx`). ✅ **Resuelto en R9 (`d72f545`).**
- La bocina puede sonar al abrir la página por pedidos viejos (`sound.ts`). ✅ **Resuelto en R11 (`35eac83`).**
- Las notificaciones de pedidos nuevos salen también fuera de turno (`RiderTrackingService.java`). ✅ **Resuelto en R2 (`281dd15`).**
- `allowBackup="true"` permite respaldar la credencial del celular (`AndroidManifest.xml`). ✅ **Resuelto en R2 (`281dd15`).**
- Hay una rama sin uso en el permiso de ubicación (`LocationSettingsPlugin.java:82`).
- En `/api/rider-device/status`, para el admin "vinculado" se lee de su propia cuenta y no de la del rider consultado. ✅ **Resuelto en R8 (`9ae85d8`).**
- El rider puede etiquetar su ubicación con cualquier `orderId`. ✅ **Resuelto en R7 (`247728a`).**
- `GET /api/shared-state` muestra a cualquier rol la tesorería, las suspensiones y los datos de publicidad. ✅ **Resuelto en R5 (`82f85b7`).**
- No se valida que la red del pago sea "Pi Testnet". ✅ **Resuelto en R9 (`d72f545`).**
- Los pagos abandonados guardan códigos de custodia en claro indefinidamente. ✅ **Resuelto en R9 (`d72f545`).**
- Si Pi no responde, `/api/pi/approve` cancela el pago nuevo del usuario. ✅ **Resuelto en R9 (`d72f545`).**
- Valores fuera de rango (`prepTimeMinutes` con decimales, totales enormes) causan un 502. ✅ **Resuelto en R11 (`35eac83`).**
- El celular elige la comisión dentro de 1 punto de margen. ✅ **Resuelto en R3 (`6f4be58`).**
- `/api/health/supabase` es inaccesible si la clave de demo se apaga. ✅ **Resuelto en R6 (`164ad8c`).**
- Abrir documentos en `/admin` probablemente no funciona en Pi Browser. ✅ **Resuelto en R11 (`35eac83`).**

---

## 4. SQL pendiente en Supabase (SQL Editor)

**Opción recomendada:** pegar y ejecutar **todo** `supabase/schema.sql`.
- Es idempotente: todo usa `if not exists` o `create or replace`, y los triggers se recrean con `drop … if exists`.
- Deja la base al día con todos los bloques, incluidos los pagos 6B.

**Mínimo si solo falta lo de la app compañera (Bloques 7C y 7D):**
```sql
alter table public.omnidrop_users add column if not exists rider_device_id text;
alter table public.omnidrop_users add column if not exists rider_device_linked_at timestamptz;
alter table public.omnidrop_users add column if not exists rider_shift jsonb;
alter table public.omnidrop_users add column if not exists rider_device_seen_at timestamptz;
```

**Cómo confirmarlo** (en el mismo SQL Editor, solo lectura):
```sql
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'omnidrop_users'
  and column_name in ('rider_device_id','rider_device_linked_at','rider_shift','rider_device_seen_at');
-- deben salir 4 filas
select to_regclass('public.omnidrop_payments') is not null as pagos_6b_ok;
```

---

## 5. Deuda técnica
- **Verificación:**
  - No hay ESLint ni pruebas de pantalla: solo TypeScript, 7 pruebas críticas y simulaciones del servidor que viven fuera del repositorio.
  - Las simulaciones de servidor (pagos, custodia, app compañera) deberían pasar a `scripts/` para repetirse en cada bloque. ✅ **Resuelto en R11 (`35eac83`).**
  - `/api/health` revisa tablas pero no columnas. ✅ **Resuelto en R6 (`164ad8c`).**
- **App compañera:**
  - La librería `@capacitor-community/background-geolocation` quedó instalada sin uso y obliga al parche manual del README.
  - Todos los APK salen con `versionCode` 1 y no hay número de versión visible. ✅ **Resuelto en R2 (`281dd15`).** Hoy: v1.2.2, versionCode 5.
- **Textos:** los de Rider y los de la app compañera están escritos directo en las pantallas, fuera de `lib/i18n.tsx`.
- **Archivos grandes:** `rider-view.tsx` (~3 000 líneas) y `control-tower-view.tsx` (~5 000) dificultan los cambios acotados.
- **Datos locales:** el turno del rider y sus métricas viven en el navegador; el servidor solo conoce el turno desde el Bloque 7D.
- **Reparto en 3 bandas:** sigue siendo un cálculo informativo. No hay liquidación, escrow ni reparto real a comercio y rider.

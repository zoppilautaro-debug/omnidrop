# OmniDrop π — Checklist de preparación y transición a Pi Mainnet

**Base técnica:** `1fe8126`, más el horario estándar del piloto, los reintentos de configuración y los permisos del pedido · **Fecha de referencia:** 24 de diciembre de 2026  
**Estado:** preparación documental. El piloto funciona en Testnet. Los pedidos y cobros Mainnet siguen bloqueados. No hay autorización para mover Pi real.

> **R6 (`mainnet_blocked`) sigue activo.** No se levanta hasta ejecutar el bloque de Mainnet y completar las pruebas físicas con los 3 dispositivos.

Este checklist acompaña a [la auditoría actualizada](AUDITORIA_ACTUALIZADA.md) y al [plan maestro](MASTER_PLAN_ACTUALIZADO.md). Los casilleros pendientes requieren evidencia del entorno real. La presencia de una función en el repositorio no acredita que esté desplegada, configurada en el portal o aprobada por Pi.

## 1. Objetivo y etapas de decisión

Preservar el piloto Testnet mientras se preparan infraestructura, registro, dominio, credenciales, billeteras y documentación para la producción futura.

| Etapa | Resultado esperado | Fondos reales |
|---|---|---|
| MN-1 · Preparación | Dominio, registro Mainnet y servicios aislados, con R6 activo | Bloqueados |
| MN-2 · Validación | Autenticación revisada, modelo de liquidaciones aprobado, pruebas y conciliación | Bloqueados hasta autorización |
| MN-3 · Activación | Despliegue controlado, supervisión, reversión y solicitud de publicación cuando corresponda | Solo con autorización expresa |

**Registrar una aplicación Mainnet no habilita los pagos en OmniDrop.** Las siguientes acciones son futuras. No se efectuaron cambios de infraestructura como parte de este documento.

- [ ] Designar a la persona responsable de cada etapa y registrar fecha, entorno, revisión de código y resultado.
- [ ] Identificar la URL y el despliegue Testnet que deben permanecer disponibles.
- [ ] Guardar las referencias de recuperación de Vercel y Supabase en un espacio privado. No incluir secretos en este archivo.
- [ ] Acordar qué evidencia permitirá pasar a la etapa siguiente y quién puede detener el lanzamiento.

## 2. Confirmar los entornos reconocidos por OmniDrop

### 2.1. Red de la aplicación y modo de ejecución

`lib/system-config.ts` interpreta `NEXT_PUBLIC_OMNIDROP_ENV` de esta forma.

| Valor exacto | Comportamiento actual |
|---|---|
| `demo_local` | Demostración y saldo simulado. También es el valor de respaldo si la variable falta o es inválida. |
| `pi_testnet` | Integración de pagos permitida únicamente en la red de pruebas, con los demás controles vigentes. |
| `pi_mainnet` | `isMainnetBlocked()` devuelve verdadero. Se mantienen los bloqueos de R6. |

`previewMode` es la demostración dentro de la aplicación. El entorno Preview de Vercel es un destino de despliegue. Son controles independientes.

### 2.2. Sandbox de Pi

`NEXT_PUBLIC_PI_SANDBOX` se activa únicamente con la cadena exacta `true`.

| Caso | Valor |
|---|---|
| Prueba de escritorio mediante Sandbox | `true` |
| Pi Browser con registro Testnet | `false` |
| Pi Browser con registro Mainnet | `false` |

La red seleccionada al registrar la app en Pi y el modo de ejecución del build deben ser coherentes. Cambiar la bandera de Sandbox no cambia la red.

### 2.3. Autenticación

`app/api/session/route.ts` verifica la identidad con `GET /v2/me`. El valor por defecto de `PI_PLATFORM_API_URL` es `https://api.minepi.com`. En `lib/system-config.ts`, `usesOwnPiLogin()` devuelve siempre `true`: Mainnet también usa el login propio, solo para explorar. La ruta heredada en `lib/pi.ts` intercambia el token con el backend de App Studio. Hay que confirmar cuál se ejecuta en cada pantalla y qué acceso permite el build bloqueado.

- [ ] Revisar el inicio de sesión desde la aplicación registrada en Mainnet sin levantar R6.
- [ ] Verificar que no se dependa accidentalmente del backend heredado de App Studio.
- [ ] Conservar la identidad Pi verificada en servidor y comprobar el UID y el rol efectivos.
- [ ] Probar sesión por cookie y Bearer, expiración, revocación global y pérdida de conectividad.
- [ ] No cambiar `Pi.init`, `Pi.authenticate` ni `Pi.createPayment` como parte de la preparación de dominios.

## 3. Vercel sin consumir otro proyecto durante la preparación

### 3.1. Comprobar el cupo y el uso permitido

Según la [tabla de límites de Vercel](https://vercel.com/docs/limits) consultada para este plan, Hobby informa hasta 200 proyectos, 25 proyectos conectados al mismo repositorio, 100 despliegues diarios, 50 dominios por proyecto y 45 minutos de compilación. Verificar los valores vigentes y el consumo real del equipo antes de decidir. El repositorio no informa el cupo de la cuenta.

**Hobby está orientado a uso personal no comercial.** Verificar la elegibilidad del proyecto incluso durante el piloto. Para la operación comercial, elegir un plan habilitado como Pro u otro proveedor compatible. Véanse [planes de Vercel](https://vercel.com/pricing).

### 3.2. Dos ramas en un proyecto Vercel Hobby

El piloto y la preparación de Mainnet pueden convivir sin costo adicional en Vercel mientras se cumplan las condiciones de Hobby (§3.1), el cupo y los requisitos de acceso público. La rama `testnet` se publicó desde `main` en `b7f03aa`. Publicar la rama no configura Vercel ni cambia la URL registrada en [develop.pi](https://develop.pi).

| Destino | Piloto Pi Testnet | Preparación Pi Mainnet |
|---|---|---|
| Rama y ámbito exclusivo | `testnet` → Preview filtrado por rama `testnet` | `main` → Production |
| URL activa | `https://omnidrop-git-testnet-taro-36e3.vercel.app` (**URL oficial del piloto**) | `https://omnidrop-iota.vercel.app` |
| Registro en develop.pi | App Testnet existente, pruebas con Test-Pi | App Mainnet separada, R6 activo |
| Selector efectivo del build | `NEXT_PUBLIC_OMNIDROP_ENV=pi_testnet` | `NEXT_PUBLIC_OMNIDROP_ENV=pi_mainnet` |
| `PI_API_KEY` del servidor | App Testnet | App Mainnet, solo cuando se autorice según §4.2 |
| `PI_VALIDATION_KEY` para `/validation-key.txt` | Texto del registro Testnet | Texto del registro Mainnet |
| Supabase y sesiones | Proyecto y secretos del piloto | Proyecto, claves y secreto de sesión independientes |

**URL oficial del piloto Testnet:** `https://omnidrop-git-testnet-taro-36e3.vercel.app`. Es la que se comparte con evaluadores, comercios y riders. El 24 de diciembre de 2026 la portada, `/privacy`, `/terms` y `/validation-key.txt` respondieron HTTP 200 sin sesión de Vercel. Production compila como `pi_mainnet`: permite entrar con Pi y explorar, o abrir la demo local, pero no crea pedidos ni cobra. Falta confirmar en develop.pi que la app Testnet tenga registrada la URL del piloto.

**La app Android lleva esa dirección adentro.** Desde v1.2.5 el APK se conecta al piloto (`rider-companion/www/app.js` y `RiderTrackingService.java`). Desde v1.3.0 también abre ahí la web completa. La v1.2.4 apunta a Production y ya no recibe turnos ni pedidos del piloto: cada rider tiene que instalar la versión vigente (OmniRider v1.4.1) y volver a vincular el teléfono. Si la URL del piloto cambia, hay que publicar otro APK.

**La red se fija al compilar.** En esta base, `lib/system-config.ts` lee `NEXT_PUBLIC_OMNIDROP_ENV`. Volver a desplegar el entorno después de modificar sus variables en Vercel.

### 3.3. Migrar primero el piloto y después reservar Production

1. [ ] Registrar la URL Testnet actual, el despliegue recuperable y las referencias privadas de configuración. Mantenerlo operativo. Confirmar que la rama de Production es `main` y que Vercel despliega `testnet` en Preview.
2. [ ] En Settings → Environment Variables, cargar §4.1 en Preview seleccionando solo `testnet`. Revisar valores heredados de todos los entornos y de otras ramas. No retirar todavía la configuración del piloto anterior.
3. [ ] Asignar a `PI_VALIDATION_KEY` el texto público de validación de Testnet en Preview para `testnet`. El handler `app/validation-key.txt/route.ts` elimina los espacios exteriores. Si la variable falta o queda vacía, sirve la clave pública histórica de Testnet en cualquier entorno para preservar la verificación vigente. Nunca usar `PI_API_KEY` como texto de validación.
4. [ ] Copiar desde Deployments la [URL estable de rama](https://vercel.com/docs/deployments/generated-urls), que sigue los nuevos despliegues de `testnet`. Desde una sesión sin credenciales de Vercel comprobar HTTPS, portada, `/privacy`, `/terms` y `/validation-key.txt` con HTTP 200 y texto exacto. Si [Deployment Protection](https://vercel.com/docs/deployment-protection) exige login y no se puede habilitar el acceso sin exponer otros previews, detener la migración y conservar el piloto actual.
5. [ ] En develop.pi abrir la **app Testnet existente**, registrar y verificar la URL estable como activa y actualizar los enlaces legales. Probar en Pi Browser el inicio de sesión, un pedido con Test-Pi y su persistencia en Supabase Testnet. Si falla, restaurar la URL anterior y verificarla de nuevo. No reutilizar Production hasta confirmar el piloto y actualizar los enlaces del jurado.
6. [ ] Una vez liberada la URL anterior, reservar `https://omnidrop-iota.vercel.app` para la app Mainnet (§8). Retirar de Production todos los valores Testnet. Configurar exclusivamente en Production el Supabase aislado (§6), las variables de §4.2 y la validación Mainnet. Compilar desde `main` con R6 activo. No promover el build de Preview.
7. [ ] Verificar el dominio Mainnet en develop.pi y ejecutar las pruebas negativas de §7. Confirmar que cada dominio devuelve el texto de su registro y que Testnet sigue operando con Test-Pi. Repetir estas comprobaciones tras cada cambio de [entorno o variables de rama](https://vercel.com/docs/deployments/environments).
8. [ ] **Mantener R6 (`mainnet_blocked`) hasta que Pi Network apruebe la App Wallet y la Incoming Multisig Wallet de Mainnet**, se completen todas las verificaciones de seguridad del checklist y pasen las pruebas físicas con tres dispositivos. Registrar evidencias y exigir la decisión explícita de §13 antes de cualquier desbloqueo. La aprobación de las billeteras por sí sola no autoriza cobros.

### 3.4. Alternativa de aislamiento definitivo

| Criterio | Un proyecto, dos builds | Dos proyectos |
|---|---|---|
| Proyectos adicionales | 0 | 1 |
| Separación | Por rama, despliegue y variables | Por proyecto y secretos |
| Riesgo de herencia accidental | Mayor | Menor |
| Uso recomendado | Preparación sin cobros | Preferido antes de fondos reales |

Para producción económica se recomienda mantener dos registros Pi, servicios Supabase independientes y, de ser posible, proyectos Vercel separados. Si se mantiene un solo proyecto, documentar y probar el aislamiento de permisos, builds y secretos.

## 4. Variables exactas y alcance

Referencias del repo: `.env.example`, `lib/system-config.ts`, `lib/supabase/client.ts`, `lib/supabase/server.ts`, `app/api/session/route.ts`, `app/api/orders/shared.ts`, `app/api/pi/payments.ts` y `lib/omnidrop/pi-platform-server.ts`.

| Variable | Testnet público | Mainnet preparatorio | Alcance |
|---|---|---|---|
| `PI_VALIDATION_KEY` | Texto de validación Testnet | Texto de validación Mainnet | Servidor, contenido público |
| `NEXT_PUBLIC_OMNIDROP_ENV` | `pi_testnet` | `pi_mainnet` | Build público |
| `NEXT_PUBLIC_PI_SANDBOX` | `false` | `false` | Build público |
| `PI_API_KEY` | Clave de la app Testnet | Reservar la clave de la app Mainnet fuera del deploy bloqueado | Solo servidor |
| `PI_PLATFORM_API_URL` | `https://api.minepi.com` | Mismo valor por defecto | Servidor, opcional |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Testnet | URL del proyecto Mainnet | Pública |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave pública Testnet | Clave pública Mainnet | Pública, sujeta a RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Secreto Testnet | Secreto Mainnet independiente | Solo servidor, omite RLS |
| `OMNIDROP_SESSION_SECRET` | Secreto exclusivo | Otro secreto exclusivo | Solo servidor, 32 o más caracteres aleatorios |
| `OMNIDROP_DEMO_SYNC` | `off` | `off` | Servidor |
| `OMNIDROP_SYNC_TOKEN` | Ausente | Ausente | Solo para pruebas locales controladas |
| `NEXT_PUBLIC_APP_NAME` | `OmniDrop` | `OmniDrop` | Informativa en la plantilla |
| `PI_ADMIN_UID` | Sin efecto confirmado | No usar para conceder permisos | No figura como mecanismo de autorización |

### 4.1. Plantilla de Testnet

```dotenv
NEXT_PUBLIC_OMNIDROP_ENV=pi_testnet
PI_VALIDATION_KEY=<TEXTO_PUBLICO_TESTNET>
NEXT_PUBLIC_PI_SANDBOX=false
PI_API_KEY=<API_KEY_APP_TESTNET>
PI_PLATFORM_API_URL=https://api.minepi.com
NEXT_PUBLIC_SUPABASE_URL=https://<PROYECTO_TESTNET>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<CLAVE_PUBLICA_TESTNET>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_TESTNET>
OMNIDROP_SESSION_SECRET=<SECRETO_EXCLUSIVO_TESTNET>
OMNIDROP_DEMO_SYNC=off
NEXT_PUBLIC_APP_NAME=OmniDrop
```

### 4.2. Plantilla de Mainnet bloqueado

```dotenv
NEXT_PUBLIC_OMNIDROP_ENV=pi_mainnet
PI_VALIDATION_KEY=<TEXTO_PUBLICO_MAINNET>
NEXT_PUBLIC_PI_SANDBOX=false
PI_PLATFORM_API_URL=https://api.minepi.com
NEXT_PUBLIC_SUPABASE_URL=https://<PROYECTO_MAINNET>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<CLAVE_PUBLICA_MAINNET>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_MAINNET>
OMNIDROP_SESSION_SECRET=<SECRETO_EXCLUSIVO_MAINNET>
OMNIDROP_DEMO_SYNC=off
NEXT_PUBLIC_APP_NAME=OmniDrop
```

En el futuro, instalar `PI_API_KEY=<API_KEY_APP_MAINNET>` únicamente cuando exista necesidad técnica revisada y autorización. No reutilizar la clave Testnet. Nunca utilizar la frase de una wallet como API Key. El servidor consulta `/v2/payments/` y exige la clave solo en los flujos habilitados.

### 4.3. Valores informativos del SDK

```dotenv
NEXT_PUBLIC_PI_SDK_URL=https://sdk.minepi.com/pi-sdk.js
NEXT_PUBLIC_PI_SDK_LITE_URL=https://pi-apps.github.io/pi-sdk-lite/build/production/sdklite.js
NEXT_PUBLIC_PI_BACKEND_URL=https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com
```

`lib/system-config.ts` fija esas URLs directamente. Cambiar solo las entradas informativas en Vercel no sustituye las constantes.

### 4.4. Higiene de secretos

- [ ] Asegurar que `PI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OMNIDROP_SESSION_SECRET`, tokens de sesión y credenciales de dispositivo permanezcan fuera de las variables públicas.
- [ ] Definir el secreto de sesión por separado. Evitar depender del mecanismo de respaldo de la clave de servicio y sus rotaciones.
- [ ] Custodiar claves privadas y frases de recuperación fuera de Vercel, repositorio, capturas, chat, video y documentación.
- [ ] Revisar registros, historial de compilación y permisos del equipo sin imprimir valores secretos.
- [ ] Registrar responsable, fecha y procedimiento de rotación sin almacenar el valor en este documento.

## 5. Administrador y roles

El modelo de `supabase/schema.sql` usa `omnidrop_users.pi_uid`, `role` y `actor_id`. La sesión crea usuarios como `customer` y conserva roles asignados. Los roles reconocidos son `customer`, `merchant`, `rider`, `admin`, `moderator` y `support`. No se encontró una lectura funcional de `PI_ADMIN_UID` en la configuración revisada.

1. [ ] Cuando el login verificado esté disponible en el entorno, iniciar sesión con la cuenta del fundador.
2. [ ] Verificar el UID y su correspondencia con el registro real de `omnidrop_users`. No basarse en el nombre visible.
3. [ ] Asignar `admin` mediante un procedimiento autorizado, registrado y limitado al entorno correcto.
4. [ ] Renovar la sesión y verificar `/admin` y `/api/health/supabase`.
5. [ ] Confirmar que una segunda identidad sin permisos quede excluida, incluso con una URL directa.
6. [ ] Vincular comercios y riders a sus identificadores. En Testnet, el Propietario aprueba, rechaza o revoca cada acceso en `/admin`, sección Actores, con un máximo de 20 riders. La ruta responde `403 testnet_only` fuera de Testnet: definir el procedimiento equivalente para Mainnet. Probar acceso cruzado y revocación.
7. [ ] Revisar el acceso por código de Comercio. Un código resuelto en el cliente no sustituye las comprobaciones de rol y local en servidor.

No importar automáticamente administradores de Testnet ni usar el selector visual como prueba de autorización.

## 6. Supabase y separación de datos

### 6.1. Aislamiento

```text
Piloto     → despliegue Testnet → registro Pi Testnet → Supabase Testnet
Producción → despliegue Mainnet → registro Pi Mainnet → Supabase Mainnet
```

- [ ] Crear un proyecto separado y revisar la capacidad real de la cuenta, región, cuotas, recuperación y copias de seguridad.
- [ ] Excluir de la migración pedidos demo, referencias Testnet, ledger simulado, PIN, sesiones, credenciales Rider, GPS histórico, saldos, reputación artificial y promociones de prueba.
- [ ] Incorporar usuarios, establecimientos y documentos reales mediante un proceso revisado. Comprobar que no se precarguen comercios ficticios en la operación económica.
- [ ] Probar una restauración y registrar el tiempo de recuperación.

### 6.2. Inventario de esquema

| Tabla | Responsabilidad |
|---|---|
| `omnidrop_orders` | Pedidos y estados |
| `omnidrop_order_secrets` | PIN y QR privados |
| `omnidrop_users` | Identidad, rol y revocación |
| `omnidrop_shared_state` | Plataforma, comercios y horarios |
| `omnidrop_quotes` | Cotizaciones y usos |
| `omnidrop_payments` | Operaciones Pi, borradores y recuperación |
| `omnidrop_ledger` | Movimientos contables |
| `omnidrop_rider_locations` | Ubicación de repartidores |
| `omnidrop_support_tickets` | Incidencias |
| `omnidrop_merchant_applications` | Altas comerciales |
| `omnidrop_rider_registrations` | Altas de repartidores |

HOR-1 almacena `storeSchedules`, `storeOpeningStates` y `storeOpeningMetrics` en `merchant_operations` de la tabla compartida. No requiere una tabla nueva.

### 6.3. Instalación y permisos

- [ ] Revisar `supabase/schema.sql` completo. En una base nueva, aplicar únicamente la versión aprobada para el despliegue.
- [ ] En una base existente, comparar el esquema y respaldar primero. El tramo de RLS, desde aproximadamente la línea 540, elimina políticas previas de las tablas administradas. `CREATE TABLE IF NOT EXISTS` tampoco agrega por sí solo todas las columnas faltantes.
- [ ] Comprobar columnas, índices de unicidad, restricciones y disparadores, incluido `omnidrop_set_updated_at`.
- [ ] Confirmar disponibilidad y permisos de `omnidrop_custody_attempt` y `omnidrop_quote_use`. Las operaciones privilegiadas deben quedar restringidas a `service_role`.
- [ ] Confirmar RLS y denegación de acceso público a pedidos, códigos, GPS, credenciales, pagos y datos personales.
- [ ] Verificar permisos por usuario desde las API, ya que la clave de servidor puede omitir RLS.
- [ ] Consultar el diagnóstico autorizado y probar aislamiento real de Testnet y Mainnet.
- [ ] Confirmar que instalar el esquema no alteró el bloqueo de pedidos o pagos Mainnet en la aplicación.

## 7. R6 y pruebas negativas del entorno bloqueado

| Operación | Resultado que se debe comprobar |
|---|---|
| Portada y páginas legales | Accesibles por HTTPS, con descripción honesta de la etapa |
| Demostración | Aislada, sin emitir cobros ni crear pedidos económicos. Sin escribir en la configuración compartida, aunque haya una sesión Pi abierta |
| Bienvenida con `pi_mainnet` | Solo ofrece la demo simulada. No carga el SDK de Pi ni inicia sesión |
| `/api/device-link` fuera de Testnet | `403`, sin código ni sesión para la app Android |
| `/api/operator-access` y `/api/admin/operator-requests` fuera de Testnet | `403`, sin registrar, aprobar ni revocar operadores |
| `/api/applications` (registro anticipado) | Solo en Mainnet. Apagado sin la fila `feature:mainnet_signup` en `omnidrop_shared_state`. Aprobar un comercio lo publica en el catálogo de Mainnet y aprobar un rider solo lo marca como preaprobado: ninguno da rol, pedidos ni pagos |
| `/api/stores` (comercio propio) | Solo con sesión Pi y sobre el comercio que dio de alta esa cuenta. Guardar nunca publica. La foto de respaldo la leen su dueño y el Propietario |
| `/api/stores/photo` (fotos del local y de sus productos) | Las sube solo quien opera ese comercio en ese entorno, o el equipo. Las de un local en revisión no llegan a los clientes |
| `/api/support` (reporte de problemas de sonido o app) fuera de Testnet | `403 testnet_only`. Mainnet todavía no tiene bandeja |
| Sesión de las apps Android en `/api/admin`, `/api/applications` y `/api/health` | Sin permisos de equipo: esas rutas piden una sesión de Pi Browser |
| POST `/api/orders` en Mainnet | `403 mainnet_blocked` cuando se alcanza la guarda de R6 con sesión válida |
| `/api/pi/approve` y `/api/pi/complete` fuera de Testnet | `403 payments_disabled` al alcanzar `openPaymentRequest` |
| Aprobación con red diferente de Pi Testnet | La ruta conserva la comprobación de red |
| Autenticación con clave compartida de demo | Sin acceso fuera de `demo_local` |
| Salidas a terceros | Sin distribución de Pi real |

Referencias del código: `app/api/orders/route.ts:410`, `app/api/pi/payments.ts:59-60`, `app/api/pi/approve/route.ts:296-297` y `lib/system-config.ts`. No habilitar cobros quitando una guarda o cambiando solo una variable.

En este corte se comprobó en un build local `pi_mainnet` que la bienvenida no llama a Pi, y en simulación que las rutas de operadores rechazan todo fuera de Testnet. Repetirlo en el despliegue real.

- [ ] Probar rechazos con identidades y operaciones sintéticas, sin iniciar transacciones reales.
- [ ] Confirmar que las respuestas negativas no insertan pedidos, pagos o asientos reales.
- [ ] Repetir los controles del piloto Testnet tras cada despliegue.

## 8. Pi Developer Portal — Secuencia de registro

Usar Pi Browser y el acceso **Develop** del inicio o `pi://develop.pinet.com`. `develop.pi` es la referencia habitual. La [guía de registro](https://developers.minepi.com/docs/build-first-app/RegisterApp) distingue las redes y sus URLs. La [actualización oficial del portal](https://minepi.com/blog/developer-platform-updates/) agrupa la configuración en **App Configuration**. Los rótulos pueden variar. Se indica el orden de trabajo recomendado y las dependencias, sin asumir que todos los campos aparezcan juntos.

### Paso 1. Preservar Testnet

- [ ] Entrar con la cuenta del fundador e identificar la aplicación existente, su ID, dominio verificado, red, billetera y referencia de la clave API sin copiar su valor.
- [ ] Confirmar que abre con el indicador Testnet en Pi Browser.
- [ ] Conservar ese registro. La red se elige al crear la aplicación y no se cambia después.

### Paso 2. Crear un registro Mainnet separado

- [ ] Revisar si ya existe para evitar duplicados. Si falta, usar la opción de creación desde la lista de aplicaciones.
- [ ] Introducir nombre, descripción y **Pi Mainnet**. Confirmar la red antes de enviar.
- [ ] Identificar al equipo responsable, idioma y categoría cuando el formulario lo habilite.
- [ ] Revisar el uso de `π` en el nombre oficial y las pautas de marca. Se propone `OmniDrop` como nombre independiente y una categoría de delivery o servicios si está disponible.

**Descripción sugerida en inglés**

> OmniDrop is a delivery and errands platform designed for the global Pi Network community. It connects customers, local merchants and independent riders through transparent pricing, multilingual experiences, verified pickup and delivery, and traceable order management.

Acompañar esa descripción con el alcance efectivo del piloto. No afirmar cobertura global activa.

### Paso 3. Configurar URLs

Usar el origen HTTPS Mainnet que se haya verificado como propio. Sustituir estos ejemplos por direcciones reales.

| Campo o acceso | Ejemplo |
|---|---|
| URL pública de la aplicación | `https://omnidrop-iota.vercel.app` |
| Privacy Policy | `https://omnidrop-iota.vercel.app/privacy` |
| Terms of Service | `https://omnidrop-iota.vercel.app/terms` |
| Verificación, si el portal pide ese archivo | `https://omnidrop-iota.vercel.app/validation-key.txt` |
| Acceso Comercio | `https://omnidrop-iota.vercel.app/merchant` |
| Acceso Rider | `https://omnidrop-iota.vercel.app/rider` |
| Consola interna | `https://omnidrop-iota.vercel.app/admin` |
| Desarrollo de escritorio, solo si se solicita | `http://localhost:3000` |

Las tres rutas de rol son enlaces de la aplicación. No hay que presentar el panel administrativo como página de entrada pública. Confirmar el funcionamiento de cada enlace desde Pi Browser.

- [ ] Comprobar que la URL pública elegida difiere de la verificada por la otra app. Si se quiere reutilizar una URL, primero verificar una nueva para el registro anterior.
- [ ] Separar desarrollo local y Sandbox de la URL de uso público.
- [ ] Si el portal lo permite y resulta aplicable, vincular el proyecto de pruebas a producción y revisar la asociación de Brainstorm.

Referencia: [Lanzamiento en Pi Mainnet](https://developers.minepi.com/docs/build-first-app/Launch).

### Paso 4. Verificar dominio

1. [ ] Obtener el archivo o valor exacto que entrega el registro Mainnet.
2. [ ] Identificar el despliegue que sirve exclusivamente ese dominio.
3. [ ] Configurar `PI_VALIDATION_KEY` en Production con el texto de Mainnet y confirmar `NEXT_PUBLIC_OMNIDROP_ENV=pi_mainnet`.
4. [ ] Volver a desplegar Production y comprobar que `/validation-key.txt` coincide con el registro Mainnet. Si aparece el respaldo Testnet, detener la verificación y corregir la variable.
5. [ ] Abrir la dirección desde fuera de Vercel, confirmar HTTP 200, texto exacto y ausencia de HTML de login o redirecciones.
6. [ ] Ejecutar la verificación desde el portal y registrar el resultado de ambos dominios.
7. [ ] Guardar la API Key de la nueva aplicación en el gestor de secretos cuando el portal la genere. No confundirla con la validación pública.

### Paso 5. Revisar privacidad y condiciones

- [ ] Ingresar las URLs de `/privacy` y `/terms`. Probar sin sesión, en pantalla pequeña y en Pi Browser.
- [ ] Confirmar titular del servicio, canal operativo y recepción real de correo en `soporte@omnidrop.app`.
- [ ] Revisar qué datos se recolectan, para qué se usan y cuánto tiempo se conservan. Cubrir sesión Pi, Supabase, teléfono opcional, soporte, altas y documentos.
- [ ] Describir GPS durante turno, permisos Android y la visibilidad del recorrido para el cliente solo desde el retiro hasta el fin de la entrega.
- [ ] Especificar cancelaciones, devoluciones, tratamiento de transacciones pendientes y responsabilidades de los participantes.
- [ ] Verificar fecha, idioma de referencia y traducciones. Solicitar revisión legal, fiscal y contable aplicable antes de operar.
- [ ] Mantener textos de piloto mientras corresponda. Antes de aceptar pagos reales, sustituir las afirmaciones de que nunca se transfiere Pi real por condiciones correctas y aprobadas.

## 9. Billeteras, segunda dirección y liquidaciones

### 9.1. Identificar el propósito de cada billetera

| Elemento | Uso |
|---|---|
| Wallet personal | Patrimonio y acceso personal del fundador |
| Wallet de prueba | Pruebas sobre Testnet |
| App Wallet | Identidad financiera de la aplicación |
| Incoming Multisig Wallet | Recepción de pagos de usuarios a la aplicación, U2A |
| Segunda billetera o firmante | Control adicional, si el formulario lo solicita y según el modelo autorizado |
| Outgoing Wallet | Pagos de la aplicación a usuarios, A2U, sujetos a aprobación específica |

### 9.2. Orden de vinculación

1. [ ] Con el registro y la URL Mainnet verificados, entrar en la sección de billeteras y localizar **Connect App Wallet**.
2. [ ] Generar el par de claves de la aplicación por el mecanismo oficial. Asegurar su recuperación antes de continuar.
3. [ ] Abrir la solicitud de **Incoming Multisig Wallet** para U2A y leer todos los requisitos del formulario vigente.
4. [ ] Si solicita una segunda dirección, identificar de antemano la wallet adicional elegible y a su responsable. Confirmar que sea distinta, accesible y recuperable. Usar únicamente la dirección pública donde se solicite.
5. [ ] Revisar quién firma, cuántas firmas se requieren, operaciones cubiertas, sustitución de firmantes y recuperación. Custodiar las frases por separado y verificar el control de cada dirección sin revelar secretos.
6. [ ] Revisar las direcciones completas antes de confirmar. Enviar la solicitud y conservar el identificador y el estado de revisión.
7. [ ] Esperar la aprobación del Pi Core Team y conectar la wallet autorizada a la aplicación correcta.
8. [ ] Si se necesitan transferencias desde la app a terceros, solicitar por separado la **Outgoing Wallet** y confirmar la disponibilidad de A2U para esta app.

La [guía oficial de lanzamiento](https://developers.minepi.com/docs/build-first-app/Launch) describe la solicitud de la multisig y la autorización de salida. No confirma como regla universal dos wallets personales propias ni un umbral de dos firmas de dos. No crear otra cuenta de fundador, reemplazar la billetera principal o entregar frases a terceros para cumplir una condición no verificada.

### 9.3. Modelo económico que debe resolverse antes del primer cobro

```text
Cliente → pago U2A → recepción por la app
                        ├── obligación con el comercio
                        ├── obligación con el rider
                        ├── comisión de la plataforma
                        └── devoluciones y ajustes cuando correspondan
```

Un asiento del ledger representa un movimiento contable. Cada transferencia real requiere evidencia de liquidación. La recepción U2A no concede automáticamente autorización para pagos A2U.

- [ ] Confirmar el modelo autorizado de liquidación y devolución, incluidas las operaciones que requieran cofirma.
- [ ] Verificar las wallets de comercios y riders y definir controles ante cambios de dirección.
- [ ] Documentar comisiones, redondeo, plazos, incidencias, duplicados y pagos parciales.
- [ ] Asociar cada operación a pedido, paymentId, txid y asiento. Probar conciliación y reintentos sin duplicar fondos.
- [ ] Definir cómo atender cancelaciones y devoluciones si una salida no está autorizada o falla.
- [ ] Revisar obligaciones legales, impositivas, contables y de custodia de fondos de terceros con profesionales competentes.

**No avanzar al primer cobro sin un mecanismo autorizado y probado para liquidar y devolver fondos.**

## 10. Preparación y envío al Ecosystem Listing

### 10.1. Requisitos de evaluación

Consultar de nuevo los [requisitos oficiales de Mainnet Listing](https://developers.minepi.com/docs/build-first-app/MainnetListing) al enviar. Pi decide si acepta la aplicación.

| Requisito | Estado y acción |
|---|---|
| Aplicación funcional | El piloto existe. Validar la versión destinada a Mainnet de extremo a extremo. |
| KYC del desarrollador | Confirmar en el portal antes de presentar la solicitud. |
| Identidad visual | Evitar dominio que empiece por «pi», logo oficial o presentación que sugiera afiliación. |
| Autenticación Pi | Comprobar login exclusivamente mediante Pi. Revisar las pantallas de acceso demo y los códigos internos. |
| Transacciones en Pi | Mantener el importe y liquidación en Pi. Separar referencias de moneda local y beneficios promocionales. |
| Datos personales | Justificar teléfono, GPS y documentación. Reducir lo que no sea indispensable. |
| Enlaces externos | Revisar APK, WhatsApp, navegación externa y descargas. Consultar a Pi sobre compatibilidad. |
| Privacidad y términos | Actualizar y validar los textos para la etapa económica efectiva. |
| Wallet | Verificar recepción, autorizaciones de salida y conciliación. |
| Idiomas | Declarar solo los recorridos realmente revisados. |

### 10.2. Cuatro revisiones propias de OmniDrop

1. **$OMNI.** Presentarlo como puntos promocionales internos. Evitar apariencia de activo negociable, compraventa, rentabilidad o pago alternativo. Evaluar el nombre comercial «OMNI Points» y verificar las condiciones de canje.
2. **Conversión.** Las equivalencias internacionales son informativas. Verificar que el usuario entienda la moneda del cobro y el momento en que vence la cotización.
3. **APK y enlaces.** Revisar la descarga externa de OmniDrop GPS y los accesos a WhatsApp y mapas. Resolver los posibles conflictos con el criterio de evitar redirecciones externas antes del envío.
4. **Idiomas.** Hay 51 catálogos. Verificar alta, acceso por código, compra, pago, custodia, horarios, mensajes de error, contratos y páginas legales en cada idioma declarado. Consultar `OMNIDROP_I18N_STATUS.md`.

### 10.3. Material y solicitud

- [ ] Preparar nombre, descripciones breve y extendida, categoría, identidad visual, logo e ícono.
- [ ] Capturar Cliente, Comercio, Rider y seguimiento después del retiro. No incluir datos reales, credenciales ni códigos sensibles.
- [ ] Terminar el video de presentación. El borrador nuevo ya muestra la app actual. Faltan las grabaciones de los 3 teléfonos y la voz definitiva. El video del 21 de diciembre muestra pantallas que ya cambiaron.
- [ ] Completar dominio, soporte, políticas, idiomas y alcance geográfico. Diferenciar el piloto de los perfiles internacionales disponibles.
- [ ] En el registro Mainnet correcto, abrir la solicitud de Ecosystem Listing cuando esté disponible. Completar todos los campos activos, revisar la vista previa y las declaraciones del portal.
- [ ] Confirmar que la aplicación cumple los requisitos actuales. No enviar una pantalla bloqueada como producto comercial plenamente operativo.
- [ ] Tras la aprobación interna del fundador, enviar la solicitud. Conservar fecha, versión, identificador, estado y observaciones del revisor. Atender pedidos de corrección y verificar finalmente la ficha publicada.

## 11. Next.js y comprobación de seguridad del despliegue

Según `next.config.mjs`:

| Configuración | Valor observado |
|---|---|
| `typescript.ignoreBuildErrors` | `false` |
| `eslint.ignoreDuringBuilds` | `true` |
| `images.unoptimized` | `true` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `geolocation=(self), camera=(), microphone=(), payment=()` |

La configuración evita añadir restricciones de embebido incompatibles con Pi Browser. La política `payment=()` se refiere a la API de pagos del navegador. La protección de Pi depende del servidor.

- [ ] Probar la aplicación embebida, geolocalización y permisos en dispositivos reales.
- [ ] Revisar el permiso de cámara si se incorpora escaneo QR desde la web.
- [ ] Ejecutar lint por separado, porque el build actual lo omite. Mantener la comprobación estricta de TypeScript.
- [ ] Revisar secretos, registros, errores, caché de respuestas privadas y permisos de despliegue.
- [ ] Ensayar pérdida y recuperación de conectividad, caída del servidor y recuperación de sesión.

## 12. Verificación técnica y criterios de salida

Comandos previstos para una futura verificación autorizada, en un entorno de prueba aislado.

```bash
./node_modules/.bin/tsc --noEmit --incremental false
node --no-warnings --test scripts/test-critical-rules.mjs
node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
node --no-warnings --experimental-strip-types --test scripts/test-i18n.mjs
node --no-warnings --experimental-strip-types scripts/check-i18n.mjs
pnpm build
```

Registrar revisión, fecha y resultados reales. Repetir las pruebas móviles en Pi Browser.

**Resultados en este corte (25 de diciembre de 2026).** TypeScript 0 errores · reglas críticas 8/8 · simulaciones 24/24 suites con 528 comprobaciones (34 en R03 Payments, 20 en mandados, puntos del mapa y app Android, 16 en horarios estándar y permisos del pedido, 24 en la vinculación de la app Android) · i18n 14/14 pruebas, 51 idiomas, 2.136 claves y 0 errores · cabecera compacta 14/14 · build de producción exitoso, 10/10 páginas generadas. Las pruebas corrieron con Pi y Supabase simulados. No reemplazan las pruebas en Pi Browser ni la evidencia de la tabla siguiente en el entorno real.

| Escenario | Evidencia exigida |
|---|---|
| Cierre antes de cotizar o antes de aprobar | Rechazo sin nueva aprobación |
| Cierre después de aprobación o firma | Recuperación o conciliación sin descartar pedidos pagados |
| Cotización vencida | Rechazo antes del compromiso, respetando la recuperación de pagos confirmados |
| Doble toque o reintento | Una sola operación económica |
| Pago incompleto | Recuperación mediante identificadores de la operación |
| Cancelación no confirmada en HOR-E | Conservar estado y borradores hasta verificar Pi. H-HOR-02 corregido y verificado en código en `8cf2a72` con Pi y Supabase simulados: `503 store_cancel_unconfirmed`, `503 store_cancel_write_failed` y `422 store_paused` solo tras confirmar y guardar. Repetir en Pi Testnet. |
| Lectura de Supabase fallida | Respuesta recuperable sin aprobar por defecto |
| Cuenta sin rol o de otro comercio | Acceso denegado |
| Credenciales de otra red | Sin autorización cruzada |
| Entorno bloqueado | Ningún cobro ni pedido comercial Mainnet |
| Liquidaciones y devoluciones | Comprobantes, ledger y transacciones conciliados |
| GPS y privacidad | Cliente autorizado solo tras el retiro y durante su pedido |
| Rollback | Frenar operaciones nuevas y conservar la recuperación de las pendientes |

## 13. Orden final y decisión de publicación

| Orden | Hito | Estado al corte |
|---:|---|---|
| 1 | Confirmar HOR-E e identificar riesgo residual | `0cf7c1f` confirmado. Cancelación no verificada (H-HOR-02) corregida y verificada en código en `8cf2a72`. Residual: lectura comercial y Pi no atómicas. |
| 2 | Actualizar continuidad y auditoría | Documentos actualizados en este corte |
| 3 | Preservar Testnet y su despliegue recuperable | Verificar panel |
| 4 | Confirmar plan, uso permitido y cupo de Vercel | Pendiente |
| 5 | Verificar el piloto en Preview (§3.3) y liberar Production | Pendiente |
| 6 | Registrar la app Mainnet y obtener su validación | Pendiente |
| 7 | Preparar Supabase aislado, configurar Production, desplegar con R6 y verificar dominio y URLs legales | Pendiente |
| 8 | Configurar App Wallet y solicitar Incoming Multisig Wallet | Pendiente de portal |
| 9 | Resolver autorizaciones de salida y liquidaciones | Pendiente |
| 10 | Validar autenticación Mainnet, cierres, contabilidad, devoluciones y políticas | Pendiente |
| 11 | Revisar cumplimiento, idiomas, APK y material del listing | Android: OmniDrop, OmniStore y OmniRider v1.5.2, firma Release verificada. El resto, pendiente |
| 12 | Completar ensayos técnicos, físicos, reversión y soporte | Pendiente. Incluye las pruebas con los 3 dispositivos |
| 13 | Decidir si se autoriza una activación limitada | Fundador, con evidencia técnica y operativa |
| 14 | Presentar la app elegible al Ecosystem Listing y seguir la revisión | Sujeto a Pi |

**R6 (`mainnet_blocked`) sigue activo hasta ejecutar el bloque de Mainnet y completar las pruebas físicas con los 3 dispositivos.** Ningún avance de este corte autoriza operar con Pi real ni Mainnet. Restan la autenticación Mainnet, las billeteras y liquidaciones, y los ensayos técnicos y físicos (órdenes 8 a 12).

**Criterio de detención.** Si hay una operación sin conciliar, una cancelación incierta, permisos cruzados, dudas sobre la red o imposibilidad de devolver fondos, detener nuevas aprobaciones. Conservar las referencias y los borradores, revisar las operaciones en tránsito y recuperar únicamente un despliegue compatible con su resolución.

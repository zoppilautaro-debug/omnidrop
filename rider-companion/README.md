# OmniDrop para Android

App (`com.omnidrop.pi.rider`) que abre la web completa de OmniDrop y, para los
riders reales, envía el GPS con la pantalla bloqueada. Las tres apps suenan como una alarma
cuando hay algo para responder (ver "Alarma"). Es opcional: todo se puede evaluar en Pi Browser. Está aislada de la web:
Vercel la ignora (`.vercelignore`) y el `tsconfig.json` de la raíz la excluye.

## Versión vigente

Release `v1.5.4`: las tres apps en **v1.5.4** (`versionCode 18`); reemplaza a la v1.5.3.
`debuggable=false`, firma Release válida (`CN=OmniDrop GPS`). El de Rider está también en
`dist/omnidrop-pi-rider.apk`. El mismo código compila las tres
apps con `productFlavors`, firmadas con el mismo certificado:

| App | Paquete | Abre en | Archivo |
|---|---|---|---|
| OmniDrop | `com.omnidrop.pi.customer` | Cliente | `omnidrop-cliente.apk` |
| OmniStore | `com.omnidrop.pi.merchant` | Comercio, con la pantalla siempre encendida | `omnidrop-comercios.apk` |
| OmniRider | `com.omnidrop.pi.rider` (el de siempre) | Rider | `omnidrop-pi-rider.apk` |

Los nombres son de marca: no se traducen, y paquetes y archivos no cambian.

**v1.5.4:** cada app baja e instala su versión nueva desde un cartel chico con un solo botón (ver "Versión y arranque").
La alarma es la de la v1.5.3. Falta probar en teléfonos la actualización por dentro, con una versión siguiente.

**v1.5.3:** OmniRider escucha los pedidos por su cuenta desde que empieza el turno, también bloqueado y sin el GPS
vinculado, y el panel avisa si el teléfono no está escuchando (ver "Alarma"). Falta repetir la prueba con los teléfonos
bloqueados.

**v1.5.2:** la bocina arranca más suave y sube sola, OmniRider tiene su propia bocina de moto, suena también sin el GPS
vinculado mientras la app está abierta, y los permisos se activan con un asistente paso a paso. En la prueba del
02/01/2027 sonó con la pantalla encendida y no con el teléfono bloqueado.

**v1.5.1:** la alarma nueva en las tres apps y los permisos al entrar al rol (ver "Alarma"). OmniStore
y OmniDrop solo escuchan con un servidor que ya tenga `/api/device-alerts`.

**v1.5.0:** la cuenta se vincula en un toque (ver más abajo), ir a Pi Browser ya no cambia lo que la
persona tenía copiado, y una página que vuelve congelada se abre de nuevo sola. Se actualiza encima
de las anteriores sin perder la sesión.

**Volver desde Pi Browser:** `omnidrop://return` (Cliente, desde v1.4.2) trae la app al frente después
de pagar, sin datos. `linked` (v1.5.0, un enlace por app: `omnidrop://`, `omnidrop-store://` y
`omnidrop-rider://`) trae la llave de la vinculación.

Cada una agrega `OmniDropRole/<rol>` a su identificación y la web fija el módulo
(`lib/omnidrop/android-apps.ts`). Eso ordena la pantalla: los permisos los decide el
servidor. Solo Rider tiene el GPS, sus permisos y los enlaces `omnidrop-rider://`
(`android/app/src/rider/AndroidManifest.xml`). Cada app se vincula por separado.
Actualizar Rider sobre v1.3.1 conserva la vinculación; volver atrás exige desinstalar.

Se conecta al piloto Testnet, `https://omnidrop-git-testnet-taro-36e3.vercel.app`.
La dirección está fija en `www/app.js` y en `RiderTrackingService.java`: si el
piloto cambia de URL, actualizar las dos, `CHECKLIST_MAINNET.md` y publicar otro APK.

**Al pasar de v1.2.4 a una versión posterior hay que volver a vincular el celular.** La versión
anterior apuntaba a `omnidrop-iota.vercel.app`, reservada para Mainnet.

- SHA-256 de cada APK: en `lib/omnidrop/android-apps.ts` y en la release.
- SHA-256 del certificado: `caffe790d9d894d41c4993cae86c760c0e4c44489db7a0ff312c04071497ecd8`

Faltan las pruebas físicas con los 3 dispositivos. La app funciona con el Piloto
Testnet: Mainnet sigue bloqueado en la web por R6 (`mainnet_blocked`).

## La web dentro de la app (desde v1.3.0)

- El ícono abre `OmniDropWebActivity`: un WebView propio que solo muestra el origen
  HTTPS del piloto (`PilotOrigin`). No tiene plugins de Capacitor ni puente de
  JavaScript, así que la web no puede leer la credencial del GPS.
- La web reconoce la app por el agente de usuario (`OmniDropAndroid/`) y pide las
  acciones nativas con enlaces (`lib/omnidrop/native-app.ts`): `omnidrop-rider://start`
  abre GPS y turno, `omnidrop-rider://background` manda la app a segundo plano y
  `pi://` abre el piloto en Pi Browser (la dirección se copia solo si nada pudo abrirla).
- **Atrás** cierra de a una pantalla de la web. En la raíz, la app pasa a segundo
  plano. Nunca detiene un turno.
- Sin conexión ofrece reintentar o abrir GPS y turno.
- **Cuenta Pi en un toque (v1.5.0):** la app abre Pi Browser con su código ya puesto
  (`/?link=CODIGO`, válido 5 minutos y una sola vez), la persona toca "Sí" y vuelve sola a la app.
  Ese "Sí" entrega una llave de un solo uso, solo al teléfono donde se tocó: sin ella el código no
  abre nada, aunque alguien le mande su propio enlace a otra persona.
- **Escribir el código** sigue como plan B dentro de la app y es lo que usan las versiones 1.3.1 a 1.4.2.
- En los dos casos la app recibe una sesión propia en una cookie `HttpOnly`, que el JavaScript de
  la página no puede leer (`app/api/device-link`). Dura 30 días, también para el equipo, y vuelve a empezar
  sola mientras la app se use (al abrirla, una vez por semana). Se cierra con "Cerrar sesión" en cualquier dispositivo,
  que las cierra todas, o al suspender la cuenta. Con esta sesión no se abre nada de `/admin`. Solo funciona en Testnet.
- **Pago (Etapa 2B):** Test-Pi se paga en Pi Browser. Con `feature:checkout_handoff` encendido, la
  app manda el carrito y Pi Browser muestra solo la pantalla de pago (`/?handoff=1` o compra
  pendiente); si está apagado, el carrito no se transfiere. La credencial
  del GPS es otra: se genera en el Perfil del Rider y se pega en la pantalla de GPS.
- El ícono de las versiones anteriores puede desaparecer de la pantalla de inicio
  al actualizar: la app sigue en la lista de aplicaciones.

## Alarma (desde v1.5.1)

**Cuándo escucha**, también con el teléfono bloqueado y la app cerrada desde recientes:

| App | Escucha mientras | Suena por |
|---|---|---|
| OmniRider | dura el turno; en una pausa descansa y vuelve sola cuando termina | un pedido que puede tomar; con 3 repartos abiertos ya no le ofrece más |
| OmniStore | el local está en línea; cerrado, vuelve a preguntar cada 15 minutos como mucho, y en el acto si lo abrís en la app | un pedido nuevo sin responder |
| OmniDrop | hay un pedido en curso o una compra pagándose en Pi Browser | un mensaje del rider o una cancelación; "en preparación" y "en camino" son avisos comunes |

- `AlertListenService` consulta `GET /api/device-alerts` cada 10 segundos con la sesión que ya tiene la página. El
  servidor decide cuándo termina. Solo viajan códigos de pedido y el tipo de aviso. OmniRider lo usa desde v1.5.3.
- **OmniRider con el GPS vinculado** escucha con el servicio del GPS, cada 5 segundos, y `AlertListenService` se hace a un
  lado. Si ese servicio termina en medio del turno, el otro sigue.
- **Suena lo que está esperando**, no lo que acaba de llegar: un pedido que ya estaba también suena.
  Bocina de 1 a 4 kHz, en bucle, con el volumen de ALARMA al máximo. Se corta al
  tocar la app, abrir el aviso, "Silenciar" o cuando ya no espera nada; después devuelve el volumen anterior.
- **Arranque (v1.5.2, pedido del fundador):** OmniRider suena al 25 % durante 5 segundos y OmniStore al 40 % durante 3;
  después suben solas al 100 % y siguen así hasta que alguien responde. OmniDrop suena entera desde el principio, como
  las tres en v1.5.1. Los segundos cuentan desde el primer sonido: otro pedido en el medio no vuelve a bajar el volumen.
- **OmniRider tiene su propio sonido**, una bocina aguda de moto (`app/src/rider/res/raw/omnidrop_alarm.wav`). Las otras
  dos siguen con el de siempre (`app/src/main/res/raw`).
- **Si el teléfono no está escuchando por su cuenta** (sin internet, o Android no dejó arrancar el servicio), el panel de
  Rider y de Comercio lo dice a los 20 segundos (v1.5.3). Mientras la app está abierta, la página le pasa al teléfono lo
  que espera (`ring?ids=…`, v1.5.2) y suena la misma alarma. Bloqueado eso no alcanza: Android duerme a la página.
- En una llamada solo vibra. "No molestar" la deja pasar, salvo en silencio total.
- Viene encendida. Se apaga con la campana de Comercio, el sonido del Perfil del Rider o las
  notificaciones del Cliente. Un "apagado" guardado por una versión anterior no cuenta.
- Si Android cierra la app, vuelve sola: reinicio, actualización y una alarma exacta que solo se
  dispara si dejó de escuchar. Nada la trae de vuelta después de "Forzar detención": hay que abrirla.

**Permisos, después de entrar al rol y nunca antes.** La app le dice a la página el estado real del teléfono
(`AlertSettings`: notificaciones, batería, alarmas exactas, pantalla completa y marca; en OmniRider también la ubicación
"todo el tiempo" y el GPS del teléfono). En Rider y Comercio se abre un **asistente** (`components/omnidrop/alert-setup.tsx`):
un ajuste por paso, solo los que faltan, con un dibujo de la pantalla que se va a abrir y un dedo donde hay que tocar. Al
volver comprueba si quedó y pasa solo al siguiente; el último paso prueba la alarma de verdad. En Cliente es un
renglón en el pedido en curso y en Notificaciones, que abre el mismo asistente. Xiaomi, Redmi y POCO no dejan leer "Inicio
automático", "Sin restricciones" ni "Mostrar en la pantalla de bloqueo": cuentan como hechos cuando la persona abrió los
tres y volvió, y es la misma marca de la pantalla de GPS. Se vuelve a abrir desde Ayuda.

**Reportar problema de sonido o app (v1.5.2):** en Ayuda de Rider y de Comercio, y en la vista Mostrador. Manda a
`/admin` → Tickets lo que la persona escribe, el modelo, la versión de Android y de la app, y el estado de cada permiso,
que se muestran antes de enviar (`lib/omnidrop/phone-report.ts`, `app/api/support`). Nunca ubicación, claves ni
sesión. Solo en el piloto. Desde v1.5.3 dice también si el teléfono escucha por su cuenta y el mayor tiempo que pasó sin
respuesta del servidor: más de un minuto es que se quedó sin internet o que Android durmió a la app.

La página lo pide con enlaces y la app contesta con `window.omnidropAlerts(estado)`
(`lib/omnidrop/native-alerts.ts`): `omnidrop-alerts://set?sound=1&listen=1&store=…`, `ring?ids=…` (v1.5.2),
`fix?item=…`, `confirm` y `test`.

**Falta probar en los teléfonos** (Samsung y Xiaomi, bloqueados y fuera del cargador; OmniRider, con el GPS vinculado y
sin vincular): un pedido a los 2, 30 y 120 minutos, sin internet y de vuelta, durante una llamada, con "No molestar" y
después de reiniciar.

## Credencial del celular (Bloque 7C)

- Es **persistente**: no vence a las 12 h. Queda guardada en la app.
- Cada cuenta tiene **un** celular vinculado. Vincular otro lo reemplaza y el
  anterior deja de funcionar al instante (responde `device_revoked`).
- También deja de funcionar si la cuenta se suspende o deja de ser rider.

### SQL que el fundador debe ejecutar una vez (Supabase > SQL Editor)

```sql
alter table public.omnidrop_users add column if not exists rider_device_id text;
alter table public.omnidrop_users add column if not exists rider_device_linked_at timestamptz;
```

(Ya está en `supabase/schema.sql`.) Hasta ejecutarlo, vincular y usar la app
responde `schema_update_required`; el resto de OmniDrop sigue igual.

## Servicio nativo y turno (Bloque 7D)

- Pi Browser guarda el turno en `POST /api/rider-device/status` antes de abrir
  `omnidrop-rider://shift/start` o `omnidrop-rider://shift/stop`. Si el navegador
  lo bloquea, tocá **Activar GPS en app Android** o abrí la compañera.
- Desde v1.2.4, esos enlaces no tapan Pi Browser: la app consulta el servidor en
  segundo plano y la pantalla del Rider queda a la vista.
- Al abrirse, Android verifica el turno con la credencial del dispositivo. Solo
  un turno activo o un pedido asignado en curso habilitan el servicio de ubicación.
  El enlace por sí solo no autoriza el GPS.
- Mientras trabaja, el servicio consulta el turno y los pedidos cada 5 segundos.
  Cuando el servidor confirma que ya no hay turno ni reparto, libera GPS,
  alarmas y bloqueo de CPU, quita la notificación y se detiene. La pantalla
  escucha eventos nativos sin temporizadores periódicos.
- Al reiniciar, solo se vuelve a comprobar un turno previamente activo o en pausa. Si Android
  impide el arranque o falta red, la app vuelve a intentar cada minuto.
- Al guardar una credencial la app frena el servicio, borra la anterior, la
  verifica con el servidor y recién ahí la guarda ("✅ Celular vinculado · código").
- Asistente de permisos bloqueante: ubicación encendida, "Permitir todo el
  tiempo", batería sin restricciones y notificaciones.

### SQL del Bloque 7D (Supabase > SQL Editor, una vez)

```sql
alter table public.omnidrop_users add column if not exists rider_shift jsonb;
alter table public.omnidrop_users add column if not exists rider_device_seen_at timestamptz;
```

Hasta ejecutarlo, la app responde `schema_update_required`.

## Versión y arranque

- La versión se ve en el encabezado de la pantalla de GPS ("OmniRider v1.5.4").
  Subir `versionCode` y `versionName` en `android/app/build.gradle` en cada APK nuevo, y en
  `lib/omnidrop/android-apps.ts` `RELEASE_CODE`, `RELEASE_TAG`, y la versión y el SHA-256 de cada archivo.
- **Aviso de actualización:** la app dice su `versionCode` en el agente de usuario (`OmniDropCode/18`). Con uno
  menor que `RELEASE_CODE`, o sin decirlo (todas hasta la v1.5.2), la web muestra un cartel chico, "Hay una actualización",
  con un solo botón (`AppUpdate`, en `components/omnidrop/app-install.tsx`): una vez por apertura, se cierra tocando afuera o
  con Atrás, y espera si hay un turno, un reparto, un pedido sin responder, el carrito o una compra. Solo dentro de las apps:
  un navegador no puede saber qué versión hay instalada. Una app anterior a la v1.5.3, que puede no sonar bloqueada, tampoco
  inicia un turno ni abre el local hasta actualizarse.
- **Actualización por dentro (desde v1.5.4, `AppUpdater`):** la página pide el archivo con
  `omnidrop-update://prepare?url=…&sha256=…` y la app contesta con `window.omnidropUpdate(estado)`: `true` (ya está en el
  teléfono), `null` (Android la está instalando) o `false` (no se pudo). El cartel sale recién con el archivo listo, y
  "Actualizar" es `omnidrop-update://install`, que solo vale con un toque de la persona. La app acepta únicamente archivos de
  las releases de este repositorio, con ese SHA-256, su mismo paquete y una versión mayor; Android exige además la misma firma.
  Instala encima, con la sesión y los datos, cierra la app y avisa "Ya está lista. Tocá para abrir".
  - La primera vez pide permitir "Instalar apps desconocidas". Desde Android 11 el teléfono cierra la app al darlo: al volver,
    la actualización sigue sola. Después, Android 12 o posterior no pregunta nada; los anteriores confirman cada vez.
  - Si el teléfono no lo acepta (algunos Xiaomi), abre su propio instalador con el archivo ya bajado. Si tampoco puede, el
    botón es la descarga de siempre. Las versiones anteriores a la v1.5.4 siempre descargan desde el navegador.
- Después de reiniciar el celular o actualizar la app, el servicio arranca solo
  si se confirma un turno o reparto vigente y hay permisos de ubicación.
- Xiaomi / Redmi / POCO: el asistente agrega un 5.º paso bloqueante,
  "Inicio automático", con botón directo y "Ya lo activé" (Android no deja
  comprobarlo desde la app).
- `allowBackup` está apagado: la credencial no viaja en respaldos.

## Abrir la app desde Pi Browser

El enlace `omnidrop-rider://start` abre la app si está instalada.

## Requisitos (Windows)

- Android SDK en `C:\android\SDK`.
- **JDK 21** (Eclipse Temurin 21); el JDK 25 de Android Studio no sirve para compilar.
- Desde R2 (v1.1.0) no hay parche manual: se quitaron las librerías
  `background-geolocation` y `local-notifications`, que ya no se usaban.

## Compilar el APK (Git Bash)

```bash
cd rider-companion
npm install
npx cap sync android
cd android
JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot" ANDROID_HOME="C:\android\SDK" ./gradlew assembleRelease --no-daemon
cd ..
mkdir -p dist
# Salen tres: android/app/build/outputs/apk/{customer,merchant,rider}/release/app-<rol>-release.apk
# El de Rider se publica como omnidrop-pi-rider.apk.
```

La firma usa el alias `omnidrop-gps` y el almacén `omnidrop-gps-release.jks`
en `~/.omnidrop-keys/`. La contraseña proviene de `OMNIDROP_SIGN_PASS` o de
la propiedad `password` en `signing.properties` de esa carpeta privada.
Respaldar ambos archivos en almacenamiento cifrado fuera del repositorio.

Para pasar de Debug a Release, desinstalar Debug y volver a vincular el teléfono.
Las siguientes actualizaciones deben conservar el certificado Release.

## Publicar el APK (GitHub Releases)

La web enlaza a los tres archivos de la release indicada en `RELEASE_TAG`
(`lib/omnidrop/android-apps.ts`); los README y las versiones viejas, a `releases/latest/download/`.
Para que funcione:

1. El repositorio debe ser **público**; si es privado, los riders no pueden descargarlo.
2. GitHub > Releases > "Draft a new release", crear una etiqueta nueva por versión
   (la vigente es `v1.5.4`); así `latest` apunta siempre a la última.
3. Adjuntar `omnidrop-cliente.apk`, `omnidrop-comercios.apk` y `omnidrop-pi-rider.apk` con esos
   nombres **exactos**, también los que no cambiaron.
4. Publicarla (no como pre-release: `latest` ignora borradores y pre-releases).

Los tres APK de una versión van en **la misma** release: `latest` es una sola.

Con GitHub CLI: `gh release create <etiqueta> <los tres archivos> --latest --title "OmniDrop Android <versión>"`.

## En el celular

1. Descargar e instalar el APK (permitir "instalar apps desconocidas").
2. En Pi Browser, Perfil del Rider > "2. Vincular este celular", tocar "Copiar"
   (debe decir "✅ Copiado") y pegar la credencial en la app. El código de 6
   letras tiene que coincidir en las dos pantallas.
3. Completar el asistente de 4 permisos de la app.
4. Xiaomi: el asistente pide **Inicio automático** (paso 5).

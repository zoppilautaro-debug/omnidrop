# OmniDrop π Rider (app Android compañera)

App Capacitor (`com.omnidrop.pi.rider`) que envía el GPS del rider con la
pantalla bloqueada y avisa con sonido cuando hay pedidos nuevos. Solo la necesitan los riders reales. Está aislada de la web:
Vercel la ignora (`.vercelignore`) y el `tsconfig.json` de la raíz la excluye.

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
- Al abrirse, Android verifica el turno con la credencial del dispositivo. Solo
  un turno activo o un pedido asignado en curso habilitan el servicio de ubicación.
  El enlace por sí solo no autoriza el GPS.
- Mientras trabaja, el servicio consulta el turno y los pedidos cada 5 segundos.
  Cuando el servidor confirma que ya no hay turno ni reparto, libera GPS,
  alarmas y bloqueo de CPU, quita la notificación y se detiene. La pantalla
  escucha eventos nativos sin temporizadores periódicos.
- Al reiniciar, solo se vuelve a comprobar un turno previamente activo. Si Android
  impide el arranque o falta red, abrí la compañera manualmente con conexión.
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

## Versión y arranque (R2, v1.1.0)

- La versión se ve en el encabezado de la app ("OmniDrop π Rider v1.1.0").
  Subir `versionCode` y `versionName` en `android/app/build.gradle` en cada APK nuevo.
- Después de reiniciar el celular o actualizar la app, el servicio arranca solo
  si hay credencial y ubicación "Permitir todo el tiempo".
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
JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot" ANDROID_HOME="C:\android\SDK" ./gradlew assembleDebug --no-daemon
cd ..
mkdir -p dist
cp android/app/build/outputs/apk/debug/app-debug.apk dist/omnidrop-pi-rider.apk
```

`dist/` y los `.apk` están ignorados por Git.

> El cambio de paquete (`app.omnidrop.rider` → `com.omnidrop.pi.rider`) hace
> que Android la vea como otra app: desinstalar la versión vieja.

## Publicar el APK (GitHub Releases)

La web enlaza a
`https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-pi-rider.apk`.
Para que funcione:

1. El repositorio debe ser **público**; si es privado, los riders no pueden descargarlo.
2. GitHub > Releases > "Draft a new release", crear una etiqueta nueva por versión
   (ej. `v1.1.0-rider`); así `latest` apunta siempre a la última.
3. Adjuntar `dist/omnidrop-pi-rider.apk` con ese nombre **exacto**.
4. Publicarla (no como pre-release: `latest` ignora borradores y pre-releases).

Con GitHub CLI: `gh release create v1.1.0-rider dist/omnidrop-pi-rider.apk --title "OmniDrop π Rider 1.1.0"`.

## En el celular

1. Descargar e instalar el APK (permitir "instalar apps desconocidas").
2. En Pi Browser, Perfil del Rider > "2. Vincular este celular", tocar "Copiar"
   (debe decir "✅ Copiado") y pegar la credencial en la app. El código de 6
   letras tiene que coincidir en las dos pantallas.
3. Completar el asistente de 4 permisos de la app.
4. Xiaomi: el asistente pide **Inicio automático** (paso 5).

# OmniDrop Rider (app Android compañera)

App Capacitor que envía el GPS del rider con la pantalla bloqueada (servicio en
primer plano) y avisa con sonido cuando hay pedidos nuevos. Está aislada de la
web: Vercel la ignora (`.vercelignore`) y el `tsconfig.json` de la raíz la excluye.

## Requisitos (Windows)

- Android SDK en `C:\android\SDK`.
- **JDK 21** (Eclipse Temurin 21). `@capacitor/local-notifications` 9 exige Java 21
  exacto; el JDK 25 de Android Studio no sirve para compilar.

## Paso manual obligatorio después de cada `npm install`

El plugin `@capacitor-community/background-geolocation` 1.3.2 usa
`proguard-android.txt`, que el Android Gradle Plugin 9 rechaza. Después de cada
`npm install` en esta carpeta, ejecutá una vez:

```bash
node -e "const fs=require('fs'),f='node_modules/@capacitor-community/background-geolocation/android/build.gradle';fs.writeFileSync(f,fs.readFileSync(f,'utf8').split('proguard-android.txt').join('proguard-android-optimize.txt'))"
```

No afecta al resultado: el plugin tiene `minifyEnabled false`. Si el build falla
con un error sobre `proguard-android.txt`, falta este paso.

## Compilar el APK de prueba (Git Bash)

```bash
cd rider-companion
npm install
# (paso manual de arriba)
npx cap sync android
cd android
JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot" ANDROID_HOME="C:\android\SDK" ./gradlew assembleDebug --no-daemon
```

El APK queda en `android/app/build/outputs/apk/debug/app-debug.apk` (Git lo ignora).

## En el celular

1. Instalar el APK (permitir "instalar apps desconocidas").
2. Permitir notificaciones y ubicación ("Mientras se usa la app").
3. Ajustes > Apps > OmniDrop Rider > Batería: **Sin restricciones**.
4. En Pi Browser, Perfil del Rider > "📱 Vincular celular", copiar la credencial
   y pegarla en la app.

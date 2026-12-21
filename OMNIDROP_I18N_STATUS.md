# OmniDrop π · Internacionalización del Cierre E

El selector incluye las 46 opciones solicitadas y conserva las 5 originales. El registro distingue chino simplificado y tradicional. El kurdo usa alfabeto latino. Árabe, hebreo, persa y urdu activan RTL en el documento.

## Alcance de la validación

Cada catálogo contiene las 1.736 claves de referencia. La última columna cuenta coincidencias exactas con el inglés, incluidas marcas y términos compartidos. El inglés es la referencia. La tabla mide los diccionarios y no el porcentaje de pantallas traducidas.

Se usó traducción automática de textos públicos de interfaz durante la preparación. Antes de declarar cobertura completa en el portal, revisar con hablantes de cada idioma las coincidencias, los términos de custodia y pago y los textos legales. Quedan textos fuera del catálogo, entre ellos contratos de alta en español e inglés, mensajes dinámicos y errores. La preferencia de idioma no traduce contenido de usuarios.

## Mantenimiento

1. Registrar el código, nombre nativo y dirección en `lib/i18n/languages.ts`. Revisar las variantes en `resolve.ts`.
2. Crear el catálogo en `lib/i18n/locales/` tomando como referencia `en.ts`. Conservar las marcas, los importes y los parámetros entre llaves.
3. Agregar el import dinámico en `loaders.ts` y actualizar las pruebas de cobertura. El proveedor mantiene inglés como respaldo, guarda la elección en `omnidrop_language` y carga los demás catálogos bajo demanda. La aplicación no llama a un servicio de traducción.
4. Probar el selector en cabecera, ajustes del Rider y páginas legales. Verificar la persistencia al recargar y alternar entre RTL y LTR con pantalla angosta.

```sh
node --no-warnings --experimental-strip-types --test scripts/test-i18n.mjs
node --no-warnings --experimental-strip-types scripts/check-i18n.mjs --json --details
./node_modules/.bin/tsc --noEmit --incremental false
node --no-warnings --test scripts/test-critical-rules.mjs
node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
pnpm build
```

## Catálogos

| Código | Idioma | Claves | Faltantes | Iguales al inglés |
| --- | --- | ---: | ---: | ---: |
| en | English | 1736 | 0 | 0 |
| es | Español | 1736 | 0 | 28 |
| zh | 简体中文 | 1736 | 0 | 4 |
| hi | हिन्दी | 1736 | 0 | 4 |
| ko | 한국어 | 1736 | 0 | 3 |
| pt | Português | 1736 | 0 | 13 |
| fr | Français | 1736 | 0 | 31 |
| de | Deutsch | 1736 | 0 | 29 |
| it | Italiano | 1736 | 0 | 6 |
| nl | Nederlands | 1736 | 0 | 24 |
| ca | Català | 1736 | 0 | 27 |
| id | Bahasa Indonesia | 1736 | 0 | 11 |
| ms | Bahasa Malaysia | 1736 | 0 | 13 |
| fil | Filipino | 1736 | 0 | 40 |
| vi | Tiếng Việt | 1736 | 0 | 6 |
| th | ไทย | 1736 | 0 | 3 |
| sw | Kiswahili | 1736 | 0 | 13 |
| ja | 日本語 | 1736 | 0 | 3 |
| zh-TW | 繁體中文 | 1736 | 0 | 3 |
| bn | বাংলা | 1736 | 0 | 5 |
| ne | नेपाली | 1736 | 0 | 6 |
| ml | മലയാളം | 1736 | 0 | 5 |
| ur | اردو | 1736 | 0 | 5 |
| ar | العربية | 1736 | 0 | 3 |
| he | עברית | 1736 | 0 | 6 |
| fa | فارسی | 1736 | 0 | 7 |
| ku | Kurdî | 1736 | 0 | 164 |
| tr | Türkçe | 1736 | 0 | 6 |
| af | Afrikaans | 1736 | 0 | 30 |
| ru | Русский | 1736 | 0 | 3 |
| uk | Українська | 1736 | 0 | 3 |
| bg | Български | 1736 | 0 | 5 |
| mk | Македонски | 1736 | 0 | 5 |
| sr | Српски | 1736 | 0 | 3 |
| hr | Hrvatski | 1736 | 0 | 15 |
| sl | Slovenščina | 1736 | 0 | 16 |
| pl | Polski | 1736 | 0 | 8 |
| cs | Čeština | 1736 | 0 | 16 |
| sk | Slovenčina | 1736 | 0 | 17 |
| hu | Magyar | 1736 | 0 | 14 |
| ro | Română | 1736 | 0 | 27 |
| sq | Shqip | 1736 | 0 | 14 |
| el | Ελληνικά | 1736 | 0 | 7 |
| ka | ქართული | 1736 | 0 | 9 |
| da | Dansk | 1736 | 0 | 33 |
| fi | Suomi | 1736 | 0 | 15 |
| sv | Svenska | 1736 | 0 | 22 |
| no | Norsk | 1736 | 0 | 23 |
| et | Eesti keel | 1736 | 0 | 13 |
| lv | Latviešu valoda | 1736 | 0 | 15 |
| lt | Lietuvių | 1736 | 0 | 8 |

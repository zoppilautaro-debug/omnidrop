# OmniDrop π · Plan de cabecera compacta en Pi Browser

**Base auditada** · main, 3dfce68 · 22 de diciembre de 2026  
**Estado** · Propuesta para Claude Code (Opus o Sonnet). Sin implementación ni pruebas en el teléfono en esta etapa.

## 1. Decisión recomendada

Conservar dos filas compartidas. La primera permite cambiar de rol. La segunda reúne marca, entorno y acceso a la cuenta. Quitar la tercera fila de preferencias en Customer, Merchant y Rider, incluso antes de iniciar sesión como operador. Mostrar el saldo del comprador exclusivamente en Customer entre esos tres roles. Mantener sin cambios la experiencia y las restricciones financieras de Admin.

La ciudad se consulta en el destino de entrega. El idioma se gestiona desde el perfil o la configuración de cada rol. La moneda de referencia se elige en My Profile. Usar los proveedores globales existentes para que un cambio se refleje sin recargar ni reiniciar un turno.

### Boceto a 360 px CSS

```text
Rider y Merchant
┌──────────────────────────────────────┐
│ Customer  │ Merchant  │ Rider        │  44–48
│ ◉ OmniDrop   Piloto Testnet    [⋯]   │  44
└──────────────────────────────────────┘
  Mapa, acceso o panel comercial

Customer
┌──────────────────────────────────────┐
│ Customer  │ Merchant  │ Rider        │  44–48
│ ◉ OmniDrop  Testnet  [Test-Pi 40.00] │  44
└──────────────────────────────────────┘
  Entregar en · dirección breve   [🛒]    44
  [ Buscar comercios o productos     ]    44
  Contenido
```

El boceto indica jerarquía y alturas objetivo. La insignia debe conservar el texto localizado de piloto. El saldo es ilustrativo. En Customer mantener ayuda y notificaciones accesibles desde My Profile o el menú de cuenta si no caben junto al carrito. No añadir otra fila fija. Mantener el encabezado de destino y búsqueda dentro del contenido desplazable de Inicio.

## 2. Evidencia y espacio vertical

Las capturas de Merchant Access y Rider muestran las mismas tres bandas desde aproximadamente y=147 hasta y=397. Son unos 250 píxeles de imagen, sin contar la barra del sistema ni la de Pi Browser. La tercera captura corresponde a Payments and earnings de Rider. El diagnóstico de Customer procede de su JSX. Las medidas CSS siguientes son estimaciones con raíz de 16 px, sin zoom, traducciones cortas y sin alerta de conexión. Medir en dispositivo antes de fijar cifras definitivas.

| Banda | Código actual | Altura estimada |
| --- | --- | --- |
| Roles | `components/omnidrop/app-header.tsx:151–275`. Contenedor sticky, inset superior, botones de mínimo 44, py-1 y borde. En Demo se agregan Admin y el menú Demo. | 53 px + inset |
| Marca, entorno y cuenta | `app-header.tsx:277–398`. Logo size-8, nombre e insignia apilados, botón de wallet y 6 px de padding arriba y abajo compartidos con la fila siguiente. | 44–48 px incluyendo ambos paddings |
| EN, USD, 1, MdP | `app-header.tsx:409–488`. El círculo de idioma fija el mínimo de 44 px. Se suman 6 de margen, 1 de borde y 6 de padding. | 57 px |
| Incidencias | `app-header.tsx:399–407,490–510`. Reintento de sincronización o confirmación de ciudad. | Variable, solo cuando corresponde |
| Inicio Customer | `customer-view.tsx:1778–1844`. Destino en dos líneas, tres acciones size-9, buscador con mt-2.5, icono de 20 y py-2. | Aproximadamente 90–100 px hasta terminar la búsqueda, según contenido |

En condiciones normales la parte fija suma unos 154–158 px CSS. En las dos imágenes la fila que se elimina ocupa unos 90 px de imagen. La meta es **88–96 px CSS para la cabecera común**, excluidos inset y alertas. El ahorro esperado ronda 57–70 px CSS. En 360 × 640, recuperar 60 px equivale al 9,4 % de la altura del viewport. El bloque de compra completo hasta la búsqueda debería quedar cerca de 190–200 px CSS. No reducir objetivos táctiles para alcanzar una cifra. Aceptar más altura con texto ampliado o traducciones largas.

### Por qué aparece en todos los roles

- `components/omnidrop/omnidrop-app.tsx:12–46` monta un único `<AppHeader roleTabs />` por encima del contenido y de PreviewAccessGate. El rol se elige con setRole. El encabezado permanece visible incluso en Merchant Access y Rider Access.
- `app-header.tsx:60–69,111–119` filtra Admin fuera de preview. La condición hideFinancialData protege modalidades de Admin. No distingue comprador de operador. El botón de cuenta incluye saldo y usuario, y controla el cierre global. Eliminar todo el botón dejaría al operador sin esa acción.
- `app/admin/page.tsx:26` también usa AppHeader, sin roleTabs. Proteger esta variante y el Admin de Demo explícitamente. No decidir el diseño analizando solo la URL, porque el rol cambia dentro de la misma página.
- `omnidrop-app.tsx:24–42` gestiona márgenes y el espacio inferior por rol. Mantener el mapa flexible, los márgenes negativos de las vistas y las áreas seguras. No compensar la nueva altura con una resta fija en el mapa.

## 3. Por qué USD y MdP parecen inactivos

### MdP · causa confirmada

En `app-header.tsx:448–488` el chip con pin, nombre corto y punto es un span. El select transparente que lo cubre se monta únicamente con previewMode. En una sesión Pi real de Testnet el chip carece de acción. El punto indica estado del mercado, no conectividad GPS. Su borde y forma de botón crean una expectativa falsa.

En `app-header.tsx:121–148,490–510`, switchCity restablece pedidos demo, guarda la ciudad, borra la dirección y recarga la página. En `lib/omnidrop/cities.ts:277–301`, ACTIVE_CITY se resuelve al cargar el módulo desde omnidrop_city o la ciudad por defecto. No trasladar esta operación destructiva al botón de dirección de Testnet. Revisar en QA la transición Demo → Testnet en el mismo navegador con ciudad guardada. Si se arrastra una ciudad de prueba, tratar el aislamiento de entornos por separado.

### USD · causa física sin confirmar

En `app-header.tsx:126–128,412–444` existe un select nativo controlado mediante currency y setCurrency. Se monta si se permite ver datos financieros y carece de disabled. El chevrón usa pointer-events-none. La altura h-7 equivale a 28 px y el icono no amplía el área. El control vecino con “1” es un input numérico independiente para la tasa, no un desplegable. No hay evidencia suficiente para atribuir el fallo al WebView, al z-index o a un bloqueo de Pi Browser.

**Protocolo de diagnóstico antes de sustituirlo**

1. En Testnet y en Demo medir el rectángulo de #omnidrop-currency y, si existe, #omnidrop-city. Probar centro, borde y flecha con un toque real. Registrar versión de Android y Pi Browser, ancho CSS, densidad, idioma y zoom.
2. Con depuración remota disponible, inspeccionar document.elementsFromPoint en cada punto, el elemento superior, overlays, pointer-events y el recorrido de pointerdown, click, focus, input y change. Revisar capas sticky, portales y el rectángulo del select transparente únicamente en Demo. No registrar datos de la cuenta.
3. Distinguir entre toque interceptado, selector nativo que no abre, mismo valor reelegido y cambio que no se refleja. Cambiar de USD a otra moneda y verificar el código, omnidrop_currency y un precio. USD y ARS comparten el símbolo $, por lo que el símbolo solo no identifica la moneda.
4. Comparar con Chrome Android. Si falla únicamente el selector nativo en Pi Browser, conservar el reemplazo propuesto mediante una lista accesible de botones de selección. Una prueba automatizada con selectOption por sí sola no demuestra que el desplegable móvil se abra.

## 4. Inventario funcional que debe conservarse

| Función | Origen y consumidores | Destino |
| --- | --- | --- |
| Idioma | `components/omnidrop/language-selector.tsx:20–60` contiene diálogo, búsqueda, reintento, nombres nativos y filas de 44 px. Hoy está en AppHeader y `rider-hub-sheets.tsx:567`. | Reutilizar el selector completo, sin duplicar la lista. |
| Preferencia global | `lib/i18n.tsx:20–55`, `lib/i18n/resolve.ts`, `lib/i18n/languages.ts`, `lib/i18n/loaders.ts`. Persistencia omnidrop_language, inglés por defecto, lang y dir en html. | Usar locale para los 51 idiomas y t para textos. El campo language es de compatibilidad bilingüe. |
| Moneda y tasa | `components/app-wrapper.tsx:34–44` monta CurrencyProvider. `lib/currency-context.tsx:13–52,89–149,166–181` inicia USD y recupera omnidrop_currency. La tasa manual vive en memoria por moneda. | My Profile → Preferencias. Reutilizar currencyCodes, currencyLabels y useCurrency. |
| Precios | `components/omnidrop/price.tsx:5–15` muestra Test-Pi y formatLocal(amount). También se usa en comercio y ganancias. | Mantener π principal. Identificar la referencia aproximada por código ISO. |
| Dirección y cobertura | `customer-view.tsx:1396–1406,1780–1794`. Deliver to abre openProfilePage("addresses"). El campo edita la dirección. La cobertura usa ACTIVE_CITY.name y maxRadiusKm. | Un único acceso al destino. Mantener dirección actual y cobertura distinguibles. |
| Zona Rider | `rider-view.tsx:1661,1716–1718,2068–2075`. Zona de reserva, radio de cobertura y filtros operativos. | Preservar funciones y validaciones. Seleccionar moneda o idioma no modifica la zona. |
| Comercio | `merchant-view.tsx:89–100,641–642,846–851,2576–2707`. El dueño ve Store. En counter el empleado solo ve Orders. | Idioma accesible para ambos sin habilitar otras pestañas ni datos financieros. |

### Reglas para π y la referencia local

El número “1” representa la estimación inicial de 1 USD por π en el proveedor de visualización. No se observó una fuente de tasas en vivo en este proveedor. El precio local resulta de multiplicar el importe π por la tasa seleccionada. El carrito tiene además un bloqueo de tasa de plataforma en `components/omnidrop/cart-sheet.tsx:99–130,201–202`. Son mecanismos distintos.

- Texto propuesto en Perfil: «Los precios están en π. El importe en tu moneda es una estimación. Cambiar la referencia no modifica el total en Test-Pi».
- Ejemplo de presentación con la tasa predeterminada: **π 2,50 · ≈ USD 2,50**. Adaptar separadores al locale y aislar cifras y códigos en RTL. En espacios estrechos permitir que la referencia pase a una segunda línea. Evitar truncar el total π.
- Conservar USD inicial y la preferencia guardada. No inferir moneda por idioma, ciudad o GPS. No cambiar importes de pedidos, comisiones, puntos, saldo, ganancias, cotización ni el pago Pi.
- Mostrar la tasa de referencia con unidad explícita y carácter estimativo. Para conservar el ajuste actual, plegarlo en «Ajustar estimación» dentro de Perfil. Usar borrador local, validar un número finito y positivo, aceptar separador decimal local y llamar a setRate solo al confirmar. Cancelar no cambia la tasa. Explicar que el ajuste se pierde al recargar. No convertir un campo vacío en cero.
- Respetar los permisos financieros de Admin y de empleados. No introducir referencias monetarias donde ya se ocultan.

## 5. Diseño por rol y estados especiales

### Merchant y Rider

1. Mantener el selector de rol con objetivos de 44 px y el resaltado de la pestaña activa. Conservar el menú Demo y los accesos autorizados.
2. Barra compacta con logo de 24–28 px, nombre, insignia de entorno y botón de cuenta de 44 × 44 px si corresponde. Ocultar saldo, icono de wallet y usuario del comprador en la barra y su etiqueta accesible. Mostrar identidad de sesión al abrir Cuenta. Conservar el cierre global, su estado ocupado y el aviso de cierre parcial.
3. Rider ya dispone de Settings → Language. Mantenerlo y probar su diálogo anidado. No duplicar el selector en el mapa o en Profile. Preservar turnos, pausas, GPS, alertas, ganancias, menú y botón Atrás.
4. Merchant dueño accede desde Store → Preferencias personales. El empleado usa Cuenta → Idioma, también accesible durante el login. En Demo sin sesión real ofrecer el acceso desde el menú Demo. No abrir la pestaña Store a empleados.
5. Mantener sincronización accesible, el indicador de entorno y el aviso con reintento tras 30 segundos. El aviso excepcional puede ocupar una línea adicional. No ocultarlo para cumplir el presupuesto de altura.

### Customer

1. Conservar saldo Test-Pi compacto en la segunda fila. Pasar el nombre completo al menú de cuenta. Ante falta de ancho usar el botón de cuenta con saldo completo dentro. No confundir el saldo de prueba con un pago de Mainnet.
2. Mantener Deliver to como única entrada de zona. Mostrar ciudad una sola vez en el resumen si ya forma parte de la dirección. Evitar alterar el texto guardado por el usuario. Si falta dirección, ofrecer «Elegir dirección» y la ciudad activa. Detallar cobertura y estado del piloto en Direcciones.
3. Conservar buscador, carrito y contador. Priorizar el destino y el carrito en 320–360 px. Si la fila desborda, trasladar ayuda y notificaciones al menú accesible de cuenta o Perfil, manteniendo sus avisos. Verificar que los destinos originales sigan abriendo la sección correcta.
4. En My Profile, inmediatamente después del saludo y antes de OmniDrop Plus, colocar Idioma y Moneda de referencia. Mostrar selección actual y abrir listas mediante filas completas de mínimo 44 px. Para moneda preferir un grupo de opciones en línea expandible, sin otra pantalla ni historial adicional. Usar controles radio accesibles, nombre y código, foco visible y selección inequívoca.
5. Solo en previewMode trasladar el cambio de ciudad al menú Demo o a Direcciones. Preferir el menú Demo por su alcance global. Mantener advertencia previa, confirmar o cancelar, reinicio demo y recarga solo tras confirmar. Si falla guardar la ciudad, no borrar la dirección ni los pedidos.

### Primera visita

Recomiendo no abrir un modal automático. Mantener el arranque inmediato. Ofrecer Idioma en Cuenta antes de autenticar y en el acceso de operador cuando esa cuenta no esté disponible. Como experimento opcional, mostrar una sugerencia descartable en el flujo normal de Inicio, debajo de la búsqueda, solo sin preferencia previa. Ocultarla al elegir idioma o descartarla. No asumir que inglés implica primera visita. Evitar otra barra fija, un permiso de ubicación o una pantalla bloqueante. Mantener inglés como respaldo y USD como referencia inicial.

## 6. Secuencia ejecutable para Claude Code

Trabajar desde main actualizado, revisar git status y diferenciar cambios preexistentes. Verificar los símbolos indicados porque las líneas pueden desplazarse. Ejecutar los bloques en orden. No modificar pagos, backend, autenticación, esquema, APK ni lógica de turnos. Mantener NAV-1/NAV-2. No publicar sin autorización.

| Bloque | Archivos exactos a editar en la siguiente etapa | Trabajo |
| --- | --- | --- |
| CAB-1 · Preferencias | `components/omnidrop/customer-view.tsx`, nuevo `components/omnidrop/customer-preferences.tsx` | Insertar preferencias en render de perfil, reutilizar LanguageSelector y construir el grupo de moneda y ajuste opcional. Mantener dirección y búsqueda en Home. |
| CAB-2 · Acceso por rol | `components/omnidrop/merchant-view.tsx`, `components/omnidrop/app-header.tsx` | Idioma en Store para dueño y acceso común de cuenta para empleado, Rider y operadores sin autenticar. Mantener la acción Demo. Si no puede abrirse Cuenta antes del login, incorporar el mismo selector en `components/omnidrop/preview-access-screen.tsx`. |
| CAB-3 · Cabecera | `components/omnidrop/app-header.tsx` | Derivar variante desde roleTabs y role. Separar cuenta de wallet y distinguir Admin. Mover ciudad al menú Demo con confirmación. Retirar la fila antigua solo después de verificar los destinos. Conservar inset superior una vez, sync y cierre global. |
| CAB-4 · Valores | `components/omnidrop/price.tsx` y, si se centraliza el formato, `lib/currency-context.tsx` | Marcar equivalencias aproximadas con código ISO, locale y RTL. Auditar los consumidores de Price antes de cambiar el formato compartido. No cambiar el contrato financiero. |
| CAB-5 · Traducción | `lib/i18n/locales/en.ts`, `lib/i18n/locales/es.ts` y los otros 49 archivos de `lib/i18n/locales/<locale>.ts` enumerados por LANGUAGE_OPTIONS en `lib/i18n/languages.ts` | Reutilizar claves existentes. Añadir las nuevas de cuenta, referencia, estimación, validación y ciudad con traducciones, mismos parámetros y respaldo inglés. No codificar etiquetas bilingües en JSX. |
| CAB-6 · Pruebas | `scripts/test-i18n.mjs` y nuevo `scripts/test-compact-header.mjs` | Cubrir preferencias y matriz por rol. Implementar pruebas de interfaz con el entorno de navegador disponible. No sustituir interacción real por búsquedas de cadenas. |

**Archivos de integración que deberían mantenerse intactos** dentro de `components/omnidrop/`: `omnidrop-app.tsx`, `rider-view.tsx`, `rider-hub-sheets.tsx`, `language-selector.tsx` y `cart-sheet.tsx`. Revisar también `components/app-wrapper.tsx`, `app/admin/page.tsx`, `app/globals.css`, `lib/omnidrop/cities.ts`, `lib/i18n.tsx`, `contexts/omnidrop-navigation-context.tsx` y `lib/omnidrop/navigation-stack.ts`. No crear proveedores por rol, reiniciar vistas con key dependiente del idioma ni instalar otro listener global de popstate.

## 7. Criterios de aceptación y pruebas

### Geometría y accesibilidad

- [ ] Medir antes y después con getBoundingClientRect en 320 × 568, 360 × 640, 390 × 844 y horizontal. Registrar alto de cada fila, inicio del mapa, primer campo de acceso y final del buscador. Descontar safe-area-inset-top y medir sin banners transitorios.
- [ ] Dos filas fijas como máximo en los tres roles en estado normal. Objetivo ≤96 px CSS con texto estándar en 360 px. Recuperar al menos 50 px frente a la base en las mismas condiciones. Mantener legibilidad con zoom de texto de 200 % aunque crezca la altura.
- [ ] Ningún control huérfano, invisible sobre otro, ni desplazamiento horizontal. Objetivos ≥44 × 44 px, etiquetas accesibles, foco visible, teclado, TalkBack y retorno del foco al disparador. No invalidar --omni-bottom-safe ni cubrir botones con el teclado.
- [ ] Comparar en Pi Browser físico y Chrome Android. Capturar Customer real, Merchant Access, Merchant dueño y empleado, Rider Access y Rider con turno activo. Verificar que el mapa use el espacio libre sin recortes o áreas grises.

### Flujos funcionales

- [ ] Testnet y Demo Local, rutas /, /merchant, /rider y /admin. Cambiar rol sin perder preferencias. Admin y soporte conservan restricciones. Wallet de cliente ausente en Rider y Merchant, incluida la pantalla de acceso.
- [ ] Abrir Cuenta, probar cierre de sesión correcto y parcial en entorno de prueba. Forzar pérdida de sync por más de 30 segundos y recuperar con Reintentar. Mantener menú Demo y reinicio con confirmación.
- [ ] Elegir USD → ARS → otra referencia, recargar y volver a USD. Verificar que solo varíe la equivalencia. Probar almacenamiento bloqueado, tasa temporal inválida y cancelación. Comparar importes π de producto, carrito, comercio y ganancias antes y después. No efectuar pagos reales.
- [ ] Testnet permite editar dirección sin cambiar ciudad ni reiniciar datos. Demo permite cancelar un cambio sin efectos y confirmar un cambio explícito. Comprobar que dirección, ciudad, radio y zonas de Rider sigan siendo coherentes.
- [ ] Recorrer los 51 idiomas con el selector. Verificar búsqueda, carga diferida, error y reintento, persistencia y textos largos. Probar ar, he, fa y ur en RTL y retorno a español o inglés. Mantener filas de idiomas alineadas a la izquierda, importes aislados y orden lógico de foco.
- [ ] NAV-1/NAV-2 en Rider. Abrir Mapa → Menú → Settings → Idioma. Atrás debe cerrar solo la capa superior, sin dobles saltos ni entradas fantasma. Probar ×, Escape y gesto físico, además de la protección de salida. Cambiar idioma no debe finalizar turnos, interrumpir GPS, perder acceso ni alterar Payments and earnings. Si el diálogo anidado falla, resolverlo con la pila existente y una prueba de regresión antes de liberar.
- [ ] Comprobar My Profile → Preferencias → volver, y que la búsqueda, ayuda, avisos y carrito mantengan su estado. No asumir que Customer y Merchant tienen toda la cobertura NAV de Rider.

### Verificación técnica para la implementación futura

```bash
./node_modules/.bin/tsc --noEmit --incremental false
node --no-warnings --test scripts/test-critical-rules.mjs
node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
node --no-warnings --experimental-strip-types --test scripts/test-i18n.mjs
node --no-warnings --experimental-strip-types scripts/check-i18n.mjs
node --no-warnings --experimental-strip-types --test scripts/test-compact-header.mjs
pnpm build
git diff --check
```

El sexto comando corresponde al nuevo archivo de CAB-6. Entregar resultados reales, capturas comparables y mediciones por rol. Separar los resultados automatizados de la validación física. No declarar resuelto el toque de USD en Pi Browser hasta verificarlo en el teléfono.

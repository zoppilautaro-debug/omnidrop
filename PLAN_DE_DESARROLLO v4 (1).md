# PLAN DE DESARROLLO — OMNIDROP (HACKATHON PI NEXT)

- **Proyecto:** OmniDrop (PWA hiperlocal de Quick Commerce y Delivery nativa para Pi Network)
- **Competencia:** Hackathon Pi Next (Entrega oficial: 5 de enero de 2027)
- **Stack Base:** Devin Desktop + Roo Code (DeepSeek) + GitHub + Vercel + Supabase + Portal `develop.pi`

---

## Etapa 1 — Diagnóstico, Limpieza y Respaldo (ACTUAL)
- Leer estructura completa del proyecto sin tocar código.
- Localizar y proteger `Pi.init`, `Pi.authenticate` y `Pi.createPayment`.
- Cambiar el título de página de `"Made with App Studio"` a `"OmniDrop"`.
- Crear `.env.example` y `.env.local` (preparado para API Key de `develop.pi`).
- Verificar compilación local y subir respaldo con `git commit` + `git push`.

## Etapa 2 — Internacionalización (i18n) y Reglas por País
- Detección automática de idioma (`i18next`: ES, EN, VI, ZH, PT, KO) + selector manual en barra superior.
- Selector de país y moneda local de referencia.

## Etapa 3 — Base de Datos Real en Supabase
- Crear tablas en PostgreSQL (Supabase):
  - `users` (identidad Pi, rol/estado del actor, `kyc_verified`, `loyalty_points`)
  - `countries_config` (moneda y reglas vigentes: tarifa base, tarifa por km y comisión predeterminada)
  - `platform_settings` (porcentaje global de plataforma, vigencia y versión por mercado)
  - `merchants` (ubicación GPS, enlace a Map of Pi y porcentaje de comisión particular, si aplica)
  - `products` (precios en moneda local)
  - `orders` (estado actual, importes y reglas aplicadas como snapshot, hashes de transacción)
  - `order_events` (historial append-only de cambios de estado y acciones administrativas)

## Arquitectura actual y reglas para integrar el Módulo 4
- Hoy existe una sola ruta de aplicación: `/` (`app/page.tsx`). `app/layout.tsx` envuelve las rutas con `AppWrapper`; ahí viven los contextos globales de autenticación Pi, idioma y moneda.
- Cliente, Comercio y Repartidor no son rutas ni roles de autorización: son vistas que alterna `BottomNav` mediante el estado React `role` (`customer`, `merchant`, `rider`) de `OmnidropProvider`. `OmnidropApp` monta ese proveedor y presenta una vista a la vez.
- El estado de pedidos, carrito y saldo se concentra en `lib/omnidrop/store.tsx`; catálogo, productos, pedidos semilla y constantes de precios están en `lib/omnidrop/data.ts`. El ciclo de pedido actual es `new` → `ready` → `delivered`, con `claimed` como indicador de asignación al repartidor.
- En modo autenticado, `OmnidropProvider` carga y guarda el blob del usuario con `pi.userState.get/set`, bajo la clave `omnidrop`; `lib/pi.ts` conecta esa API con el backend de App Studio. El blob incluye carrito, saldo y pedidos, pero no el rol activo. No se usa `localStorage`. En modo Vista Previa se usan datos semilla en memoria y no se sincronizan con Pi.
- Moneda e idioma viven en `CurrencyProvider` e `I18nProvider`, dentro de `AppWrapper`; sus selecciones actuales son estado de cliente en memoria, no configuración persistente. Las monedas son USD, ARS, EUR, BRL y MXN con tasas de demostración. Productos y tarifa de envío se calculan hoy en Test-Pi; la conversión local en `Price` es de presentación, no una regla de cobro.

## Módulo 4 — Torre de Control / Super Admin (`/admin`)
- **Ruta y separación:** crear la ruta Next.js `app/admin/page.tsx`, dentro del `RootLayout` y la autenticación global ya existente. Mantener el panel fuera de `BottomNav` y no añadir `admin` a `Role`: ese tipo y `OmnidropContext` son para el flujo operativo de los tres módulos actuales. El panel tendrá su propio acceso a datos/estado administrativo; no reutilizará el estado personal de pedidos de `OmnidropProvider` como fuente global.
- **Autorización:** la sesión Pi identifica a la persona, pero la visibilidad de la ruta no equivale a permiso de Super Admin. Validar el rol administrativo en servidor/API y aplicar autorización/RLS en Supabase para cada operación; no confiar solo en ocultar componentes en el cliente.
- **Parámetros dinámicos, por mercado y con vigencia/versionado:**
  - Porcentaje global de comisión de plataforma.
  - Tarifa base del repartidor y tarifa por kilómetro; total de envío calculado como base + distancia × tarifa/km.
  - Porcentaje de comisión por comercio, con valor predeterminado del mercado y configuración particular cuando corresponda.
  - Validar rangos/unidades y registrar quién cambió cada valor, cuándo entra en vigor y cuál era la versión anterior. Definir explícitamente si la comisión particular reemplaza o se suma a la global antes de habilitar liquidaciones.
- **Gestión de actores:** buscar y consultar clientes, comercios, repartidores y administradores; activar/suspender cuentas, asignar roles autorizados y editar perfiles operativos. Usar el identificador Pi estable, conservar el historial de cambios y limitar datos personales a lo necesario.
- **Auditoría de pedidos:** buscar por ID, actor/comercio, estado y fecha; mostrar la secuencia de estados y eventos con actor, fecha, valor anterior/nuevo y motivo. Registrar cambios administrativos, comisión/tarifa aplicadas, importes, distancia y referencias/hash de pago cuando existan. El registro de auditoría será append-only y no reemplazará el estado actual de `orders`.
- **Consistencia financiera:** cada pedido debe conservar un snapshot de moneda, precios, distancia, tarifa base/km y porcentajes utilizados al confirmarse. Cambiar una regla afecta pedidos futuros, no recalcula pedidos existentes. Mantener Test-Pi como unidad de pago; las monedas locales actuales son solo visualización hasta que se implemente un rate lock real.
- **Persistencia e integración:** la fuente global del panel será Supabase/API con políticas de acceso, no el estado React por usuario de Pi. Extender `countries_config`, `platform_settings`, `merchants`, `users`, `orders` y `order_events` de la Etapa 3; conservar `pi.userState` para los datos personales del prototipo hasta migrar explícitamente esos flujos. No introducir `localStorage` como fuente de verdad ni modificar los puntos de entrada del SDK Pi.

## Etapa 4 — Rate Lock y Liquidación Instantánea a Tres Bandas
- Conversión desde moneda local a Pi con bloqueo de tasa (`Rate Lock`) de 10 minutos al pagar.
- Tomar las tarifas y comisiones vigentes del mercado/comercio y congelarlas en el snapshot del pedido; auditar toda liquidación contra esos valores.
- Custodia `User-to-App` y dispersión automática `App-to-User` al marcar el pedido como `Entregado`:
  - 100% del valor del producto al comercio.
  - 100% del costo de envío al repartidor.
  - Micro-comisión retenida por OmniDrop.
- Descarga de comprobante de liquidación en PDF/CSV.

## Etapa 5 — Mecánicas Ganadoras e Interoperabilidad Pi
- **Split Bill:** Pagar pedido entre varios usuarios mediante enlace o código QR.
- **Lealtad:** Acumulación y canje de puntos por pedido.
- **Privacidad KYC:** Chat interno dentro de la app ocultando teléfonos y datos personales.
- **Ecosistema Pi:** Deep links directos hacia Map of Pi y botón de reseña hacia Fireside Forum.

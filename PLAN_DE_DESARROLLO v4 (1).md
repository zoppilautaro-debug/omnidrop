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
  - `users` (`kyc_verified`, `loyalty_points`)
  - `countries_config` (tarifa base, tarifa por km y micro-comisión)
  - `merchants` (ubicación GPS y enlace a Map of Pi)
  - `products` (precios en moneda local)
  - `orders` (estados en tiempo real y hashes de transacción)

## Etapa 4 — Rate Lock y Liquidación Instantánea a Tres Bandas
- Conversión desde moneda local a Pi con bloqueo de tasa (`Rate Lock`) de 10 minutos al pagar.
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

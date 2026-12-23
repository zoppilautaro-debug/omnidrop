# OmniDrop π — instrucciones para agentes

## Producto
App de delivery hiperlocal, compras rápidas y mandados dentro de Pi Browser. Piloto: Mar del Plata, Argentina.
Experiencias: Cliente · Comercio (Dueño / Mostrador) · Rider · Admin (Propietario / Soporte).
Diseño mobile-first para el visor vertical de Pi Browser.

## Mapa del proyecto (no hay carpeta `src/`)
- `app/` — rutas Next.js App Router: `/` (`page.tsx`) y `/admin` (`admin/page.tsx`).
- `components/omnidrop/` — vistas por rol (`customer-view`, `merchant-view`, `rider-view`, `control-tower-view`) y piezas compartidas. `components/ui/` — primitivas UI.
- `contexts/` — autenticación Pi, configuración de plataforma, operaciones de comercio y rider, subcuentas.
- `lib/omnidrop/` — estado central (`store.tsx`), tipos y datos demo (`data.ts`), cálculos (`financials.ts`).
- `lib/pi.ts`, `lib/pi-payment.ts`, `lib/system-config.ts` — integración Pi. `lib/i18n.tsx` — textos.
- Stack: Next.js 15, React 19, TypeScript estricto, Tailwind 4, Leaflet/OSM, pnpm.

## Referencias
- Documentos maestros vigentes: `MASTER_PLAN_ACTUALIZADO.md` (plan), `AUDITORIA_ACTUALIZADA.md` (estado del código) y `CHECKLIST_MAINNET.md` (pendientes para Mainnet).
- Auditoría: `OMNIDROP_PASO_01_BASELINE.md`. Es **histórica**: no prueba el estado actual; verificar contra el código.
- Reglas del fundador: `roorules.txt` (siguen vigentes).
- `PLAN_DE_DESARROLLO v4 (1).md` y `00_AUDITORIA_CODIGO.md` son referencias antiguas.

## Forma de trabajo
- Un bloque por vez. Implementar solo con autorización explícita del fundador para ese bloque.
- Ciclo: diagnóstico sin editar → ejecución acotada → control de calidad → commit/checkpoint **solo si el fundador lo autoriza**.
- El paso "Commit en Git" de `roorules.txt` requiere autorización explícita del fundador en cada bloque. Nunca hacer commits automáticos. (Aclaración autorizada por el fundador; `roorules.txt` no se modifica.)
- Inspeccionar antes de editar. Preservar cambios ajenos y trabajo sin commitear.
- Registro de estado en cada bloque:
  - Antes de editar: guardar el estado de Git (`git --no-optional-locks status --porcelain --untracked-files=all`) y hashes SHA-256 de los archivos modificados y no rastreados, excluyendo secretos (`.env*`), sin mostrar su contenido.
  - Al terminar: comparar contra ese registro inicial.
  - Informar por separado los cambios previos (deben seguir idénticos) y los cambios hechos en el bloque.
  - `git diff --stat` solo no prueba que los cambios anteriores se conservaron.
- No hacer mejoras fuera del alcance del bloque.
- Si hay contradicciones entre instrucciones, código o documentos: detenerse y explicar.
- Si dos intentos de reparación fallan: detenerse y diagnosticar.
- No avanzar automáticamente al siguiente bloque.

## Prohibido sin autorización
- Descartar trabajo: `reset`, `clean`, `restore`, `checkout` de archivos, `stash`, borrar archivos.
- `commit`, `push`, instalar o actualizar dependencias.
- Leer, mostrar o enviar secretos (`.env.local`, claves, tokens).
- Detener o reiniciar `pnpm dev`.

## Pi y pagos
- No modificar `Pi.init`, `Pi.authenticate` ni `Pi.createPayment` sin autorización explícita. Preservar e inspeccionar la integración existente.
- No asumir que `Pi.createPayment` existe (la auditoría no lo encontró).
- Distinguir demo local (saldo simulado de demo, localStorage, PIN demo) de seguridad y pagos reales. Ocultar botones no es autorización.
- Conservar los precios en moneda local y el Rate Lock existentes.
- La liquidación a tres bandas (comercio, rider, plataforma) es un objetivo por diseñar y verificar, no una capacidad financiera real demostrada. Hoy son cálculos locales.
- No prometer escrow, liquidación instantánea ni reparto atómico.

## Comprobaciones
- Al cambiar código, TypeScript es obligatorio, sin generar archivos:
  `./node_modules/.bin/tsc --noEmit --incremental false`
  (`tsconfig.tsbuildinfo` ya no está versionado: está en `.gitignore` desde el 01/12/2026; no incluirlo en commits).
- No ejecutar `next build` mientras pueda interferir con `pnpm dev`.
- Pruebas: `node --no-warnings --test scripts/test-critical-rules.mjs` (8 reglas críticas) y las simulaciones del servidor
  `node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs` (Supabase y Pi simulados, sin red).
- ESLint no está instalado y no hay pruebas de pantalla. TypeScript y las simulaciones no prueban que algo esté listo para producción.

## Informe final
Corto y comprensible para un fundador no programador: qué cambió en palabras simples, archivos tocados, pruebas y resultados, limitaciones, qué probar visualmente. Luego detenerse.

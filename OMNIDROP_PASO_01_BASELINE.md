# OmniDrop — Paso 01: Baseline de auditoría (solo lectura)

**Fecha:** 28/11/2026
**Rama:** `main`, HEAD `7ba58cf`, sincronizada con `origin/main`, sin stash.
**Alcance:** inspección de lectura. No se modificó código, configuración ni Git; no se detuvo `pnpm dev`; no se instalaron dependencias ni se ejecutaron pagos.

---

## 1. Comprobaciones ejecutadas

| Comprobación | Resultado |
|---|---|
| `git status`, `diff`, `log`, `stash list` | La rama `main` está al día con `origin/main` y no hay stash. |
| `tsc --noEmit --incremental false` | **0 errores.** El hash MD5 de `tsconfig.tsbuildinfo` es el mismo antes y después, así que no se escribió. |
| `pnpm lint` | **No se pudo ejecutar.** El script existe, pero ESLint no está instalado y fallaría. |
| `next build` | **No se ejecutó.** Escribe en `.next/` y podría chocar con `pnpm dev`. |
| Tests | No hay ningún test en el proyecto. |

## 2. Cambios sin commitear al momento de la auditoría

Son 8 archivos, con 353 líneas agregadas y 179 borradas. No se tocaron.

- **`lib/omnidrop/store.tsx` y `lib/omnidrop/data.ts`:** campos nuevos `pickupQrToken` y `claimedByRiderId`, validación opcional de PIN/QR al retirar y dirección por defecto "Güemes, Mar del Plata, Argentina".
- **`contexts/merchant-operations-context.tsx`:** función nueva `getApprovedPromotions()`.
- **`components/omnidrop/customer-view.tsx`:** el banner de Mandados Express pasa al header y las promociones usan `getApprovedPromotions`.
- **`components/omnidrop/control-tower-view.tsx`:** barra inferior fija para Admin.
- **`components/omnidrop/merchant-view.tsx`:** solo agrega el import de React.
- **`00_AUDITORIA_CODIGO.md` y `tsconfig.tsbuildinfo`:** también modificados.

## 3. Hallazgos

### Prioridad alta

1. **Dos campos nuevos se pierden al recargar.** `parseSaved` solo conserva una lista fija de campos (`lib/omnidrop/store.tsx:910-988`), y `pickupQrToken` y `claimedByRiderId` no están en ella.
2. **El reducer nunca valida el PIN.** `components/omnidrop/rider-view.tsx:963` llama a `confirmPickup(order.id)` sin pasar PIN. Además, el tipo del contexto (`lib/omnidrop/store.tsx:1056`) no tiene el parámetro `options`. Hoy el PIN solo se controla en la interfaz.
3. **El QR del comercio no usa el token nuevo.** El QR (`components/omnidrop/merchant-view.tsx:165-170`) guarda un JSON con el PIN, no `pickupQrToken`. Y el token es fácil de adivinar: `OMNI-QR-{id}-{pin}`.
4. **El build no frena ante errores.** `next.config.mjs` tiene activados `ignoreBuildErrors` e `ignoreDuringBuilds`, así que un deploy en Vercel no detectaría errores de tipos ni de lint.

### Prioridad media

5. **La barra inferior de Admin tiene tres problemas:**
   - Tapa el final del contenido, porque `main` solo deja `pb-6` o `pb-8` de margen inferior.
   - No tiene acceso a la sección "Equipo".
   - Le muestra "Comisiones" a Soporte, aunque esa sección está oculta para ese rol.
6. **Retroceso de accesibilidad en el banner Express.** Antes era un `<button>`; ahora es un `<article role="button">` sin `tabIndex` ni manejo de teclado.
7. **Liberar un pedido deja el rider anterior.** La acción `release` no limpia `claimedByRiderId` (`lib/omnidrop/store.tsx:627-633`).
8. **La configuración por entorno no se usa:**
   - `lib/system-config.ts` fija `SANDBOX: false`, mientras `.env.example` dice `true`.
   - El código no lee ningún `process.env`.
   - `.env.local` todavía tiene los valores de ejemplo (no se leyeron ni mostraron los valores).
9. **Función duplicada.** `getPickupPin`, con un cálculo de respaldo fijo (`id*7919`), está copiada en `merchant-view.tsx` y en `rider-view.tsx`.
10. **`00_AUDITORIA_CODIGO.md` quedó desactualizado.** Dice "working tree limpio", y no es así. También dice que en vista previa se sigue llamando a `pi.userState.set`, y eso ya está corregido: `act()` sale antes en vista previa (`lib/omnidrop/store.tsx:1249-1254`).

### Prioridad baja

11. **Código sin usar en `customer-view.tsx`:** el import `Bike` y la variable `promotions`.
12. **`tsconfig.tsbuildinfo` está versionado** y no figura en `.gitignore`.
13. **`pnpm-workspace.yaml` tiene `allowBuilds` sin definir:** dice literalmente "set this to true or false".
14. **Detalles menores:**
    - `geist` está pedido como `"latest"`.
    - El paquete todavía se llama `pi-network-app`.
    - Quedan `console.log` de depuración en `contexts/pi-auth-context.tsx`.
15. **Archivos muy grandes:**

    | Archivo | Líneas |
    |---|---|
    | `components/omnidrop/rider-view.tsx` | 2301 |
    | `lib/omnidrop/store.tsx` | 2015 |
    | `components/omnidrop/merchant-view.tsx` | 1667 |
    | `components/omnidrop/customer-view.tsx` | 1591 |
    | `lib/i18n.tsx` | 1540 |

## 4. Reglas de `roorules.txt`

- `Pi.init` (`contexts/pi-auth-context.tsx:258`) y `Pi.authenticate` (`lib/pi.ts:123`) están intactos.
- `Pi.createPayment` no aparece en ninguna parte del código, así que todavía no hay pagos Pi reales.

## 5. Pendiente

Ningún hallazgo fue corregido. Cualquier corrección requiere autorización explícita.

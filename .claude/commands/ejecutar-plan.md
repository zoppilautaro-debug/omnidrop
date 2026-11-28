---
description: Ejecutar un bloque de OmniDrop aprobado por el fundador, con el contrato estándar
---

# Ejecutar un bloque aprobado

Esta plantilla **no autoriza ninguna tarea por sí sola**. Solo se usa con un bloque concreto que el fundador aprobó.

Bloque recibido:

$ARGUMENTS

## Antes de empezar
1. Comprobar que el bloque trae las siete secciones de abajo. Si falta alcance, autorización o criterio de aceptación: preguntar y detenerse.
2. Seguir `CLAUDE.md`. Si el bloque contradice `CLAUDE.md`, `roorules.txt`, el master plan o el código: explicar la contradicción y detenerse.
3. Registrar el estado inicial antes de editar: `git --no-optional-locks status --porcelain --untracked-files=all` y hashes SHA-256 de los archivos modificados y no rastreados. Excluir secretos (`.env*`) y no mostrar su contenido.

## Contrato del bloque

**OBJETIVO** — Un resultado concreto.

**LEER** — Archivos relevantes. Se pueden inspeccionar las dependencias necesarias.

**MODIFICAR/CREAR** — Alcance autorizado. Nada fuera de esta lista.

**LÓGICA** — Reglas que deben cumplirse.

**ACEPTACIÓN** — Pruebas y resultados esperados.

**NO HACER** — Restricciones particulares del bloque.

**SALIDA** — Lo que hay que entregar (ver abajo).

## Durante la ejecución
- Diagnóstico sin editar → ejecución acotada → control de calidad.
- No hacer mejoras ajenas al bloque ni reescribir vistas completas sin necesidad.
- Si cambia código: `./node_modules/.bin/tsc --noEmit --incremental false`.
- Si dos intentos de reparación fallan: detenerse y diagnosticar.

## Salida
- Resultado en palabras simples.
- Archivos cambiados.
- Pruebas ejecutadas y sus resultados.
- Limitaciones y pruebas visuales que puede hacer el fundador.
- Comparar contra el registro inicial y separar:
  - Cambios previos al bloque: deben seguir idénticos (mismos hashes).
  - Cambios hechos en el bloque: solo en los archivos autorizados.
- `git diff --stat` solo no alcanza como prueba de que los cambios anteriores se conservaron.

Después, **detenerse**. Checkpoint o commit únicamente con autorización explícita del fundador (también el "Commit en Git" de `roorules.txt`). No avanzar al siguiente bloque.

# OMNIDROP π — MASTER PLAN DE CONTINUIDAD Y EJECUCIÓN

## 1. Propósito

Este documento define cómo continuar OmniDrop π de manera ordenada,
preservando el trabajo existente y evitando cambios grandes sin pruebas.

Es un documento de planificación:
no demuestra por sí solo qué está implementado en el repositorio.

Antes de cambiar código, contrastar las instrucciones con los archivos
actuales y con OMNIDROP_PASO_01_BASELINE.md.

No implementar todas las fases juntas.
Cada bloque necesita autorización del fundador.

---

## 2. Producto y contexto

OmniDrop π es una app de delivery hiperlocal, compras rápidas
y mandados dentro de Pi Browser.

Piloto previsto: Mar del Plata, Argentina.

Experiencias:
- Cliente.
- Comercio: Dueño y Mostrador.
- Rider.
- Admin: Propietario y Soporte.

Arquitectura declarada:
Next.js, React, TypeScript, Tailwind, Leaflet/OSM y pnpm.

Carpetas:
app/, components/, contexts/, hooks/, lib/.
No asumir src/.

Ruta local declarada:
d:\Desktop\aplicacion pi\clone github\omnidrop

La visión es global, pero la activación operativa debe ser local
y controlada, comenzando por un piloto acotado.

---

## 3. Dinámica de trabajo

### Fundador
Dirige por voz, aprueba objetivos y realiza pruebas de uso.
No tiene que interpretar solo solicitudes técnicas desconocidas.

### IA arquitecta externa
- Define decisiones y bloques.
- Prepara prompts acotados.
- Revisa informes y código compartido.
- Investiga requisitos externos cuando corresponde.

No tiene acceso directo al repositorio.
No debe afirmar haber verificado archivos que no recibió.

### Claude Code
Ejecutor principal en VS Code.
El fundador ya contrató Claude Pro e instaló la extensión oficial.

### Copilot
Respaldo cuando Claude no esté disponible.
Nunca editar simultáneamente con Claude los mismos archivos.

No se ha demostrado qué modelo rinde mejor en este repositorio.
No asumir un modelo concreto por recomendaciones anteriores.

### Permisos
- Plan: inspección y preparación.
- Manual: operaciones sensibles o que necesitan acompañamiento.
- Automático: bloques locales acotados, después de preservar el trabajo.

El modo Automático no sustituye backups ni criterios de aceptación.
No usar permisos sin restricciones para avanzar más rápido.

---

## 4. Estado conocido del repositorio

Fuente: informe de Claude Code, fechado 28/11/2026.
La IA externa no inspeccionó directamente el código.

Rama declarada: main.
HEAD declarado: 7ba58cf.
Hay modificaciones locales sin commit.

IMPORTANTE:
El commit no representa por sí solo el código auditado.
El baseline incluye cambios locales.

### Verificaciones informadas
- TypeScript: 0 errores.
- No hay tests.
- Lint no pudo ejecutarse.
- Build no se ejecutó para evitar interferir con pnpm dev.

### Mejoras presentes, según el informe
- Promociones del cliente consumen promociones aprobadas.
- Mutaciones preview evitan pi.userState.set.
- Existen campos pickupQrToken y claimedByRiderId.

### Problemas principales informados
- Esos dos campos se pierden al restaurar datos.
- La llamada de retiro puede omitir el PIN.
- La validación no es obligatoria en el estado central.
- El QR del comercio no utiliza coherentemente el token nuevo.
- El token actual es predecible.
- La liberación deja la identidad del rider anterior.
- Configuración de build permite ignorar errores.
- Navegación Admin tiene problemas de espacio, acceso y rol.
- Banner Express perdió accesibilidad de teclado.
- Hay cálculo de PIN duplicado.
- Hay archivos grandes y detalles de mantenimiento.
- No existe Pi.createPayment según la auditoría.

### Pendientes de comprobación
- Sincronización entre / y /admin.
- Dirección exacta utilizada en checkout y mostrada al rider.
- Restricciones después del retiro.
- Autorización real de roles.
- Comportamiento de cancelaciones y devolución de saldo.

No asumir valores de .env.local:
el informe no aporta evidencia suficiente para esa conclusión.
No mostrar ni enviar secretos.

---

## 5. Principios de arquitectura acordados

1. Pedido, asignación al rider, custodia y pago son conceptos distintos.
2. Liberar trabajo no borra quién estuvo asignado anteriormente.
3. Después del retiro corresponde relevo, incidente o devolución;
   no liberación normal.
4. Entrega confirmada no implica liquidación financiera completada.
5. Pago anticipado no debe llamarse escrow sin verificar el mecanismo.
6. localStorage puede servir para demo, no como autoridad financiera.
7. Ocultar botones no es autorización de producción.
8. Una denuncia o fotografía no demuestra por sí sola fraude.
9. La IA de soporte propone; el backend autoriza.
10. Construir inicialmente un monolito modular, no microservicios.
11. Identificar claramente funciones simuladas.
12. Preferir un circuito pequeño y recuperable antes que muchas
    funciones incompletas.

---

## 6. FASE 0 — PRESERVAR EL TRABAJO

Objetivo:
tener un punto de retorno antes de modificar la app.

Acciones:
- Revisar estado actual de Git.
- Identificar modificaciones existentes y archivos nuevos.
- Acordar con el fundador el método de preservación:
  backup y/o checkpoint local en Git.
- Revisar qué se incluiría antes de guardar un commit.
- Excluir secretos, .env, dependencias y archivos generados.
- No hacer push sin autorización.

No usar reset, clean, restore o comandos que descarten trabajo.

Criterio de salida:
el fundador sabe dónde está la copia y cómo recuperar el estado previo.

---

## 7. FASE 1 — PREPARAR EL FLUJO DE LOS AGENTES

Objetivo:
estandarizar instrucciones y reducir exploraciones repetidas.

Crear o integrar, sin sobrescribir archivos existentes:
- CLAUDE.md.
- .claude/commands/ejecutar-plan.md.

Contenido:
- Mapa breve del proyecto.
- Restricciones.
- Método de inspección y pruebas.
- Formato de informe.
- Regla de detenerse ante contradicciones.

No incluir toda la conversación en CLAUDE.md.
No instalar Context7 todavía por defecto.
Verificar su utilidad y configuración cuando una integración lo requiera.

Criterio de salida:
los agentes reciben instrucciones consistentes y breves.

---

## 8. FASE 2 — REPARAR EL NÚCLEO LOCAL

Ejecutar en bloques separados.

### 2A. Persistencia
Conservar pickupQrToken y claimedByRiderId al guardar/restaurar.
Validar datos y compatibilidad con estados anteriores.
No regenerar silenciosamente una credencial activa al recargar.

Aceptación:
los campos sobreviven a la recarga sin romper datos anteriores.

### 2B. Retiro obligatorio
Inspeccionar el recorrido:
Mostrador → Rider → función del contexto → reducer.

La transición debe rechazar credencial incorrecta u omitida.
Definir una representación coherente del comprobante.
Eliminar respaldos predecibles o duplicados cuando corresponda.

Aceptación:
PIN omitido e incorrecto no permiten retiro;
el correcto permite una sola transición válida.

Esto mejora la demo local:
la protección real frente a usuarios maliciosos requiere backend.

### 2C. Asignación y custodia
Separar rider actual de historial previo.
No borrar evidencia al liberar.
Comprobar y restringir liberación después del retiro.

Aceptación:
liberar antes del retiro permite nueva asignación;
después del retiro no devuelve ficticiamente la mercadería al comercio.

### 2D. Recorrido compartido
Verificar y corregir, si corresponde:
- Dirección.
- Sincronización / y /admin.
- Promociones.
- Cancelaciones y saldo.
- Atribución por rider.

Aceptación:
el mismo pedido conserva información coherente en las cuatro vistas.

---

## 9. FASE 3 — VERIFICACIÓN Y CALIDAD

Objetivo:
detectar regresiones antes de que lleguen al deploy.

Acciones:
- Diseñar pruebas pequeñas de las reglas críticas.
- Autorizar expresamente herramientas o dependencias necesarias.
- Mantener TypeScript como comprobación obligatoria.
- Revisar configuración que ignora errores de tipos.
- Resolver lint por separado.
- Planificar build sin interferir con el servidor activo.

Pruebas prioritarias:
- Restauración de campos.
- Retiro con credencial omitida, errónea y correcta.
- Transición repetida.
- Liberación según etapa.
- Comisiones preservadas por pedido.
- Cancelación sin duplicar devoluciones o recompensas.

Criterio de salida:
las reglas críticas tienen comprobaciones reproducibles.

---

## 10. FASE 4 — DEMO LOCAL CLARA

Objetivo:
hacer comprensible y reproducible el circuito completo.

Acciones:
- Corregir navegación Admin y diferencias de rol.
- Evitar contenido tapado por barras inferiores.
- Recuperar accesibilidad del banner Express.
- Unificar diseño Comercio/Rider con Cliente/Admin.
- Ordenar Rider por etapas de trabajo.
- Mostrar errores, estados vacíos y acciones pendientes.
- Identificar saldo, pagos y datos simulados.
- Preparar reinicio controlado de datos demo.

No dividir todas las vistas de golpe.
Extraer componentes cuando una tarea concreta lo justifique,
preservando comportamiento.

Criterio de salida:
el fundador puede repetir el recorrido completo sin trucos ocultos.

---

## 11. LÍNEA PARALELA — PI Y BASES DEL CONCURSO

Esta investigación puede avanzar en paralelo al trabajo local.
Debe completarse antes de decidir la integración final y el deploy
para concursar.

Advertencia:
en el chat anterior se presentaron afirmaciones externas como
verificadas sin búsquedas demostrables.
No usarlas como hechos confirmados.

Verificar con fuentes oficiales:
- Existencia y nombre del concurso.
- Elegibilidad.
- Fechas, hora y zona horaria.
- Premios y criterios.
- Canal de inscripción y envío.
- Entregables.
- Testnet/Mainnet y requisitos de publicación.
- Marca, privacidad y propiedad intelectual.
- SDK, Pi Browser, PiNet y App Studio/SDKLite.
- Pagos User-to-App y App-to-User.
- Disponibilidad aplicable a OmniDrop.
- Recuperación de pagos incompletos.
- Restricciones y permisos.

Entregar:
- Checklist de requisitos.
- Matriz Testnet/Mainnet.
- Bloqueos.
- Correcciones al master plan.
- Separación entre demo, concurso y operación real.

Si fuentes oficiales discrepan, registrar la duda.
No inventar una resolución.

---

## 12. FASE 5 — SUPABASE Y BACKEND AUTORITATIVO

Condición previa:
dominio local aclarado y arquitectura de pagos contrastada con Pi.

Objetivo:
una fuente compartida y autorizada.

Diseñar:
- Usuarios y roles.
- Comercios y riders.
- Pedidos y cotizaciones.
- Asignaciones.
- Eventos.
- Pagos y obligaciones financieras.
- Tickets y evidencias.

Implementar:
- Permisos por actor.
- Validación de transiciones en servidor.
- Control de acciones simultáneas.
- Storage privado.
- Separación demo/producción.

No confiar en precios, comisiones o identidad enviados por el cliente.
No exponer credenciales privilegiadas.

Criterio de salida:
dos dispositivos operan sobre datos coherentes y autorizados.

---

## 13. FASE 6 — PI TESTNET Y REGISTRO FINANCIERO

Objetivo:
pago entrante y liquidaciones verificables, sin duplicaciones.

Acciones:
- Preservar e inspeccionar integración Pi existente.
- Añadir lo faltante mediante plan específico.
- Separar estado del pedido, pago y liquidaciones.
- Registrar obligaciones mediante ledger.
- Procesar operaciones pendientes de forma durable.
- Incorporar idempotencia y reconciliación.
- Gestionar respuestas inciertas consultando el estado externo.

Probar:
- Navegador cerrado tras pagar.
- Notificación o solicitud repetida.
- Pago confirmado con actualización local fallida.
- Liquidación con respuesta perdida.
- Entrega confirmada con liquidación pendiente.

No prometer escrow ni reparto atómico sin confirmación.
No habilitar pagos Mainnet como consecuencia automática de Testnet.

Criterio de salida:
un reintento no duplica cobros ni pagos a beneficiarios.

---

## 14. FASE 7 — EXCEPCIONES OPERATIVAS

Ordenar según necesidad del piloto:

1. Cliente ausente y prueba de entrega.
2. Incidentes y relevo con custodia.
3. Faltantes y sustituciones.
4. Cancelaciones y reembolsos parciales.
5. Paquetes separados y refuerzos.

Reglas:
- Emergencia accesible sin exigir conversación o foto.
- Fotos son evidencia parcial, no prueba absoluta.
- Relevo confirma paquetes y actores.
- Refuerzo no duplica la compra.
- Todo costo adicional tiene responsable explícito.
- No reducir pagos prometidos silenciosamente.

Criterio de salida:
las excepciones conservan mercadería, responsabilidades y dinero
en estados explicables.

---

## 15. FASE 8 — SOPORTE AUTOMATIZADO

Primero:
botones con procedimientos definidos.

Luego:
chat IA conectado desde backend.

Diseño:
- Manual operativo versionado.
- Respuestas limitadas a reglas disponibles.
- Capacidad de admitir que no existe una regla.
- Contexto mínimo y permisos por pedido.
- Configuración validada del modelo.
- Timeout y contingencia.
- Ticket y contacto humano accesibles.
- Acciones autorizadas por reglas determinísticas.

No confundir variable de entorno con cambio instantáneo:
puede requerir reinicio o deploy.
Para actualización en caliente, evaluar configuración en base de datos.

No enviar datos reales a niveles gratuitos de proveedores sin revisar
tratamiento de datos y condiciones actuales.

No añadir múltiples proveedores por defecto.

Criterio de salida:
la IA ayuda sin inventar políticas ni disponer libremente del dinero.

---

## 16. FASE 9 — PILOTO Y EXPANSIÓN

Piloto:
- Mercado habilitado.
- Actores aprobados.
- Capacidad limitada.
- Rutas y tarifas.
- Conversión claramente definida.
- Soporte humano responsable.
- Métricas de costos, fallos y tiempos.

Después:
- Nuevos mercados.
- Moderadores comunitarios.
- Refuerzos más complejos.
- Optimización de recompensas.

$OMNI se trata inicialmente como puntos promocionales.
No prometer conversión futura a token.
Medir el costo de beneficios y canjes.

Criterio de salida:
expansión basada en operación comprobada, no solamente traducciones.

---

## 17. CONTRATO DE CADA BLOQUE

Todo prompt de implementación debe incluir:

OBJETIVO
Un resultado concreto.

LEER
Archivos relevantes; se pueden inspeccionar dependencias necesarias.

MODIFICAR/CREAR
Alcance autorizado.

LÓGICA
Reglas que deben cumplirse.

ACEPTACIÓN
Pruebas y resultados esperados.

NO HACER
Restricciones particulares.

SALIDA
Archivos cambiados, pruebas, limitaciones y siguiente paso.

Reglas:
- No avanzar automáticamente al siguiente bloque.
- No hacer mejoras ajenas.
- No reescribir vistas completas sin necesidad.
- Si dos reparaciones fallan, detenerse y diagnosticar.
- Para producción, no dar por verificado algo solo por TypeScript.
- Crear checkpoint después de aceptar un bloque, con autorización.
- Si cambia el agente, entregar resumen de continuidad.

---

## 18. ORDEN INMEDIATO AL RETOMAR

1. Recibir este master plan y la auditoría baseline.
2. Confirmar cambios posteriores y estado actual del proyecto.
3. Preservar trabajo: Fase 0.
4. Preparar instrucciones de agentes: Fase 1.
5. Elegir exclusivamente el bloque 2A de persistencia.
6. Investigar Pi/concurso en paralelo.
7. Revisar resultados antes de autorizar otro bloque.

No comenzar implementación simplemente por recibir este documento.

---

## 19. ARCHIVOS DE CONTINUIDAD

En la raíz:
- OMNIDROP_MASTERPLAN_CONTINUIDAD.md
- OMNIDROP_PASO_01_BASELINE.md

Conservar documentos originales como referencia.

Al cerrar una etapa, actualizar este documento con:
- Bloques terminados.
- Pruebas y commit/checkpoint correspondiente.
- Pendientes.
- Próximo bloque autorizado.

No convertir CLAUDE.md en un historial largo.

---

## 20. DEFINICIÓN DE ÉXITO

Un circuito pequeño y confiable:
cliente compra, comercio prepara, rider retira y entrega,
pagos quedan trazables y los fallos tienen recuperación.

La prioridad no es agregar más funciones:
es que cada acción tenga autoridad, consecuencias claras
y una salida segura cuando algo falla.

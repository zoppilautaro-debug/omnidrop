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

## 4.1 Registro de avance

Actualizado: 01/12/2026. Rama main, commits locales, sin push.
La sección 4 queda como foto histórica del 28/11/2026.
Todo lo de abajo sigue siendo demo: el resto de los datos vive en el
navegador (localStorage/IndexedDB). En prueba, pedidos y GPS se
espejan en Supabase con una clave compartida; los PINs se validan
en el servidor y existe sesión Pi verificada (Bloques 2 y 3), pero
la app todavía sincroniza solo con la clave compartida.
No hay pagos, liquidación ni escrow.
Auditoría vigente (03/12/2026): AUDITORIA_PROYECTO.md (corte 62ffbf2,
estado por módulo, hallazgos C1–C7 / M1–M11 y SQL pendiente).
Históricas: 00_AUDITORIA_CODIGO.md (Partes A y B) y OMNIDROP_PASO_01_BASELINE.md.

### Bloques terminados
| Bloque | Resultado | Commit |
|---|---|---|
| Fase 0 | Checkpoints locales en Git antes de cada bloque. | varios |
| Fase 1 | CLAUDE.md y .claude/commands/ejecutar-plan.md. | cc17efa |
| 2A Persistencia | Se conservan pickupQrToken y claimedByRiderId al restaurar. | cc17efa |
| 2B Retiro obligatorio | Retiro exige PIN o token correcto en el estado central. | bb3fc71 |
| 2C Asignación y custodia | Historial de riders previos; no se libera después del retiro. | b64fc86 |
| Ayuda rider y reinicio demo | Selector de ayuda del rider y botón de reinicio. | 5c10177 |
| Inicio vacío por defecto | La demo arranca con 0 pedidos; los ejemplos se cargan a pedido. | 86a22df |
| 2D Recorrido compartido | Admin suma solo entregados; no se cancela tras el retiro; envío gratis lo absorbe la plataforma; entrega valida rider asignado y bono de ese rider. | ccd4814 |
| Seguimiento y PIN de entrega | Mapa simulado en Cliente; PIN de entrega obligatorio para pedidos nuevos. | 8122a9f |
| Pantalla inicial Rider y turnos | Sin turno por defecto; turnos con zona; pausa 10/20/30 min; simulación de horario y alta demanda (demo); GPS sigue al turno; Comenzar (alta demanda) separado de Comenzar este turno. | 0196df5 |
| Build TS, roles Admin y accesibilidad Express | next.config.mjs ya no ignora errores de TypeScript en build; barra inferior de Admin con espacio inferior y pestaña Equipo; Comisiones y Equipo solo para Propietario (ocultas y bloqueadas para Soporte); banner Mandados Express usable con teclado. | 6db9db6 |
| Requisitos de publicación | Páginas públicas /privacy y /terms (abren sin login Pi ni SDK); layout en español con metadatos limpios y themeColor violeta; .env.example con PI_API_KEY solo de servidor. | 0e3b50c |
| Horarios Rider y cupos Admin | Rider: agenda por franjas (mañana, mediodía, tarde, noche) y zonas con cupos según demanda (estimación demo); pestañas Horarios disponibles, Mis horarios (con filtros de día y zona) e Historial semanal; swap que mantiene la responsabilidad hasta que otro rider lo toma; Mis horarios arranca vacío y el reinicio de demo borra reservas y ajustes. Admin (solo Propietario): Gestión de Turnos y Cupos con +/− por franja y zona, refuerzo de noches de fin de semana y vuelta a cupos base; nunca baja de lo reservado. Cambios visibles al instante solo en el mismo navegador. | e79c464 |
| Fichas y analítica Admin | Actores: tocar un comercio o rider abre su ficha con datos calculados de los pedidos (comercio: dirección, zona, estado, entregados/cancelados, GMV, comisiones, promociones vigentes y reclamos; rider: perfil, vehículo/KYC, turno y zona de la demo, entregas, liberaciones, $OMNI e incidentes de sus pedidos). Tablero: Embudo Operativo en Vivo. Sección Audiencia y Demanda solo con totales (clientes activos/recurrentes, ticket promedio, zonas estimadas por cercanía, franjas pico, promociones y $OMNI), sin nombres ni domicilios. Soporte ve fichas sin cifras de dinero y solo reclamos abiertos. | 19d0b15 |
| Contacto rider-cliente | En la entrega (pedido retirado), el rider tiene Mensaje al cliente (avisos rápidos) y Llamar al cliente; cada intento queda en los eventos del pedido con hora exacta. La llamada abre tel: solo si el pedido tiene teléfono (hoy ninguno lo tiene); en demo se simula y se registra. En Ayuda, "No responde / dirección incorrecta" muestra si hay contacto previo y exige al menos un intento después del retiro. El mensaje se registra en el pedido; no se envía fuera de la app. | 750a5c1 |
| Chat rider-cliente, fichas centradas y traducciones | Chat de ida y vuelta dentro del pedido en camino: el Cliente lo ve en su seguimiento y responde; el Rider tiene mensajes rápidos, texto libre y Llamar. Cada mensaje del rider cuenta como intento de contacto. Se cierra al entregar. Fichas de Admin centradas en ancho móvil. Auditoría con textos en español para los eventos de contacto. Demo: se ve al instante en el mismo navegador; entre dispositivos necesita el backend compartido (Fase 5). | 6903cfa |
| Preparación, demora y pausas del comercio | Al aceptar, el comercio elige 15/20/25/40 min (20 por defecto); mientras prepara, "+10 min Demora" (hasta 60 min) queda en el historial. Cliente ve el estimado y el aviso de demora; Rider ve una lista "En preparación". "Agotado" reusa el stock existente (interruptor rápido) y el Cliente no puede agregarlo. "Pausar local (saturación)" 15/30 min o manual, separado de la suspensión del Admin: el local se ve "Pausado temporalmente" y no se puede agregar ni pagar. Archivos autorizados además: merchant-operations-context, store-menu y cart-sheet. | commit de este bloque ("checkpoint: tiempos de preparacion, demora y pausa de stock/local en comercio") |
| Cierre pre-video 1: métricas rider, auditoría, aviso comercio y recibo Pi-ready | Iniciar o finalizar turno ya no borra nivel ni bono de aceptación del rider: las métricas pasan a su propia clave local (rider_metrics), con migración desde la anterior, y el turno conserva el dato viejo hasta migrarlo. Auditoría en español: "Pedido tomado por Rider", "Demora reportada en cocina", nota del pase de prioridad y notas de envío gratis y mandados. Comercio: el selector muestra cuántos pedidos nuevos tiene cada local y aparece un aviso con botón para ir al otro local cuando entra un pedido allí. Pedido entregado (Cliente y Admin): recibo desplegable con monto en moneda local, Rate Lock, equivalente en Pi, reparto Comercio/Rider/Plataforma ("Desglose calculado — piloto sin liquidación en Mainnet") y $OMNI acreditados. Archivo autorizado además: rider-view. | commit de este bloque ("checkpoint: fix metricas rider, traducciones auditoria, badge comercio y recibo pi-ready") |
| Cierre pre-video 2: tiempos rápidos, distancia real, rechazo oculto y rendimiento centrado | Comercio suma "Inmediato (2 min)" y "5 min" a 15/20/25/40. Distancia en línea recta entre comercio y punto de entrega (mínimo 0,5 km; punto demo según el texto de la dirección), usada en la tarifa de envío del checkout y del carrito; el Rate Lock no cambia. Tiempo total estimado = preparación + viaje según vehículo (bici 12, moto 25, auto 20 km/h) + 3 min de retiro, el mismo cálculo en lista de locales, menú, carrito, seguimiento, Comercio y Rider. Sin pedido, se asume preparación de 20 min y bici. Rider: simulaciones (inicio de turno, alta demanda, swap) dentro de "Herramientas de demo" (cerrado); rechazar oculta el pedido solo para ese rider (queda en sus métricas) y sigue "Listo para retirar" para el comercio y otros riders; Rendimiento abre centrado en ancho móvil. Pedidos viejos conservan su distancia guardada (1 km). | commit de este bloque ("checkpoint: tiempos rapidos, distancia real, rechazo oculto y rendimiento centrado en rider") |
| Profundidad 1A: grupos rider, pausa automática y ficha Admin | Las métricas del rider (aceptados, rechazados, penalidades, eventos) pasan al contexto de operaciones, guardadas en rider_metrics y compatibles con datos previos. Racha de rechazos seguidos: +1 al rechazar, 0 al aceptar, retirar o reiniciar la demo. Con 3 seguidos mientras reparte: pausa automática de 10 min con motivo "Pausa automática por 3 rechazos seguidos", revisión de cuenta registrada y racha en 0. Grupo semanal 1-6 (1 mejor): aceptación 60% + cumplimiento de turnos 40% (últimos 7 días), hasta +10 por horas especiales (noche o sáb/dom), −5 por pausa automática; sin historial arranca en Grupo 4. Habilitación de reservas por grupo (Grupo 1 miércoles 09:00 … Grupo 6 jueves 18:00), solo informativa. Ficha del rider en /admin: grupo, aceptación, cumplimiento, horas especiales, racha, puntaje, habilitación, revisiones de cuenta (pausas automáticas y liberaciones) y "Simular grupo (Demo)". Soporte ve esto sin cifras financieras. Cableado mínimo en rider-view autorizado por el fundador (rechazar/aceptar/retirar llaman al contexto; aviso y motivo de pausa). Limitación: el turno es único y compartido por los riders demo, así que el cumplimiento y las horas especiales son los mismos para todos. | commit de este bloque ("checkpoint: grupos rider, pausa automatica por rechazos y ficha admin") |
| Profundidad 1B: vistas de estado y grupo semanal en Rider | La píldora superior (Sin turno / Repartiendo / En pausa) abre "Estado y perfil operativo" centrado en ancho móvil (nuevo rider-status-sheet.tsx): nombre y @usuario, estado, ingreso (primera actividad registrada o firma del acuerdo; "Demo" si no hay), Grupo (abre su vista) y % de aceptación. Sin turno: estado vacío y botón "Agendar horarios". En turno o en pausa: zona, horario, tiempo conectado, aviso de pausa automática, pausas 10/20/30 min, Reanudar y Finalizar turno (solo con turno activo). Vista "Grupo y puntuación semanal" (desde Estado o Rendimiento): pestañas Grupo actual e Historial (eventos registrados), cuándo habilita reservar la semana siguiente, "¿Cómo funciona el sistema de grupos?" con la tabla, los 3 puntajes y "Revisiones de cuenta" desplegable. Rechazos en turno: aviso preventivo 1/3 y 2/3; al 3ro, mensaje de pausa automática. Habilitación de reservas cambiada por el fundador a miércoles–sábado: G1 mié 09:00, G2 mié 18:00, G3 jue 12:00, G4 jue 18:00, G5 vie 15:00, G6 sáb 10:00 (contexto y texto de la ficha Admin). Sigue siendo informativa. | commit de este bloque ("checkpoint: vistas dedicadas de estado y grupo semanal en rider") |
| Profundidad 2: menú rider, ganancias, oportunidades y configuración | Menú lateral: saludo "¡Hola, Pioneer!" con @usuario y 4 tarjetas (Avisos con contador, Horas de conexión → vista de Estado 1B, Balance Pi / $OMNI con "sin efectivo en la calle, 100% digital en Pi", Pagos / Ganancias); accesos a Perfil / Estado, Oportunidades, Rendimiento, Grupo semanal y Configuración. Nuevo rider-hub-sheets.tsx (paneles centrados max-w-md): Ganancias (Actividad: ganancia de la semana en Pi y local estimado desde entregas reales del rider, horas conectadas, promedio por hora y entregas con desglose; Resumen: semana "En progreso" y hasta 4 semanas cerradas reales). Oportunidades (extra +15 $OMNI solo con alta demanda, marcado "Demo · modelo propuesto" de recargo dinámico; desafío 3/8/15 entregas → +20/+60/+90 $OMNI con barra según entregas de la semana; Referidos con código PIONEER-… para copiar o compartir). Ninguna recompensa se acredita todavía (decisión del fundador). Configuración: "Comprobar notificaciones" (aviso visual, sonido y vibración), navegación preferida (mapa de la app, Google Maps u OpenStreetMap; guardada en este navegador), avisos, idioma, /privacy y /terms. Con navegación externa, los pedidos activos muestran "Abrir ruta GPS" al comercio o al cliente (recupera el link pendiente). Se quitaron las páginas viejas Horas, Pagos y Configuración del drawer. | commit de este bloque ("checkpoint: menu rider, ganancias, oportunidades por etapas y configuracion") |
| Profundidad 3: Centro de Ayuda rider, escalamiento a soporte y fondo operativo | Nuevo rider-help-sheet.tsx (centrado max-w-md, desde auriculares y menú lateral). Con pedido activo: "Ayuda con pedido actual (#ID)" con 4 resoluciones en 1 toque: comercio cerrado o demora (aviso + incidente; liberar sin penalidad con la regla existente de llegada y 4 min, solo sin retirar), rotura/emergencia (pausa de seguridad 30 min + ticket urgente de relevo de custodia), cliente no responde (registra la espera) y PIN/QR (ticket directo); se conserva el flujo anterior de reasignación con penalidad. Categorías: Mis Tickets (Abierto / En revisión / Resuelto y respuestas), Incidentes y Seguridad, Pagos Pi y $OMNI (100% digital, sin efectivo ni bancos), Perfil y Vehículo (solicitud de cambio de vehículo o zona) y Rendimiento y Grupos (apelación). store.tsx (autorizado): tickets con riderId, prioridad urgente, apelación, "En revisión" y respuestas, compatibles con datos previos. subaccount-context (autorizado): rol Moderador Principal. /admin: selector Propietario / Moderador Principal / Soporte; bandeja con filtros, Tomar en revisión, Responder y Resuelto (urgentes y apelaciones solo los cierra Moderador o Propietario); Moderador y Soporte sin finanzas globales (también en la cabecera: app-header.tsx, una línea). Propietario: tarjeta "Modelo Autosustentable (Bootstrap Pi)" con la comisión de pedidos entregados repartida 40% Fondo de Soporte y Moderación / 30% infraestructura / 30% reserva (modelo propuesto, cálculo local). | commit de este bloque ("checkpoint: centro de ayuda operativo rider y escalamiento a soporte admin") |
| Mejora 1: excepciones antes del retiro y avisos visibles | /admin: botón "Cancelar y reembolsar" (con confirmación) en tickets ligados a pedidos no retirados y en el nuevo panel "Listos sin rider hace más de 10 min" del tablero; solo Propietario y Moderador Principal (Soporte ve por qué no puede). Reutiliza cancelOrder de store.tsx (reembolsa el Test-Pi y deja el evento con motivo y actor admin_…) y responde el ticket automáticamente. Cliente: avisos "Buscamos otro rider" (liberado antes del retiro), "Soporte revisa un problema con tu pedido" (ticket abierto), "Incidencia operativa en curso" en lugar de "El rider está llegando" tras el retiro con ticket abierto, y "Soporte canceló este pedido" con el reembolso. Comercio: aviso en la tarjeta cuando un rider reportó comercio cerrado o demora, si lo liberó y si quedó marcado como demorado (sin premio de puntualidad). Sin cambios en store.tsx. Pendiente Fase 7: relevo de custodia, entrega sin PIN y cliente ausente. | commit de este bloque ("checkpoint: mejora 1 excepciones antes del retiro y avisos visibles") |
| Mejora 2: reloj unificado de puntualidad y Mandados | data.ts: los Mandados (isCourier) se estiman sin preparación (retiro + viaje); nuevas funciones getPromiseStartAt (aceptación del comercio o creación), getEstimatedArrivalAt y getOnTimeDeadline (promesa en bici con la preparación elegida, sin sumar demoras de cocina posteriores, + 5 min de margen). El premio de puntualidad del comercio (financials.ts) y el contador de "demorados" de Comercio usan ese mismo reloj en lugar del texto fijo "15-25 min"; los cancelados ya no cuentan como demorados. Seguimiento: "Llega aprox. HH:MM" (con "se está demorando" si se pasa) y detalle "Mandado sin preparación". El campo de texto "eta" del local queda solo como dato editable, sin efecto en cálculos. | commit de este bloque ("checkpoint: mejora 2 reloj unificado puntualidad y mandados") |
| Mejora 3: tickets compartidos Cliente/Comercio y alertas Admin | Nuevo support-ticket-list.tsx (estado Abierto / En revisión / Resuelto con getSupportTicketStatus y respuestas de Soporte), usado en "Mis Tickets" del Rider y en el nuevo "Mis reclamos" de Cliente (Ayuda) y Comercio. Comercio: el botón Ayuda abre un panel con 4 categorías (Pedido, Rider, Pagos, App), pedido relacionado opcional y detalle; reemplaza el ticket genérico. /admin: aviso "🚨 N urgentes o apelaciones sin resolver" en el tablero que lleva a Auditoría; texto de respuesta neutral ("la ve quien abrió el ticket") y mensajes propios cuando el filtro "Urgentes y apelaciones" o "Sin resolver" está vacío. Limitación demo: los tickets no guardan qué cliente los envió; con un cliente por navegador, "Mis reclamos" muestra todos los tickets de cliente. Sin cambios en store.tsx. | commit de este bloque ("checkpoint: mejora 3 tickets compartidos cliente comercio y alertas admin") |
| Global 1: 8 ciudades, zonas operativas y compliance regional | Nuevo lib/omnidrop/cities.ts: Mar del Plata (Piloto activo), Lagos, Bengaluru, Singapore, Seoul, Madrid, Barcelona y London ("Mercado en evaluación · revisión legal pendiente"; sin rankings no verificados, decisión del fundador), cada una con centro, radio de cobertura, 4 zonas reales aproximadas, direcciones demo, moneda y tasa estimada demo, locale y números de emergencia reales. Una ciudad por sesión demo: el selector del header (solo en modo demo; fuera de él se muestra la ciudad) pide confirmación, reinicia los pedidos demo, borra la dirección guardada y recarga. data.ts construye para la ciudad activa los comercios (misma cadena en el barrio equivalente), puntos de entrega, direcciones de ejemplo y las 4 zonas de turnos (ids internos estables; se suma la cuarta zona, Constitución en MdP). Mapa (rider-map.tsx, autorizado en lugar de live-map, que no existe): centro de la ciudad, perímetro de cobertura y zonas. Ayuda del Rider: botón de emergencia con el número local. Monedas NGN, INR, SGD, KRW y GBP en currency-context.tsx (autorizado); la moneda de la ciudad se aplica al abrir (MdP ahora abre en ARS). Admin: solo ZONE_CENTERS pasa a las zonas de la ciudad activa (autorizado). Términos: cláusula de cumplimiento jurisdiccional Pi. Limitaciones: la tasa del Rate Lock y el "valor de referencia" siguen siendo los de la configuración de plataforma; título de Admin "Pedidos por zona de Mar del Plata", textos de i18n de Mandados, layout y privacidad siguen nombrando a Mar del Plata. | commit de este bloque ("checkpoint: configuracion de 8 ciudades habilitadas pi y compliance regional") |
| Global 2: 5 idiomas Pi y limpieza multiciudad | lib/i18n.tsx: idiomas en, es, zh (简体中文), hi (हिन्दी) y ko (한국어); diccionarios zh/hi/ko con todo el texto del diccionario existente (se omiten solo valores iguales en todos los idiomas, p. ej. "1 kg"); t() usa el idioma elegido, si falta usa inglés y nunca muestra la clave cruda. Inglés es el idioma inicial (decisión del fundador); la elección se guarda en el navegador y ajusta el lang del documento. Compatibilidad: `language` sigue valiendo "es" o "en" para los textos escritos dentro de los componentes (en zh/hi/ko se ven en inglés) y `locale` da el idioma real. Selector de 5 idiomas en el header y en Configuración del Rider. Mandados: ejemplos de dirección neutros en es/en. /admin: "Pedidos por zona · {ciudad activa}". Metadata general en inglés; Privacidad alineada con el alcance multiciudad de Términos. Pendiente: migrar al diccionario los ~480 textos es/en escritos dentro de componentes (recibo Pi-ready, grupos, Centro de Ayuda, Ganancias, Oportunidades, Estado y gran parte de /admin, que además tiene textos solo en español). | commit de este bloque ("checkpoint: internacionalizacion 5 idiomas pi y limpieza multiciudad") |
| UI-1: sistema de marca Pi, header compacto y Cliente sensorial | globals.css: tokens --pi-violet-900/700/600/100/50, --pi-gold-400/700/100 (reemplaza el ámbar saturado) y acentos por rubro (tinte + tinta), expuestos como clases; contraste verificado por script (texto ≥ 4.5:1; oro-400 sobre violeta-700 da 4.41 y se usa solo en bordes e íconos); .dark preparado con la marca, sin activar. layout: themeColor #593B8B. Nuevo lib/omnidrop/category-theme.ts (tinte, tinta, degradé, ícono y emoji por rubro y por producto). Heladería demo "Polar Scoop Gelato" con 5 productos y textos en EN/ES/ZH/HI/KO. Header: idioma, moneda y ciudad como desplegables en una sola fila, insignia regulatoria corta y controles de demo plegados en "Demo ▾". Cliente: 7 rubros (Cafetería, Verdulería, Heladería, Panadería y comidas, Bebidas, Farmacia, Mandados → abre el flujo de Mandado) con degradé, ícono y emoji; tarjetas de local con franja del rubro, chips de puntaje, tiempo, distancia y envío e insignia dorada "Destacado"; banner de promos violeta con borde dorado; menú del local con cabecera temática y productos con miniatura ilustrada, precio destacado y controles nuevos; carrito y seguimiento pasados a tokens (sin cambios de cálculo). Sin cambios en store.tsx, rider-operations-context.tsx, lib/pi.ts ni financials.ts. | commit de este bloque ("checkpoint: ui-1 sistema de marca pi header compacto y cliente sensorial") |
| UI-3: logo, splash y fotografía gastronómica en Cliente | Logo oficial public/logo-omnidrop.png en el header y como ícono de la app (metadata icon y apple). Nuevo splash-screen.tsx: logo sobre violeta profundo con anillo y brillo dorado, ~1,2 s una vez por sesión, se salta con un toque y no aparece en /privacy ni /terms; un script mínimo en layout lo oculta antes de pintar si ya se vio (sin parpadeo). Fotos reales de Unsplash (licencia gratuita) en lugar de emojis: rubros, portadas de comercios, banner del local, miniaturas de productos y carrusel "Antojos y Promociones Pi". Las fotos se revisaron una por una y se descartaron cócteles/vino, una con marca visible y una con personajes de terceros; los productos sin foto propia usan la portada de su comercio. FoodPhoto (en store-menu.tsx) muestra el degradé de marca con el ícono del rubro mientras carga o si no hay red, nunca una imagen rota, y no envía referrer. El carrusel usa solo promociones aprobadas reales y la recompensa real de +5 $OMNI por pedido entregado. Sin cambios en store.tsx, rider-operations-context.tsx, lib/pi.ts ni financials.ts. | commit de este bloque ("checkpoint: ui-3 logo splash screen y fotografia gastronomica en cliente") |
| UI-2: pulido visual de Comercio, Rider y /admin | Paleta unificada con los tokens de marca en Comercio, Rider (vista, Estado, Hub, Ayuda), /admin, status-badge, bottom-nav y support-ticket-list: se reemplazaron 148 clases violet-* de Tailwind y ~230 colores escritos a mano (#593B8B, ámbar #FBB44A, cremas) por pi-violet-* / pi-gold-*; los gráficos de Comercio usan los valores de marca. Rider: textos operativos a 12 px o más, botones de acción de 48 px, píldora de estado de alto contraste (violeta con borde dorado al repartir, dorado en pausa) y ganancias en tarjeta dorada. Comercio: borde de color por estado en cada pedido (nuevo dorado, preparando violeta, listo verde), selector de tiempos segmentado y tiles de métricas con acento dorado. /admin: tiles de KPI, bloques y encabezados de sección con acento dorado. Estados: nuevo dorado, preparando violeta, listo verde, entregado neutro, cancelado rojo. Contraste verificado (≥ 4,5:1 en texto). Sin cambios de lógica, handlers ni claves i18n; sin tocar store.tsx, rider-operations-context.tsx, lib/pi.ts ni financials.ts. | commit de este bloque ("checkpoint: ui-2 pulido visual comercio rider y admin") |
| UI-3B: inmersión móvil, fotos corregidas y vidriera gastronómica | Fotos de Café y Verdulería: las URL funcionaban (verificado de nuevo); el problema era de maquetación, FoodPhoto quedaba con alto 0 cuando se le pasaba "absolute" (perdía contra su "relative"). Se corrigió envolviendo la foto en un contenedor posicionado (tarjetas grandes, portadas de locales y carrusel), sin cambiar las URL. layout: viewport-fit=cover y themeColor #2A1A47. Header en violeta profundo con el área segura superior (notch), textos y controles adaptados; el bloque violeta de Cliente continúa con degradé, borde inferior curvo y línea dorada. Inicio de Cliente: los 5 rubros de comida en tarjetas fotográficas grandes (Helados a todo el ancho) y Farmacia/Mandados en un acceso secundario "¿Necesitás farmacia o envíos?". Se reemplazó el banner plano por un carrusel ancho con fotos a sangre, insignias doradas flotantes y avance automático suave (se pausa al tocar y respeta movimiento reducido). Solo ofertas verdaderas (decisión del fundador): promociones aprobadas reales, sugerencia "Merienda: café + croissant" sin precio y "Hasta +15 $OMNI" con la regla real. Sin cambios en store.tsx, rider-operations-context.tsx, lib/pi.ts ni financials.ts. | commit de este bloque ("checkpoint: ui-3b inmersion movil fotos corregidas y vidriera gastronomica") |
| UI-3C: multi-rubro, Supermercados y promociones precargadas | data.ts: cada comercio tiene una lista de rubros ("categories"); Greenleaf = supermercado + verdulería + bebidas, Rise & Roast = panadería + café + bebidas, Polar Scoop = helados + café (affogato) + bebidas. Inicio de Cliente, pestaña Súper y búsqueda filtran por esa lista (buscar "Bebidas" o "Café" encuentra todos los locales del rubro). Nuevo rubro "Supermercados" (foto verificada a ojo, sin marcas visibles; tokens dorados de marca) como tarjeta ancha en la grilla principal. Dos promociones demo ya aprobadas (30% OFF merienda en Rise & Roast, 25% OFF helado artesanal en Polar Scoop) con la estructura real de promociones: el descuento se valida y aplica al pagar sobre el subtotal de ese comercio, por eso los títulos nombran el comercio y no un producto (decisión del fundador). Cambio mínimo autorizado en contexts/merchant-operations-context.tsx: al cargar agrega esas promociones si faltan; si Admin las rechaza, se respeta. Títulos de promociones demo y rubro en EN/ES/ZH/HI/KO. Farmacia y Mandados rediseñados como tarjetas violeta con borde dorado y mini ilustración de líneas doradas. Sin cambios en store.tsx, lib/pi.ts, financials.ts ni rider-operations-context.tsx. | commit de este bloque ("checkpoint: ui-3c multi-rubro supermercados y promos precargadas reales") |
| UI-3D: carrusel con mouse y planos violetas curvos asimétricos | Solo customer-view.tsx. Carrusel "Promos y antojos Pi": arrastre con mouse (eventos de puntero solo para mouse; el toque en celular sigue con el desplazamiento nativo). Un movimiento de más de 6 px cuenta como arrastre y el clic al soltar se descarta, así no se abre una promo por accidente; un clic simple sigue abriéndola. Al soltar se acomoda en la tarjeta más cercana. Flechas circulares < > (violeta profundo con borde e ícono dorado, con etiqueta accesible) avanzan o retroceden una tarjeta y vuelven al inicio en los extremos; tocar, arrastrar o usar las flechas pausa el avance automático 8 s. Paneles decorativos curvos detrás de las tarjetas anchas: Helados con un plano violeta que sale del borde derecho (rounded-l-[2rem]) y Supermercados con uno desde el borde izquierdo (rounded-r-[2rem]), ambos al 85% del ancho, con degradé violeta profundo a suave y borde dorado sutil, sin tocar el borde opuesto. Sin cambios de lógica de negocio, store.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: ui-3d carrusel mouse y paneles curvos asimetricos") |
| UI-3D (ajuste): promociones arriba, proporciones finas y paneles envolventes | Solo customer-view.tsx. "Promos y antojos Pi" pasa al primer lugar, debajo de Mandados Express, con tarjetas más finas (proporción 2:1) e insignias doradas "30% OFF" / "25% OFF" (sin "en Pi"); se mantienen el arrastre con mouse y las flechas < >. Los 5 rubros gastronómicos comparten la misma altura de fila (Helados ya no es un bloque gigante: es una franja panorámica de la misma altura que el resto) y Supermercados es un banner panorámico fino. Paneles envolventes violeta suave (pi-violet-100, borde pi-violet-700/15): el de Promociones sale del borde derecho (rounded-l-[2rem]) y el de Supermercados del izquierdo (rounded-r-[2rem]), ambos hasta ~96% del ancho, y rodean por completo a su contenido con ~12 px visibles arriba, abajo y del lado curvo (ya no cortan la tarjeta por la mitad). Se quitaron los paneles anteriores al 85%. Sin cambios de lógica de negocio, store.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: ui-3d promos arriba proporciones finas y paneles envolventes") |
| UI-3E: violeta oscuro en Promos y dorado suave en Supermercados | Solo customer-view.tsx. El panel curvo de "Promos y antojos Pi" (desde la derecha, ~96% del ancho) pasa a violeta oscuro de marca (pi-violet-900) con título blanco (contraste 15,7:1) y borde dorado fino (pi-gold-400/35). Flechas < > adaptadas al fondo oscuro (fondo blanco translúcido, ícono y borde dorados, 8:1) y contorno de foco dorado en flechas y tarjetas para que se vea con teclado. El panel curvo de Supermercados (desde la izquierda, ~96%) pasa a dorado claro (pi-gold-100) con borde pi-gold-400/50 y sombra suave, envolviendo la tarjeta con ~12 px visibles. Se usaron las clases de tokens existentes (bg-pi-violet-900, bg-pi-gold-100), equivalentes a bg-[var(--…)]. Sin cambios de lógica de negocio, store.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: ui-3e contraste violeta oscuro y dorado suave en paneles") |
| Onboarding: registro de comercios y alta contractual de riders | Nuevo components/omnidrop/role-onboarding-form.tsx: guarda las solicitudes en este navegador (clave omnidrop_onboarding_applications) y tiene los formularios. preview-access-screen.tsx (el archivo real de "Acceso a Comercio/Rider"; no existe role-auth-gate.tsx) suma las pestañas "Ingresar" (sin cambios: @dueno/@rider, PIN 1234) y "Registrarme". Comercio: nombre del local, categoría, dirección en la ciudad activa, titular, usuario Pi, contacto y aceptación de la comisión vigente; queda "pendiente de verificación" y permite entrar en modo evaluación (panel con locales demo). Rider en 2 pasos: identidad y vehículo (Moto/Auto exigen licencia vigente declarada y póliza de responsabilidad civil; contacto de emergencia; del documento solo se guardan los últimos 3 caracteres) y contrato operativo de seguridad vial (relación independiente, casco y elementos de seguridad, custodia con PIN/QR, revisiones y apelación) con aceptación y firma por nombre escrito con fecha y hora. Usa la API existente del contexto Rider (updateRiderProfile y signIndependentAgreement, este último solo con póliza) sin modificar rider-operations-context.tsx. /admin › Actores: "Solicitudes de alta" con Aprobar local / Aprobar alta / Rechazar (solo Propietario y Moderador Principal; Soporte solo lee), riders registrados en la lista de actores y bloque "Alta y contrato operativo" en la Ficha del repartidor. Limitaciones explícitas: demo sin verificación real, la firma no tiene validez legal, aprobar un local no crea un local operativo, el texto del contrato es de demostración. Sin cambios en lib/pi.ts, store.tsx ni pagos. | commit de este bloque ("checkpoint: onboarding registro comercio y alta contractual rider") |
| Comercio Pro y contratos robustos | role-onboarding-form.tsx: contratos completos y desplazables antes de firmar. "Acuerdo Marco de Comercio Adherido" (OD-COM-2026.11-v1): calidad, higiene y empaque sellado; stock y tiempos; entrega con PIN/QR y faltantes; liquidación en Pi según el procedimiento que se publique, comisión base configurable y publicidad opcional; datos y normativa local. "Contrato de Prestación Independiente y Seguridad Vial para Riders" (OD-RIDER-2026.11-v2): relación autónoma sin vínculo laboral; seguridad vial, casco, reflectivos, licencia y seguro según vehículo; custodia con PIN/QR; métricas, pausas preventivas apelables y emergencias; cobertura y limitación de responsabilidad. Firma por nombre escrito con fecha, hora y versión; ambos aclaran que son texto de demostración a revisar por un abogado y que no hay pagos reales, escrow ni seguro provisto. merchant-view.tsx: el interruptor "Agotado" por producto ya existía (se mantiene); nuevo selector Abierto / Pausado por demanda (15 min, 30 min, manual) / Cerrado; nueva tarjeta "Posicionamiento Destacado (Publicidad Pi)" con 7/15/30 días y preferencia Pi o $OMNI, sin cobro en demo (decisión del fundador). Cambio mínimo autorizado en merchant-operations-context.tsx: storeClosures (Cerrado cuenta como pausado, así Cliente y el checkout existente lo bloquean sin tocar store.tsx) y placementRequests con aprobación igual que las promociones. customer-view.tsx: insignia "Cerrado" o "Pausado por demanda"; orden: destacados primero (Posicionamiento aprobado o canje $OMNI existente) y locales pausados o cerrados al final. control-tower-view.tsx › Actores: "Posicionamiento Destacado" con Aprobar/Rechazar (Propietario y Moderador Principal), contrato firmado en las solicitudes de Comercio y estado Cerrado/Pausado en la lista de comercios. Limitación: dentro del menú de un local cerrado el aviso dice "Pausado temporalmente" (store-menu.tsx no estaba autorizado). Sin cambios en lib/pi.ts, store.tsx ni financials.ts. | commit de este bloque ("checkpoint: contratos robustos y herramientas operativas de comercio") |
| Contratos en ventana modal con lectura obligatoria | Solo role-onboarding-form.tsx. La caja incrustada se reemplazó por una tarjeta con el título, la versión, el estado ("Pendiente de lectura" / "Leído y aceptado ✓") y el botón "Leer y aceptar contrato completo". Al tocarlo se abre una ventana modal (Dialog del proyecto: fondo oscuro, foco atrapado, Escape cierra) centrada en ancho móvil, con título, versión, cuerpo completo desplazable, barra de progreso de lectura y el botón "He leído y acepto el contrato", deshabilitado hasta llegar al final (se habilita enseguida si el texto entra sin desplazamiento). Recién al aceptar se habilitan la firma digital y el envío, en Comercio y en el Paso 2 de Rider. Contrato de Rider reforzado a 5 cláusulas detalladas, versión OD-RIDER-2026.11-v3: relación autónoma sin vínculo laboral; seguridad vial, casco, reflectivos y licencia/seguro según vehículo; custodia estricta con PIN/QR y protocolo ante incidencias; métricas, grupos semanales 1–6 (como los calcula la app) y pausas preventivas apelables; responsabilidad civil y cumplimiento normativo local. Sin cambios en store.tsx, rider-operations-context.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: contratos en ventana modal con lectura obligatoria") |
| Onboarding internacional: documentos y prefijos | cities.ts: tipos DocumentTypeId y DialCode, lista DIAL_CODES (+54 AR, +234 NG, +91 IN, +65 SG, +82 KR, +34 ES, +44 UK, +1 US) y en cada ciudad dialCode y defaultDocType: Mar del Plata +54/DNI, Lagos +234/NIN, Bengaluru +91/Aadhaar, Singapur +65/NRIC, Seúl +82/RRN, Madrid y Barcelona +34/DNI, Londres +44/Pasaporte. role-onboarding-form.tsx: en Rider Paso 1, desplegable de tipo de documento (DNI, NIN, Aadhaar/PAN, NRIC/FIN, RRN/ARC, Pasaporte, Licencia de conducir) antes del número, preseleccionado según la ciudad activa y con validación del formato público de cada tipo (no verifica que exista); se guarda solo el tipo y los últimos 3 caracteres (ej. "DNI •••456"). Selector compacto de prefijo + número (6 a 12 dígitos, sin espacios ni guiones) en el teléfono de contacto de Comercio (antes "teléfono o email") y en el teléfono de emergencia de Rider, preseleccionado según la ciudad y guardado como "+54 2235551234". Cada control tiene su nombre accesible. Las solicitudes anteriores se siguen leyendo (tipo de documento opcional). Sin cambios en store.tsx, rider-operations-context.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: onboarding internacional documentos y prefijos telefonicos") |
| Verificación documental Moto/Auto con revisión en /admin | role-onboarding-form.tsx: en Rider Paso 1, con Moto o Auto aparecen 2 selectores de archivo obligatorios (accept="image/*,.pdf", hasta 10 MB): licencia de conducir vigente, y seguro de responsabilidad civil con cédula/registro del vehículo. Muestra el nombre y el tamaño del archivo adjunto y no deja pasar al Paso 2 sin ambos; aclara que en producción se valida con Pi KYC y verificación documental. Con bicicleta no se piden. rider-operations-context.tsx (autorizado en este bloque): nuevo registro riderDocuments por rider (vehículo, estado not_required / pending_review / verified, metadatos de cada archivo, verificado por y fecha), funciones submitRiderDocuments y verifyRiderDocuments, lectura tolerante a datos inválidos y se conserva al reiniciar turnos demo. DEMO: el archivo no se sube ni se guarda; solo nombre, tipo y tamaño. control-tower-view.tsx: bloque "Documentación vehicular" en la Ficha del repartidor con el estado ("No requerida · Bici", "Pendiente de revisión", "Documentación verificada ✓"), los archivos presentados y el botón "Verificar documentación" (solo Propietario y Moderador Principal; Soporte solo lee). Sin cambios en store.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: verificacion documental moto auto y aprobacion admin") |
| Visor documental y aprobación de riders nuevos en /admin | Decisión del fundador: los archivos se guardan en el navegador (IndexedDB), no solo como URL temporal, porque una URL de URL.createObjectURL deja de funcionar al recargar o al pasar a /admin en la misma pestaña. rider-operations-context.tsx: saveRiderDocumentFile y loadRiderDocumentFile (base local "omnidrop_rider_documents", sin subir nada) y fileId opcional en cada documento. role-onboarding-form.tsx: al elegir el archivo se crea una URL temporal (URL.createObjectURL) con enlace "Ver" para revisarlo en el formulario, que se libera al reemplazarlo; al enviar el alta el archivo se guarda en el navegador y su clave queda en el registro; el envío se bloquea mientras se guarda. control-tower-view.tsx: "Ver documento" abre el PDF o la imagen en una pestaña nueva (solo Propietario y Moderador Principal) y "Verificar documentación" sigue visible para ellos mientras esté pendiente; la Ficha reconoce a los riders registrados (ya no muestra "Repartidor no encontrado": usa su nombre, con KYC pendiente); las altas anteriores a la carga de documentos muestran un aviso; los nombres largos se ven completos en vez de cortarse con "…". Sin cambios en store.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: visor documental pdf imagen y aprobacion rider nuevo en admin") |
| Fase 5, bloque 1: variables, clientes y esquema SQL de Supabase | .env.local actualizado con las 3 variables de Supabase (se conservaron las demás líneas; git lo ignora). Se instaló @supabase/supabase-js 2.119.2; la instalación había subido "geist" de 1.7.2 a 1.9.2 por su versión "latest" y se volvió a 1.7.2, así que el lockfile solo agrega Supabase. lib/supabase/client.ts: cliente de navegador con las claves públicas; si faltan devuelve null y la demo sigue igual (todavía nada lo usa). lib/supabase/server.ts: cliente con la service role key, solo para rutas de servidor (no lleva NEXT_PUBLIC_; se comprobó que no aparece en los archivos del navegador). supabase/schema.sql: script idempotente con 5 tablas (pedidos, ubicación de riders, tickets, solicitudes de comercio, altas de rider), RLS activado sin políticas para la clave pública (solo el servidor accede) y Realtime para pedidos y ubicaciones; no guarda PINs ni documentos completos; el reparto en Pi es informativo, no liquidación. GET /api/health/supabase informa variables presentes (sí/no), conexión y tablas, sin mostrar claves ni datos. Resultado al cerrar: la dirección del proyecto no existe en DNS (NETWORK); hay que revisar la URL en el panel de Supabase y ejecutar schema.sql. Sin cambios en store.tsx, rider-operations-context.tsx ni lib/pi.ts. | commit de este bloque ("checkpoint: fase 5 bloque 1 env clientes y esquema sql supabase") |
| Fase 5, bloque 2: sincronización de pedidos y GPS del rider con Supabase | Decisiones del fundador: implementar aunque Supabase todavía no responda (la dirección del proyecto no existe en DNS), guardar el pedido completo con PINs en una columna nueva (modo demo), proteger con una clave de prueba compartida y dejar el GPS del celular por https para un bloque posterior. supabase/schema.sql: columna "payload" (alter table idempotente; hay que volver a ejecutar el SQL). app/api/orders: GET pedidos activos y de las últimas 24 h; POST crea; PATCH actualiza solo si nadie lo cambió antes (versión updated_at, si no 409 con la copia del servidor) y valida en servidor: el estado no retrocede, un pedido entregado o cancelado no se reabre, precio, comercio, cliente y fecha no cambian, y un rider no toma un pedido que tiene otro. app/api/rider-location: GET posiciones de los últimos 10 min; POST guarda la última posición por rider con coordenadas validadas. Ambas rutas exigen la clave OMNIDROP_SYNC_TOKEN (solo servidor, en .env.local); sin ella responden 401, y no es autorización de producción. store.tsx: un dispositivo abierto una vez con ?sync=CLAVE envía sus cambios y trae los ajenos cada 3,5 s; si la red falla sigue en modo local y reintenta; estado expuesto como cloudSync. rider-operations-context.tsx: con turno activo envía el GPS real (solo en https o localhost) con el rider que tomó el pedido en ese dispositivo, y lee las posiciones compartidas (sharedRiderLocations). Pendiente: mostrar cloudSync y las posiciones compartidas en pantalla (app-header y mapas no estaban autorizados). Sin cambios en lib/pi.ts. | commit de este bloque ("checkpoint: fase 5 bloque 2 sincronizacion pedidos y gps supabase") |
| Fase 5: permisos service_role y conexión verificada | Proyecto Supabase activo (São Paulo); .env.local con la URL corregida (fuera de git). El proyecto nuevo no daba permisos de API a las tablas creadas por SQL (error 42501): el fundador ejecutó GRANT a service_role y se agregó al final de supabase/schema.sql (idempotente; anon y authenticated siguen sin permisos). Verificado: /api/health/supabase OK con las 5 tablas; /api/orders y /api/rider-location responden 200 con la clave de prueba; la app abre desde la IP de la red Wi-Fi. Sin pedidos de prueba creados en la base. Pendiente: probar el circuito PC ↔ celular; GPS del celular requiere https. | commit de este bloque ("checkpoint: fase 5 permisos service_role y verificacion conexion ok") |
| UI: barra demo superior, wallet Test-Pi, cabecera compacta e íconos | Pestañas de rol y "Demo ▾" en una franja oscura arriba de todo (también en /admin, sin pestañas); píldora de billetera "Test-Pi 40.00" (con @usuario solo si hay sesión Pi real); cabecera en 2 filas (idioma, moneda+tasa, ciudad corta con indicador de piloto); se quitó el botón fijo "Entrar en Modo Vista Previa" de app/page.tsx; ícono de rubro ya no tapado por la foto; portada del Cliente compacta. | 774d510 |
| i18n pulido, recibo limpio, sin Split Bill y promos automáticas | Hindi: "Mandados" como "क्विक पार्सल"; "% OFF" al diccionario; marca OmniDrop con translate="no"; "Liquidación en 3 bandas" pasa a "Cálculo de reparto en 3 bandas (informativo)" en los 5 idiomas; el Cliente ya no ve el reparto interno (solo /admin); se eliminó Dividir cuenta (Split Bill); el carrito aplica solo la mejor promoción aprobada de los locales del carrito, respetando "Quitar". | 55d36d4 |
| Publicidad Pi, consola /admin, Golden Ticket e i18n | Catálogo de Posicionamiento Destacado (Hero, Top de Categoría, Promociones) con agenda semanal de cupos, oferta obligatoria, aprobación en /admin y aparición en Cliente; fichas a pantalla completa de comercio y rider (analíticas por período Hoy/7d/30d/6m/1a/Todo con histórico simulado rotulado, hitos y premios registrados, documentación), sub-pestañas Comercios/Riders con flota simulada, matriz de roles (Soporte sin analíticas ni aprobaciones, Moderador opera, Propietario total), mensajería interna y chat a pantalla completa; tarjeta Golden Ticket de Mandados; botones "Anotate como Rider" / "Agregá tu comercio". | 69aee28 |
| Bloque 0: reglas de negocio $OMNI, auditoría post-Fase 5 e higiene | Reglas: Mandados +10 $OMNI y pedidos de locales +5 fijo (financials.ts); saldo inicial 45 $OMNI por comercio y débito/reintegro de $OMNI para publicidad (store.tsx, autorizado); descuento por producto puntual en carrito y pago (store.tsx y cart-sheet.tsx, autorizado); tarifas de publicidad 50/25/12 π con bonificación por oferta (-10/-20/-30 %), texto de oferta opcional y moderación con motivo de rechazo; productos quitables y con foto (store-menu.tsx, autorizado); acordeones en Auditoría y Tablero de Comercio; historial de pedidos simulado rotulado; arreglo de cupos Hero y duplicados. Decisión del fundador 01/12: idioma inicial inglés y moneda inicial USD que el usuario puede cambiar y queda recordada (currency-context.tsx); difiere de "conservar precios en moneda local" de CLAUDE.md (el piloto sigue en ARS a elección del usuario). Auditoría integral guardada en 00_AUDITORIA_CODIGO.md (OMNIDROP_PASO_01_BASELINE.md intacto). Higiene: .env.local con PI_API_KEY (antes NEXT_PUBLIC_PI_API_KEY, sin uso en código); tsconfig.tsbuildinfo fuera del índice y en .gitignore; allowBuilds definido. Pendiente del fundador: rotar claves compartidas en el chat (Supabase secret, clave de sincronización). | 178d3d9 |
| Bloque 1: modo demo separado y rótulos simulados | Una sola bandera de demo (previewMode). PIN demo 1234 solo en Vista Previa; en Pi Browser Comercio y Rider muestran "Acceso con rol verificado" (antes la compuerta dejaba entrar sin nada). Bases simuladas de /admin solo en demo y rotuladas "Base simulada · Demo". | 4ac48b1 |
| Bloque 2: PINs y custodia en servidor, fechas del servidor | PINs y token QR fuera de los pedidos sincronizados (hash en omnidrop_order_secrets). Retiro y entrega validados en POST /api/orders/custody. POST solo crea pedidos "new" (mandados "ready", autorizado). Fechas del servidor. El comercio emite el código de retiro al aceptar (autorizado). rider-view espera la validación del servidor (autorizado). /api/health/supabase protegido y con detección correcta de tablas. "Ventas Hoy" sin base simulada fuera de demo. SQL ejecutado por el fundador. | 01bd7d4 |
| Bloque 3: identidad Pi en servidor, usuarios y límite de intentos | /api/session verifica el accessToken con Pi Platform (/v2/me) y emite cookie httpOnly firmada (12 h). Tabla omnidrop_users (rol customer por defecto, roles asignados nunca se pisan, actor_id para comercio/rider). Segunda llamada a Pi.authenticate en pi-auth-context para obtener el token (autorizado; lib/pi.ts intacto). Custodia y GPS registran el actor (demo_sync o pi:<uid>) y validan rol con sesión Pi. 5 intentos de PIN por pedido y tipo, luego 429 por 15 min. Pendiente del fundador: correr el SQL del bloque y probar en Pi Browser. | 130aebb |
| Bloque 3B: tesorería discrecional, tarifas por tramos y auditoría | "Tesorería OmniDrop · Asignación Presupuestaria": 100 % de la comisión a OmniDrop, partidas orientativas editables por el Propietario (Operación/Infraestructura/Soporte 40 %, Reserva/Equipamiento/Crecimiento 30 %, Margen Operativo/Fundador = resto) con restablecer 40/30/30; soporte y moderación por acuerdo fijo o por ticket. Tarifa del rider por tramos: hasta 2 km 0,50 π; 2 a 4 km 0,75 π; más de 4 km 1,00 π + 0,15 π/km extra, editables en /admin; pedidos existentes conservan su tarifa. Texto de Mandados con los tramos (customer-view e i18n, autorizado). Base simulada rotulada en Comisiones solo en demo. 00_AUDITORIA_CODIGO.md con estado vigente (Parte A). | commit de este bloque ("checkpoint: bloque 3b tesoreria discrecional, tarifas por tramos y auditoria actualizada") |

Fase 2 (2A, 2B, 2C, 2D) completa.
Comprobación en cada bloque: TypeScript sin errores.
No hay tests automáticos ni build ejecutado.

### Fase 3 y Fase 4: estado
- Hecho: el build valida tipos (ESLint sigue ignorado en build
  porque no está instalado).
- Hecho: navegación Admin, roles Propietario/Soporte en la vista,
  barra inferior sin tapar contenido, banner Express accesible.
- Los roles de Admin se aplican en la vista de la demo;
  no son autorización real de servidor (Fase 5).
- Pendiente Fase 3: pruebas reproducibles, lint y build planificado.

### Pendientes conocidos
- Fase 3: pruebas reproducibles de las reglas críticas, lint y build planificado.
- Cliente ausente y prueba de entrega sin PIN (Fase 7).
- Turno único compartido por todos los riders demo; zona sin geocerca.
- Mandados con cupón de envío gratis: falta registrar el subsidio de plataforma.
- Comercio ve "comisión" negativa en pedidos con envío gratis.
- Link "Ruta GPS" a Google Maps quedó fuera al quitar el cartel del mapa.
- Textos nuevos de Rider escritos en la vista, no en lib/i18n.tsx.

### Decisión de pagos (fundador, 29/11/2026)
- Se usará Pi.createPayment (User-to-App) con backend propio:
  rutas de servidor para aprobar y completar pagos, clave PI_API_KEY
  solo en servidor y recuperación de pagos incompletos.
- Va en la Fase 6, después de completar el backend compartido
  en Supabase (Fase 5): sin backend compartido, un pago real
  no llega al comercio ni al rider.
- Antes de integrar, verificar el flujo con la documentación
  oficial de Pi (línea paralela, sección 11).
- No modificar lib/pi.ts, Pi.init ni Pi.authenticate sin
  autorización explícita del fundador.
- Textos legales: falta publicar un canal oficial de contacto
  y la revisión legal antes del lanzamiento abierto.

### Bloques 7A–7E-1: app compañera OmniDrop π Rider (03/12/2026)
Numeración de bloques de trabajo: no es la "Fase 7" de este plan
(excepciones operativas, sección 14), que sigue pendiente.

| Bloque | Qué quedó | Commit |
|---|---|---|
| 7A | GPS del rider con sesión Pi; el cliente ve en vivo solo al rider de su pedido listo; credencial firmada para el celular del rider (/api/rider-device/link, /poll). | bdc855a |
| 7B | App Android compañera (Capacitor, carpeta rider-companion/, fuera de Vercel y de tsconfig) con GPS en segundo plano y aviso de pedidos nuevos. | 50e3816 |
| 7C | Paquete com.omnidrop.pi.rider "OmniDrop π Rider"; credencial permanente, revocada al vincular otro celular o suspender la cuenta (omnidrop_users.rider_device_id); enlace omnidrop-rider://start; guardián de GPS; tarjeta de descarga en Perfil; "Iniciar turno" exige la app para riders reales. APK publicado en GitHub Releases. | 728d5cb |
| 7D | Vinculación atómica (la app verifica la credencial con el servidor antes de guardarla y muestra el motivo exacto); "Copiar" con confirmación y código de 6 letras; servicio nativo Java START_STICKY siempre prendido ("Esperando turno") que manda GPS solo con turno activo, informado por Pi Browser (omnidrop_users.rider_shift) y con señal de vida (rider_device_seen_at); asistente bloqueante de 4 permisos. | a3d9cac |
| 7E-1 | Vínculo permanente en la web: en uso normal solo "✅ App activa"; sin señal reciente, solo el aviso "Abrí la app OmniDrop π Rider en tu celular para activar el GPS", con "Descargar / reinstalar la app" y "¿Borraste la app? Reactivar" (credencial nueva, 1 celular por cuenta). Sin cambios en el APK. | commit "checkpoint: bloque 7e-1 vinculo permanente y reconexion automatica" |

Pendientes del fundador: correr en Supabase el SQL de 7C y 7D
(supabase/schema.sql, sección omnidrop_users) y probar en celular real
(Xiaomi: activar "Inicio automático").
Límites: tras reiniciar el celular hay que abrir la app una vez; el
turno queda activo en el servidor hasta terminarlo en Pi Browser.
La app compañera todavía muestra "¿Cambiaste de celular? Reemplazar
dispositivo": se quita en el próximo APK.

### Numeración única (desde el 03/12/2026)
- **Fases 0–9** (secciones 6 a 16) son la hoja de ruta. No se renumeran.
- **Bloques de trabajo ya cerrados**, cada uno con su fase:

  | Bloques | Fase |
  |---|---|
  | 0, 1, 2, 3, 3B | Fases 2–5: núcleo, identidad y custodia en el servidor |
  | 4A–4C, 5 | Fase 5: Supabase y estado compartido |
  | 6A–6D | Fase 6: Pi Testnet, pagos reales, acceso por rol y turnos |
  | 7A–7E-1 | Línea "App compañera OmniDrop π Rider", dentro de la Fase 6. **No es** la Fase 7 (excepciones operativas), que sigue pendiente |

- **Bloques nuevos:**
  - primero **R1…R11** (remediación, abajo), uno por vez y sin mezclar;
  - después, el nombre `F<fase>.<n>`; por ejemplo, el onboarding del rider (ex 7E-2) pasa a ser `F6.1`, y la Fase 7 empieza en `F7.1`.

### Plan de Remediación Ordenado (antes de nuevas funciones)
Fuente: AUDITORIA_PROYECTO.md. Cada bloque cumple el ciclo habitual:
1. diagnóstico;
2. autorización del fundador;
3. cambio acotado;
4. TypeScript, pruebas críticas y una simulación del servidor que cubra el arreglo;
5. checkpoint y push.

| Bloque | Qué arregla | Hallazgos | Toca |
|---|---|---|---|
| R1 | Vinculación en Pi Browser: confirmación dentro de la pantalla en lugar de `window.confirm`, botones grandes y separados ("Reactivar" ≠ "Descargar"), credencial nueva guardada hasta que la app dé señal, "Iniciar turno" sin doble disparo, enlace a la app sin reemplazar la página | B1, M9 | web (`rider-view.tsx`) |
| R2 | APK v1.1.0: versión visible y `versionCode` creciente; `allowBackup=false`; notificación del servicio antes de cerrarse; pedidos nuevos solo en turno; paso "Inicio automático" de Xiaomi; reinicio tras apagar el celular si Android lo permite; nuevo Release | B2, M11, menores de la app | `rider-companion/` + Release |
| R3 | Precio de pagos reales: el servidor decide el envío gratis y la comisión; solo `/api/pi/complete` crea pedidos pagados; un pedido por local y pago; reintento en `complete`; índice único por cotización activa (SQL nuevo) | C1, C2, M2, M3, M7 | `app/api/orders`, `app/api/pi`, `schema.sql` |
| R4 | Integridad de pedidos: mandados reales (local de mandados, sin productos y con cotización); campos de dinero congelados; tope al bono; tabla de cambios de estado por rol; solo el rider reclama | C3, C4, C7, M1 | `app/api/orders` |
| R5 | Estado compartido: cada comercio solo escribe su local; aprobaciones solo admin; lectura filtrada por rol | C5 + menor | `app/api/shared-state` |
| R6 | Clave de demo solo en `demo_local`; cobro obligatorio fuera de demo (también Mainnet); chequeo de salud con columnas, accesible al admin | C6, M4, B3 | `shared.ts`, `orders`, `health` |
| R7 | Privacidad del rider: resumen sin teléfono ni dirección antes de tomar el pedido; filtro en la base; `orderId` de ubicación validado | M5 + menor | `app/api/orders`, `rider-location` |
| R8 | Turno y GPS: el turno vence (~12 h sin aviso); "app activa" exige GPS reciente; estado de admin leído del rider correcto | M8 + menor | `rider-device/*` |
| R9 | Pagos del lado cliente: reintento de `complete`, bloqueo de doble toque, red "Pi Testnet" validada, limpieza de pedidos de pagos abandonados | M10 + menores | `pi-payment-client.ts`, `cart-sheet.tsx`, `pi/approve` |
| R10 | Límites de frecuencia en cotización, sesión y aprobación; cerrar sesión invalida la copia Bearer | M6 + menor | `app/api/*` |
| R11 | Menores restantes (bocina al abrir, documentos en `/admin`, valores fuera de rango) + mover las simulaciones del servidor a `scripts/` | menores, deuda técnica | varios |

**Orden:**
- R1 y R2 primero, porque bloquean las pruebas en el celular.
- R3 a R6 cierran los riesgos de dinero y acceso: van antes de cualquier prueba con usuarios reales.
- R7 a R11 completan la remediación.

**Pendiente del fundador ahora:**
- Correr `supabase/schema.sql` completo en el SQL Editor de Supabase (es idempotente). Incluye el SQL de 7C, 7D, R3 y R10.
- Comprobarlo en `/admin`, tarjeta "Estado de la base de datos" (botón "Revisar", solo Propietario).
- Revisar a mano el índice único de R3 en el SQL Editor: `select indexname from pg_indexes where indexname = 'omnidrop_payments_live_quote_idx';` (debe devolver 1 fila).

### Remediación: bloques cerrados (03/12/2026) — remediación R1–R11 completa
| Bloque | Qué quedó | Commit |
|---|---|---|
| R1 | Vinculación en Pi Browser sin `window.confirm`: confirmación en pantalla, botones de 44 px separados, credencial pendiente guardada, "Iniciar turno" sin doble disparo. | 5e662b4 |
| R2 | APK v1.1.0 (versionCode 2) con versión visible, arranque automático tras reiniciar o actualizar, paso "Inicio automático" de Xiaomi, `allowBackup=false`. | 281dd15 |
| R3 | Pagos reales: el servidor decide precio, envío gratis y comisión; solo `/api/pi/complete` crea pedidos pagados; cotización usada en forma atómica (`omnidrop_quote_use`) e índice único por cotización activa; cupones $OMNI desactivados con pago real. | 6f4be58 |
| R4 | Integridad de pedidos: mandado = local de mandados, sin productos y con cotización; campos de dinero congelados; bono de puntualidad entre 0 y 0,2 π; cambios de estado por rol; el rider solo se asigna a sí mismo. | 46e48ce |
| R5 | Estado compartido: cada comercio escribe solo su local; aprueban Admin y Moderador Principal; lectura filtrada por rol (sin tesorería, sin suspensiones de otros riders); cupón de envío gratis ignorado en mandados con pago real. | 82f85b7 |
| R6 | Clave de demo solo en `demo_local`; cobro obligatorio fuera de la demo local y Mainnet sin pedidos nuevos (`mainnet_blocked`); `/api/health/supabase` para el Propietario con tablas, columnas y funciones SQL, y tarjeta "Estado de la base de datos" en `/admin`. | 164ad8c |
| R7 | Privacidad del rider: resumen sin cliente, dirección exacta, teléfono ni detalle del mandado antes de tomar el pedido (zona ~1 km); el rider no puede pisar esos datos; filtro en la base; `orderId` de la ubicación validado. | 247728a |
| R8 | El turno vence tras 12 h sin aviso de Pi Browser; "app activa" exige GPS reciente del celular en turno (2 min de gracia); el admin ve el estado del rider consultado. | 9ae85d8 |
| R9 | Pagos del lado cliente: reintento automático de `/api/pi/complete` (2–60 s, sin duplicados); "Pagar" bloqueado desde el primer toque; solo "Pi Testnet"; si Pi tarda no se cancela el pago nuevo; pagos abandonados (30 min sin firmar, confirmado con Pi) y cancelados sin códigos. | d72f545 |
| R10 | Límites de frecuencia (sesión 20/min por IP; cotización 10/min y 60/h; aprobación 30/min y 10 pagos nuevos cada 10 min) y "Cerrar sesión en todos los dispositivos" (columna `session_valid_after`, SQL nuevo). | ce5153d |
| R11 | Bocina silenciosa los primeros 10 s al abrir; documentos de `/admin` dentro de la página; topes de 10 000 π y 50 km, minutos enteros y 422 `invalid_value` en lugar de 502; simulaciones del servidor en `scripts/simulations/`. | checkpoint de R11 |

Simulaciones del servidor: `scripts/simulations/` (una base Supabase en memoria y la API de Pi simulada, sin red ni claves reales). Se corren todas con
`node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs`.

### Fase 6: bloques F6 cerrados
| Bloque | Qué quedó | Commit |
|---|---|---|
| F6.1 | Onboarding del rider (ex 7E-2): ventana modal en la pantalla principal para riders reales cuyo celular nunca dio señal. Paso 1 "Instalar": descarga del APK con confirmación de un toque (evita descargas repetidas), recordatorio de los 4 permisos y de "Inicio automático" en Xiaomi/HyperOS, y la casilla "Ya descargué e instalé la app en este celular". Paso 2 "Vincular": credencial generada una sola vez (o la pendiente, que sobrevive a recargas), consulta cada 5 s y cierre solo con la primera señal real de la app (`lastSeenAt`). "Ahora no" la oculta por la sesión; iniciar turno sigue exigiendo la app. Regla en `lib/omnidrop/rider-onboarding.ts` con su simulación. Sin cambios en servidor, APK ni pagos. | checkpoint de F6.1 |
| F6.2 | Cierre automático del turno agendado. Regla única en `lib/omnidrop/shift-end.ts` (abierto / últimos 5 min / terminado), usada por pantalla y servidor. Últimos 5 min: aviso "Tu turno termina en X min: ya no podés tomar pedidos nuevos.", sin Aceptar ni Rechazar (sin penalidad) y sin bocina. Al vencer sin pedido en curso: cierre solo y "Tu turno ha finalizado." (la sesión se guarda hasta la hora de fin aunque la app estuviera cerrada). Con pedido en curso: "Finalizando al entregar: tu turno se cierra cuando completes este pedido." y cierre al no quedar pedidos. No se puede iniciar un turno agendado con 5 min o menos. Servidor: `rider_shift.endsAt` (jsonb, sin migración); `shiftActive` apaga el turno 2 min después del fin salvo pedido abierto, así el APK corta GPS y alarma aunque Pi Browser esté cerrado; `poll` no ofrece pedidos en los últimos 5 min. Demo: "Simular fin de turno" solo en Herramientas de demo (vista previa). Alta demanda (sin hora de fin) no cambia. Limitación: el servidor no rechaza tomar un pedido en los últimos 5 min (bloqueo de pantalla). Simulaciones: `f62-shift-end` nueva y `r08` ampliada. Sin cambios en APK, `schema.sql`, `lib/pi*.ts` ni pagos. | checkpoint de F6.2 |
| F6.3 | Avisos al Cliente (instancias 1 y 3). Pantalla del Cliente: el primer toque desbloquea el sonido y cada mensaje nuevo del rider (incluido "Estoy en la puerta") suena con un din-don suave y vibra, si "Recibir avisos" está prendido (10 s de silencio al abrir, R11). Teléfono / WhatsApp opcional en el carrito y en Mandados, con el prefijo del país (+54 por defecto), validado y recordado en el celular; solo lo ve el rider que lleva el pedido (R7, sin cambios en el servidor). Rider: botón "💬 Avisar por WhatsApp" junto a Llamar, solo después del retiro y si hay teléfono; abre WhatsApp con "Hola, soy tu rider de OmniDrop π. Estoy en la puerta con tu pedido." (agrega el 9 de celular para +54) y queda registrado en el chat. Fuera de este bloque: Pi Platform Notification Center (F6.3b, verificar antes la documentación oficial de Pi) y avisos del navegador/Web Push. Simulaciones `r11` ampliada y `f63-customer-contact` nueva. Sin cambios en `app/api/*`, `schema.sql`, `rider-companion/`, `lib/pi*.ts` ni pagos. | checkpoint de este bloque |

### Línea GPS y alertas del rider (Camino B) y arreglos de pruebas reales (03–04/12/2026)
Fuente: `AUDITORIA_GPS_Y_SEGUNDO_PLANO.md` (Camino B: Pi Browser + app compañera). Filas agregadas el 04/12/2026: estos bloques estaban en git pero faltaban en este registro.

| Bloque | Qué quedó | Commit |
|---|---|---|
| Auditoría GPS | Auditoría técnica de GPS, mapas y segundo plano, y comparación con una segunda opinión externa (Camino B). | 9520ab2 |
| Bloque 1 | Verdad visual del GPS: el punto propio del rider sale de una sola fuente y nunca salta al centro de la ciudad; cámara estable con "◎ Centrar"; frescura con la hora del servidor (En vivo / Hace X s / señal débil / sin señal reciente); llegada al local solo con una lectura de 30 s o menos y 100 m o mejor; el cliente no ve una posición demo en modo real. `lib/omnidrop/location-freshness.ts` y simulación `b1`. | 2743e91 |
| Bloque 2a | Servidor sin migración: un solo escritor de ubicación (con señal del celular en los últimos 120 s, la escritura web se ignora con `device_is_source`); lecturas de más de 20 s descartadas (`stale_fix`); `order_id` deducido del pedido abierto del rider (R7); `source` y `serverTime` en la lectura; `appAlive` y `shiftState` en `/api/rider-device/status`. | ffe3d9e |
| Bloques 3 y 4 (APK v1.2.0) | versionCode 3: bloqueo de suspensión solo con turno activo y red en su propio hilo; alarma de bolsillo (canal `omnidrop_orders_alarm`, sonido en bucle con el volumen de alarma hasta 30 s, vibración, "Silenciar", regla R11 con aviso silencioso "Hay N pedidos esperando"); proveedor de ubicación fusionado de Android sin Play Services, con filtros de edad, precisión y saltos, y modo descanso. Release `v1.2.0-rider`. | 73d48fd |
| Ajuste GPS web | GPS sin límite geográfico; radio de Mar del Plata de 14 km solo para iniciar el turno; en Perfil, el estado primero y los botones "Reactivar" y "Descargar / actualizar app" siempre visibles. | ebe5ec9 |
| Arreglo de sesión | `/api/session`: un usuario nuevo al que Pi no le manda el nombre entra como cliente con un nombre provisorio `pioneer_…`; el registro de Vercel guarda el código y los campos de la respuesta de Pi, nunca el token. | b264809 |
| Arreglo de PIN y mapa | Comercio: el PIN/QR de retiro se vuelve a pedir si se descarta o cambia el estado, y una respuesta vieja no pisa un código recién emitido. Rider admin: el mapa usa la ubicación publicada por la app (2 min o menos) antes que el GPS de la pantalla. | 23d3429 |
| Alerta de pedidos nuevos (APK v1.2.1) | Web: cualquier toque o tecla desbloquea el sonido, y lo reactiva si Android lo suspendió; aviso "🔇 Tocá la pantalla una vez para activar el sonido de pedidos nuevos."; bocina del Rider 3 veces (unos 2 s) solo en turno, sin pausa y fuera de los últimos 5 min (Comercio igual); sincronización inmediata al volver al frente (el intervalo de 3,5 s no cambia). APK v1.2.1 (versionCode 4): consulta de pedidos cada 5 s en turno y 15 s fuera de turno o en pausa, así la alarma llega antes y se corta antes al tomar el pedido; botón "🔔 Probar alarma (5 s)" con el aviso "Suena con el volumen de ALARMA del celular". Simulación `r11` ampliada. Sin cambios en servidor, `schema.sql`, `lib/pi*.ts` ni pagos. Release `v1.2.1-rider` no publicado: lo reemplaza v1.2.2. | e3a931c |
| APK v1.2.2 | versionCode 5. La alarma arranca al 20 % y sube al 100 % en 7 s, y sigue sonando hasta 30 s; si entra otro pedido mientras suena, no se reinicia ni baja el volumen. Botón "🔔 Probar alarma (12 s)" (alcanza para escuchar la subida completa) con el aviso "Suena con el volumen de ALARMA del celular". Web: etiqueta de descarga "(v1.2.2)"; Comercio desbloquea el sonido con el primer toque, como el Rider, y mantiene 1 pitido. Sin cambios en servidor, `schema.sql`, `lib/pi*.ts` ni pagos. Pendiente: Release `v1.2.2-rider` (mientras no se publique, el botón de descarga baja v1.2.0). | checkpoint de este bloque |

### Próximo bloque
A definir por el fundador.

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

Backlog del fundador (definido, sin implementar):
- Vista dedicada al tocar "Repartiendo" en Rider, en lugar del
  menú desplegable simple actual (pausas y fin de turno).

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

Backlog del fundador (definido, sin implementar):
- Cupos dinámicos de turnos según la demanda esperada por día y
  franja horaria. Ejemplo: muchos cupos viernes a domingo de noche,
  pocos cupos lunes a la mañana. Requiere datos de demanda reales
  o estimados; no inventar cifras sin fuente.
- Grupos de actividad y puntaje de riders para priorizar turnos
  (anotado en el bloque de turnos; fuera de alcance por ahora).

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

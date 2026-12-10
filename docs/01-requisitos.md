# E1 — Requisitos funcionales y no funcionales

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09). Los `[PRO]` menores que quedan se listan en §8.2.
**Depende de:** [E0](00-fuentes-y-vacios.md) §4.1

Convención de origen: `[RUB-xx]` rúbrica · `[CLA]` CLAUDE.md · `[DEC V-xx]` decisión
aprobada · `[PRO]` **propuesta pendiente de aprobación**.

Prioridad (MoSCoW):
- **M** (*Must*): imprescindible para la demostración.
- **S** (*Should*): pedido por la rúbrica, pero no forma parte del guion de la demo.
- **C** (*Could*): deseable.

---

## 1. Glosario

| Término | Definición |
|---|---|
| **Incidente** | Situación de emergencia simulada registrada en el sistema: emergencia, accidente, incendio o situación de riesgo `[RUB-G2]`. |
| **Brigadista / Unidad** | Persona de campo que atiende incidentes con un smartwatch. Para el sistema, brigadista y unidad son lo mismo `[DEC V-01]`. |
| **Administrador** | Persona que registra incidentes, asigna brigadistas y da seguimiento desde el smartphone `[RUB-P1..P5]`. |
| **Centro de operaciones** | Pantalla de Smart TV que muestra el panorama general `[RUB-T1]`. |
| **Asignación / Misión** | Vínculo entre un incidente y el brigadista que lo atiende. Desde el reloj se presenta como "misión" `[RUB-D3]`. |
| **Etapa** | Estado del incidente dentro de su ciclo de atención (§4) `[DEC V-03]`. |
| **Disponibilidad** | Estado operativo de un brigadista: Disponible, En misión o Fuera de servicio (§5) `[INT-06]`. |
| **Solicitud de apoyo** | Aviso que el brigadista envía desde el reloj durante una misión `[RUB-W3]`. |
| **Bitácora (historial)** | Registro cronológico e inmodificable de todo lo que ocurre en un incidente `[RUB-D5]` `[INT-04]`. |

## 2. Actores (resumen; detalle en E2)

| Actor | Dispositivo | Tipo |
|---|---|---|
| Administrador | Smartphone (Android) | Humano |
| Brigadista | Smartwatch (Wear OS) | Humano |
| Observador del centro de operaciones | Smart TV (React) | Humano, solo lectura `[INT-11]` |
| Sistema (backend) | — | Interno: valida, persiste, difunde eventos, calcula tiempos |

## 3. Requisitos funcionales

### 3.1 Gestión de incidentes (Smartphone)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-01 | El administrador registra un incidente con **tipo**, **descripción**, **ubicación** y **prioridad**. | RUB-P1, P2, P3, G2 | M |
| RF-02 | La ubicación del incidente se captura en un **mapa** (seleccionando un punto) o con la ubicación actual del dispositivo, y se guarda como latitud y longitud. Se puede agregar una referencia textual (calle, punto de referencia). | RUB-P2, R1 · forma de captura `[PRO]` | M |
| RF-03 | El tipo de incidente se elige de un catálogo cerrado: **Emergencia, Accidente, Incendio, Situación de riesgo**. | RUB-G2 · DEC V-11 | M |
| RF-04 | La prioridad se elige de una escala de 4 niveles: **Baja, Media, Alta, Crítica**. | RUB-P3, R3 · DEC V-10 | M |
| RF-05 | El administrador consulta la lista de incidentes, filtra por etapa y prioridad, y la ordena por prioridad y antigüedad. | RUB-P5, R5 | M |
| RF-06 | El administrador ve el detalle de un incidente: datos, etapa actual, brigadista asignado, su ubicación y la bitácora. | RUB-P5, D5 | M |
| RF-07 | El administrador puede **cancelar** un incidente que no esté cerrado, indicando un motivo. | DEC V-03 (estado Cancelado) | S |
| RF-08 | El administrador puede editar descripción y prioridad mientras el incidente no esté cerrado ni cancelado. Cada cambio queda en la bitácora. | RUB-P3 · edición `[PRO]` | S |

### 3.2 Asignación (Smartphone → Smartwatch)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-10 | El administrador asigna **manualmente** un brigadista a un incidente. | RUB-P4, D2, DEC V-05 | M |
| RF-11 | Solo se pueden asignar brigadistas con disponibilidad **Disponible**. | RUB-R2 · DEC V-01 | M |
| RF-12 | Un incidente tiene **como máximo un** brigadista con asignación activa. | DEC V-02 | M |
| RF-13 | Un brigadista tiene **como máximo una** asignación activa. | `[PRO]` (consecuencia lógica de RF-11) | M |
| RF-14 | Al elegir a quién asignar, el administrador ve la lista de brigadistas disponibles con su **distancia al incidente**, solo como dato informativo, sin recomendación. | RUB-R1, R2 · `[PRO]` (compatible con asignación manual) | C |
| RF-15 | Si una asignación es rechazada o cancelada, el administrador puede asignar a otro brigadista. | DEC V-03 (estado Rechazado) | M |

### 3.3 Misión y etapas (Smartwatch)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-20 | El brigadista recibe en el reloj, en tiempo real, la nueva asignación: tipo, prioridad, descripción breve y distancia o dirección. | RUB-W1, D3, R4 | M |
| RF-21 | El brigadista **acepta** la misión desde el reloj. | RUB-W1, D3 | M |
| RF-22 | El brigadista puede **rechazar** la misión, con un motivo elegido de una lista corta. | DEC V-03 · reglas pendientes V-04 | S |
| RF-23 | El brigadista avanza las etapas desde el reloj: En camino → En sitio → Controlado. | RUB-W4, D4 | M |
| RF-24 | El sistema solo permite las transiciones definidas en §4. Cualquier otra se rechaza con un error explícito. | CLA §4 (validación) | M |
| RF-25 | El brigadista puede marcarse como **Disponible** o **Fuera de servicio** cuando no tiene misión activa. | RUB-W4 `[INT]` (“cambios de estado”) · `[PRO]` | S |

### 3.4 Ubicación de brigadistas (Smartwatch)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-30 | El reloj envía la ubicación del brigadista al backend usando la fuente disponible: GPS del reloj si existe; si no, una alternativa (§3.4.1). | RUB-W2, R1, INT-05 | M |
| RF-31 | La ubicación se envía periódicamente mientras el brigadista está en servicio, con un intervalo configurable. | RUB-W2 · intervalo `[PRO]` | M |
| RF-32 | El backend guarda la última ubicación conocida de cada brigadista y la hora en que se recibió. | RUB-T1, P5 | M |
| RF-33 | Durante una misión, el backend guarda el **recorrido** (serie de puntos) asociado a la asignación. | RUB-P5 · `[PRO]` | C |

#### 3.4.1 Fuente de ubicación alternativa `[PRO]`

Si el dispositivo no tiene GPS o la demo corre en emulador, el reloj ofrece un
**modo simulado**: ubicación fija configurada o una ruta predefinida hacia el
incidente. Cada punto se marca con su fuente (`gps`, `network`, `simulated`)
para que nadie confunda datos simulados con reales. Queda sujeto a V-12.

### 3.5 Solicitud de apoyo (Smartwatch)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-40 | Durante una misión activa, el brigadista envía una **solicitud de apoyo** desde el reloj con una o dos acciones. | RUB-W3 | M |
| RF-41 | La solicitud incluye: incidente, brigadista, ubicación, hora y tipo de apoyo (catálogo corto). | RUB-W3 · contenido pendiente V-07 | M |
| RF-42 | La solicitud aparece como **alerta** en el smartphone y en la TV, y queda en la bitácora. | RUB-R4 · destinatarios pendientes V-07 | M |
| RF-43 | El administrador marca la solicitud como **atendida**. | `[PRO]` | S |

> Con un solo brigadista por incidente (V-02), atender el apoyo no implica
> asignar otro brigadista al mismo incidente. Si más adelante se aprueban varios
> brigadistas, este será el punto de extensión.

### 3.6 Centro de operaciones (Smart TV)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-50 | Mostrar un **mapa** con los incidentes activos y los brigadistas, con simbología diferenciada por tipo, prioridad y disponibilidad. | RUB-T1, X1, X2 | M |
| RF-51 | Mostrar la **lista de incidentes activos** ordenada por prioridad, con etapa actual y brigadista asignado. | RUB-T2, T4, R5 | M |
| RF-52 | Mostrar las **unidades disponibles** (brigadistas con disponibilidad Disponible) y el total por disponibilidad. | RUB-T3, DEC V-01 | M |
| RF-53 | Mostrar los **tiempos de atención** de cada incidente activo: tiempo transcurrido en la etapa actual y tiempo total desde el registro. | RUB-T5 | M |
| RF-54 | Mostrar indicadores agregados de tiempos para incidentes cerrados (p. ej. tiempo promedio de respuesta y de atención). | RUB-T5 · `[PRO]` | C |
| RF-55 | Todo se actualiza **en tiempo real**, sin recargar la página. | RUB-R5, CLA §4 | M |
| RF-56 | Las **alertas** (nuevo incidente de prioridad **Crítica**, solicitud de apoyo, rechazo) se destacan visualmente. | RUB-R4 | M |
| RF-57 | La TV es de **solo lectura**: no modifica datos. | INT-11 `[PRO]` | M |

### 3.7 Historial y tiempos (Sistema)

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-60 | Cada cambio de etapa, asignación, rechazo, solicitud de apoyo, edición y cancelación genera una entrada en la **bitácora** del incidente: quién, qué, cuándo, desde qué dispositivo. | RUB-D5, INT-04 | M |
| RF-61 | La bitácora es de **solo agregar**: sus entradas no se modifican ni se borran. | INT-04 | M |
| RF-62 | Todas las marcas de tiempo las asigna el **servidor**. | INT-03 | M |
| RF-63 | Al cerrar el incidente se puede consultar el historial completo y los tiempos por etapa. | RUB-D5, T5 | M |
| RF-64 | Los tiempos de atención se calculan a partir de la bitácora: respuesta (Registrado → Aceptado), traslado (En camino → En sitio), atención (En sitio → Controlado) y total (Registrado → Cerrado). | RUB-T5, INT-03 · definiciones `[PRO]` | M |

### 3.8 Recursos públicos

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-70 | Los mapas usan **cartografía real** de un proveedor público. | RUB-X1 · proveedor en E4 | M |
| RF-71 | La iconografía se basa en una **simbología pública de protección civil de México**: NOM-003-SSPC-2011 (antes NOM-003-SEGOB-2011) y, para el mapa, la referencia cartográfica que se defina en E4. | RUB-X2 · DEC V-08 | S |
| RF-72 | El sistema muestra un **directorio público de emergencias de México** (p. ej. 911) solo como consulta. Nunca marca, envía mensajes ni contacta esos números. | RUB-X3, S1, CLA §9 | S |
| RF-73 | Cada tipo de incidente puede mostrar una **guía breve de actuación** basada en protocolos públicos, citando la fuente. | RUB-X4 · `[PRO]` | C |

### 3.9 Usuarios y acceso

| ID | Requisito | Origen | Prio |
|---|---|---|---|
| RF-80 | Administradores y brigadistas **inician sesión** antes de operar. | CLA §4 (seguridad) · mecanismo en E4 | M |
| RF-81 | El sistema aplica permisos por rol: solo el administrador registra, asigna y cancela; solo el brigadista asignado acepta, rechaza y avanza etapas de su misión. | `[PRO]` · V-09 | M |
| RF-82 | La TV accede sin usuario personal, con un mecanismo de solo lectura (p. ej. token de pantalla). | `[PRO]` · V-09 | M |
| RF-83 | Los usuarios de demostración se crean con datos **ficticios** (datos semilla). | CLA §9 | M |

## 4. Máquina de estados del incidente `[DEC V-03]`

```mermaid
stateDiagram-v2
    [*] --> Registrado
    Registrado --> Asignado: Administrador asigna
    Asignado --> Aceptado: Brigadista acepta
    Asignado --> Rechazado: Brigadista rechaza
    Rechazado --> Asignado: Administrador reasigna
    Aceptado --> EnCamino: Brigadista
    EnCamino --> EnSitio: Brigadista
    EnSitio --> Controlado: Brigadista
    Controlado --> Cerrado: ver V-06
    Registrado --> Cancelado: Administrador
    Asignado --> Cancelado: Administrador
    Rechazado --> Cancelado: Administrador
    Aceptado --> Cancelado: Administrador
    EnCamino --> Cancelado: Administrador
    EnSitio --> Cancelado: Administrador
    Controlado --> Cancelado: Administrador
    Cerrado --> [*]
    Cancelado --> [*]
```

| De | A | Quién | Efecto sobre la disponibilidad del brigadista |
|---|---|---|---|
| Registrado | Asignado | Administrador | Disponible → En misión |
| Asignado | Aceptado | Brigadista asignado | — |
| Asignado | Rechazado | Brigadista asignado | En misión → Disponible |
| Rechazado | Asignado | Administrador (otro brigadista o el mismo) | Disponible → En misión |
| Aceptado | En camino | Brigadista asignado | — |
| En camino | En sitio | Brigadista asignado | — |
| En sitio | Controlado | Brigadista asignado | — |
| Controlado | Cerrado | **Pendiente V-06** · propuesta: Administrador | En misión → Disponible `[PRO]` |
| cualquiera activo | Cancelado | Administrador | En misión → Disponible |

**Puntos de esta tabla que requieren tu aprobación:**

1. **Rechazado como estado del incidente.** Lo trato como un estado de espera
   mientras se reasigna, para que quede claro en la TV ("necesita reasignación").
   La alternativa es volver directo a Registrado y dejar el rechazo solo en la
   bitácora. **Recomiendo mantenerlo**, porque se ve en tiempo real y no se
   pierde.
2. **Quién cierra (V-06).** Propuesta: el brigadista llega a *Controlado* y el
   administrador *cierra* desde el smartphone, después de revisar el historial.
   Así cada actor tiene una acción en la demo y el administrador valida el cierre.
3. **Cuándo queda libre el brigadista.** Propuesta: al pasar a *Cerrado*. La
   alternativa es liberarlo al pasar a *Controlado*, para que pueda recibir otro
   incidente mientras el administrador cierra.
4. **Expiración de la asignación (V-04).** Propuesta: **no** se implementa en la
   primera versión. Si el brigadista no responde, el administrador puede
   cancelar o reasignar.

## 5. Disponibilidad del brigadista `[INT-06]` `[PRO]`

| Disponibilidad | Significado | Quién la cambia |
|---|---|---|
| Disponible | En servicio y sin misión activa | Brigadista (RF-25) o el sistema al terminar una misión |
| En misión | Tiene una asignación activa | Solo el sistema (por transición del incidente) |
| Fuera de servicio | No asignable | Brigadista (RF-25) |

Adicionalmente, la TV muestra como **sin conexión** a un brigadista cuya última
ubicación tenga más de N segundos de antigüedad, con **N = 150** (aprobado en H5.6, 2026-12-09; antes 60, aprobado en H2.3).
150 s son dos veces y media el envío del reloj estando disponible (60 s): un punto perdido no lo marca sin conexión.
Este dato se **calcula** y no se guarda como disponibilidad.

## 6. Requisitos no funcionales

| ID | Categoría | Requisito | Origen |
|---|---|---|---|
| RNF-01 | Tiempo real | Los cambios llegan a todas las pantallas por WebSocket, sin recarga ni consulta periódica (*polling*). Objetivo de demo: menos de 2 s en red local. | CLA §4 · cifra `[PRO]` |
| RNF-02 | Fuente de verdad | PostgreSQL es la única fuente de verdad. Ningún cliente se considera autoritativo y los eventos en tiempo real solo notifican lo que ya está persistido. | CLA §4 |
| RNF-03 | Resiliencia | Los clientes detectan la desconexión, la muestran al usuario, reintentan solos y, al reconectar, **resincronizan** el estado desde el backend. | CLA §4 |
| RNF-04 | Idempotencia | Repetir una acción por un reintento (p. ej. "aceptar") no produce efectos duplicados. | CLA §4 (fallos de conexión) · `[PRO]` |
| RNF-05 | Concurrencia | Dos acciones simultáneas sobre el mismo incidente no lo dejan en un estado inválido. | RUB-R5 |
| RNF-06 | Validación | Toda entrada REST y WebSocket se valida en el backend contra un esquema. Las entradas inválidas se rechazan con un error descriptivo. | CLA §4 |
| RNF-07 | Lógica única | Las reglas de negocio (transiciones, permisos, disponibilidad) viven **solo en el backend**. Los clientes pueden anticiparlas en la interfaz, pero no las deciden. | CLA §4 |
| RNF-08 | Seguridad | Autenticación obligatoria, autorización por rol, contraseñas con hash y secretos fuera del repositorio. | CLA §4, §9 |
| RNF-09 | Privacidad | Solo datos ficticios. Únicamente se guarda la ubicación de brigadistas en servicio, sin otros datos personales sensibles. | CLA §9 |
| RNF-10 | Simulación | Ningún componente se integra con servicios de emergencia reales ni envía SMS, llamadas o alertas fuera del sistema. La interfaz indica de forma visible que es una simulación. | RUB-S1, CLA §9 |
| RNF-11 | Usabilidad del reloj | Las acciones principales (aceptar, avanzar etapa, pedir apoyo) se completan con **1 o 2 toques**, con texto legible en pantalla redonda y con vibración ante una nueva asignación. | RUB-W* · `[PRO]` |
| RNF-12 | Usabilidad de la TV | Legible a distancia, con alto contraste y sin interacción obligatoria: se usa sin teclado ni ratón. | RUB-T* · `[PRO]` |
| RNF-13 | Portabilidad | Backend y base de datos se levantan con un solo comando de Docker Compose. | CLA §3 |
| RNF-14 | Mantenibilidad | Contratos REST y WebSocket documentados y versionados en el repositorio. Arquitectura modular. | CLA §4 |
| RNF-15 | Pruebas | La lógica de negocio del backend (máquina de estados, asignación, tiempos) tiene pruebas automatizadas. | CLA §7 |
| RNF-16 | Idioma | La interfaz está en español. | `[PRO]` |
| RNF-17 | Escala | Pensado para una demostración: decenas de incidentes y brigadistas simultáneos, no miles. | `[PRO]` (evita sobrediseño) |

## 7. Fuera de alcance (por ahora)

| Elemento | Motivo |
|---|---|
| Varios brigadistas por incidente | DEC V-02 (revisable; el modelo lo permitirá) |
| Asignación automática o sugerida | DEC V-05 |
| Contacto con servicios reales (llamadas, SMS, 911, etc.) | RUB-S1, CLA §9 |
| Rutas o navegación paso a paso hasta el incidente | No lo pide la rúbrica |
| Aplicación de administrador en web o iOS | El stack define Android |
| Notificaciones *push* con la app cerrada | Se analizará como riesgo en E8: puede ser necesaria para que el reloj reciba asignaciones con la pantalla apagada |

## 8. Decisiones de este entregable

### 8.1 Aprobadas (2026-12-09)

| # | Tema | Decisión |
|---|---|---|
| 1 | Rechazado como estado visible (§4) | Se mantiene |
| 2 | V-06 Quién cierra | El administrador, después de *Controlado* |
| 3 | Liberación del brigadista | Al *Cerrar* (o *Cancelar*) |
| 4 | V-04 Expiración de la asignación | No en la primera versión |
| 5 | V-07 Solicitud de apoyo | Llega al smartphone y a la TV; el administrador la marca como atendida |
| 6 | V-09 Roles | Administrador, Brigadista y TV con token de solo lectura |
| 7 | V-10 Prioridad | 4 niveles: Baja, Media, Alta, Crítica |
| 8 | V-11 Tipos | Los 4 de la rúbrica (catálogo ampliable) |
| 9 | V-12 Ubicación simulada | Sí, con cada punto marcado como `simulated` |
| 10 | RF-14 Distancia informativa | Se incluye (C) |
| 11 | RF-25 Disponibilidad desde el reloj | Se incluye |
| 12 | RNF-01 Latencia | Menos de 2 s en red local |
| 13 | V-08 País | México |
| 14 | V-13 Fecha | Sin definir; hoja de ruta por hitos |

### 8.2 Propuestas menores que siguen marcadas `[PRO]`

No se votaron de forma explícita. Son de bajo impacto y se revisarán donde
aparezcan: forma de capturar la ubicación (RF-02), edición de descripción y
prioridad (RF-08), una misión activa por brigadista (RF-13), intervalo de envío
de ubicación (RF-31), recorrido guardado (RF-33), definición de tiempos (RF-64),
guía de actuación (RF-73), idempotencia (RNF-04), usabilidad (RNF-11/12),
idioma (RNF-16) y escala (RNF-17).

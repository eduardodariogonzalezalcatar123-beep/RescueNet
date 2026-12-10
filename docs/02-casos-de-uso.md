# E2 — Actores y casos de uso

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones P-01…P-09 de §7
**Depende de:** [E1](01-requisitos.md) (requisitos aprobados)

Los casos de uso describen **qué** hace cada actor y **qué reglas** se aplican.
No describen pantallas ni tecnología. Los nombres de eventos que aparecen aquí
son **provisionales**: el contrato definitivo se fija en E6 (REST) y E7 (Socket.IO).

Marca "(demo)" = caso de uso que forma parte del **guion de la demostración** (D1–D5).

---

## 1. Actores

| Actor | Dispositivo | Objetivo | Tipo |
|---|---|---|---|
| **Administrador** | Smartphone (Android) | Registrar incidentes, asignar brigadistas, dar seguimiento y cerrar | Primario, humano |
| **Brigadista** | Smartwatch (Wear OS) | Recibir y ejecutar misiones, reportar ubicación y pedir apoyo | Primario, humano |
| **Observador** | Smart TV (React) | Ver el panorama completo en tiempo real | Primario, humano, solo lectura |
| **Sistema (backend)** | Servidor | Validar, aplicar reglas, persistir, calcular tiempos y difundir cambios | Secundario, interno |

El *Sistema* aparece como actor solo en los casos que **inicia él** (notificar una
asignación, resincronizar). En el resto actúa como el "sistema bajo diseño".

## 2. Diagrama general

```mermaid
flowchart LR
    ADM([Administrador<br/>Smartphone])
    BRG([Brigadista<br/>Smartwatch])
    OBS([Observador<br/>Smart TV])

    subgraph RescueNet
        CU01[CU-01 Iniciar sesión]
        CU02[CU-02 Registrar incidente (demo)]
        CU03[CU-03 Consultar incidentes]
        CU04[CU-04 Ver detalle e historial (demo)]
        CU05[CU-05 Asignar brigadista (demo)]
        CU06[CU-06 Editar incidente]
        CU07[CU-07 Cancelar incidente]
        CU08[CU-08 Cerrar incidente (demo)]
        CU09[CU-09 Atender solicitud de apoyo]
        CU10[CU-10 Recibir asignación (demo)]
        CU11[CU-11 Aceptar misión (demo)]
        CU12[CU-12 Rechazar misión]
        CU13[CU-13 Avanzar etapa (demo)]
        CU14[CU-14 Reportar ubicación]
        CU15[CU-15 Solicitar apoyo]
        CU16[CU-16 Cambiar disponibilidad]
        CU17[CU-17 Abrir centro de operaciones]
        CU18[CU-18 Monitorear operación (demo)]
        CU19[CU-19 Recibir alertas]
        CU20[CU-20 Consultar directorio y guías]
    end

    ADM --- CU01 & CU02 & CU03 & CU04 & CU05 & CU06 & CU07 & CU08 & CU09 & CU19 & CU20
    BRG --- CU01 & CU10 & CU11 & CU12 & CU13 & CU14 & CU15 & CU16
    OBS --- CU17 & CU18 & CU19
```

Mermaid no tiene diagrama de casos de uso UML nativo. Este diagrama de flujo es
equivalente para revisar el alcance. Si la entrega académica exige notación UML
formal, se puede redibujar en PlantUML más adelante.

## 3. Catálogo de casos de uso y trazabilidad

| CU | Nombre | Actor | Requisitos | Prio | Demo |
|---|---|---|---|---|---|
| CU-01 | Iniciar sesión | Administrador, Brigadista | RF-80, RF-81 | M | — |
| CU-02 | Registrar incidente | Administrador | RF-01…04 | M | D1 |
| CU-03 | Consultar incidentes | Administrador | RF-05 | M | — |
| CU-04 | Ver detalle e historial | Administrador | RF-06, RF-63, RF-64 | M | D5 |
| CU-05 | Asignar brigadista | Administrador | RF-10…15 | M | D2 |
| CU-06 | Editar incidente | Administrador | RF-08 | S | — |
| CU-07 | Cancelar incidente | Administrador | RF-07 | S | — |
| CU-08 | Cerrar incidente | Administrador | RF-63, V-06 | M | D5 |
| CU-09 | Atender solicitud de apoyo | Administrador | RF-43 | S | — |
| CU-10 | Recibir asignación | Sistema → Brigadista | RF-20 | M | D3 |
| CU-11 | Aceptar misión | Brigadista | RF-21 | M | D3 |
| CU-12 | Rechazar misión | Brigadista | RF-22 | S | — |
| CU-13 | Avanzar etapa | Brigadista | RF-23, RF-24 | M | D4 |
| CU-14 | Reportar ubicación | Brigadista (automático) | RF-30…33 | M | (implícito) |
| CU-15 | Solicitar apoyo | Brigadista | RF-40…42 | M | — |
| CU-16 | Cambiar disponibilidad | Brigadista | RF-25 | S | — |
| CU-17 | Abrir centro de operaciones | Observador | RF-82 | M | — |
| CU-18 | Monitorear operación | Observador | RF-50…55, RF-57 | M | D1–D5 |
| CU-19 | Recibir alertas | Administrador, Observador | RF-42, RF-56 | M | — |
| CU-20 | Consultar directorio y guías | Administrador | RF-72, RF-73 | S/C | — |
| CU-S1 | Resincronizar tras reconexión | Sistema (todos los clientes) | RNF-03, RNF-04 | M | — |

**Cobertura:** todos los requisitos funcionales de prioridad M de E1 están
cubiertos por al menos un caso de uso. RF-60/61/62 (bitácora y marcas de tiempo)
son **transversales**: los cumple cada caso que modifica un incidente (ver §5).

## 4. Fichas detalladas

Solo se detallan los casos del guion de la demo y los que tienen reglas no
triviales. Los demás se describen en §4.12.

### CU-02 Registrar incidente (demo)

| | |
|---|---|
| **Actor** | Administrador |
| **Precondición** | Sesión iniciada como Administrador |
| **Postcondición** | Incidente en etapa *Registrado*, con entrada en la bitácora, visible en la TV y en otros smartphones |

**Flujo principal**
1. El administrador elige **Nuevo incidente**.
2. Elige el tipo (Emergencia, Accidente, Incendio, Situación de riesgo).
3. Fija la ubicación en el mapa o usa su ubicación actual. Opcionalmente agrega una referencia textual.
4. Elige la prioridad (Baja, Media, Alta, Crítica).
5. Escribe una descripción.
6. Confirma. El sistema valida, guarda con la hora del servidor y registra "Incidente registrado" en la bitácora.
7. El sistema difunde el nuevo incidente a la TV y a los smartphones conectados.

**Alternativas y errores**
- 6a. Datos inválidos (falta ubicación, coordenadas fuera de rango, descripción vacía): el sistema rechaza y señala cada campo. No se guarda nada.
- 6b. Sin conexión: la app avisa que no se pudo registrar y conserva el formulario para reintentar. **No** se guarda localmente como si estuviera registrado (RNF-02).
- 7a. Si la prioridad es **Crítica**, además se dispara una alerta (CU-19).

### CU-05 Asignar brigadista (demo)

| | |
|---|---|
| **Actor** | Administrador |
| **Precondición** | Incidente en *Registrado* o *Rechazado* |
| **Postcondición** | Asignación activa; incidente en *Asignado*; brigadista en *En misión*; notificación enviada al reloj (CU-10) |

**Flujo principal**
1. Desde el detalle del incidente, el administrador elige **Asignar**.
2. El sistema muestra los brigadistas en estado **Disponible**, con su distancia al incidente como dato informativo (RF-14).
3. El administrador elige uno y confirma.
4. El sistema verifica las reglas, crea la asignación, cambia la etapa y la disponibilidad, y registra todo en la bitácora en **una sola operación atómica**.
5. El sistema notifica al brigadista (CU-10) y difunde el cambio a la TV y a los smartphones.

**Reglas**
- R-05.1: solo brigadistas *Disponible* (RF-11).
- R-05.2: máximo una asignación activa por incidente (RF-12) y por brigadista (RF-13).

**Alternativas y errores**
- 4a. **Conflicto de concurrencia:** entre el paso 2 y el 4, el brigadista dejó de estar disponible (otro administrador lo asignó o se puso *Fuera de servicio*). El sistema rechaza con un error de conflicto y la app refresca la lista. Esto materializa RNF-05.
- 4b. El incidente ya no está en *Registrado* ni *Rechazado* (fue cancelado o asignado por otro administrador): se rechaza con conflicto.
- 2a. No hay brigadistas disponibles: la app lo indica y no permite confirmar.

### CU-10 Recibir asignación (demo)

| | |
|---|---|
| **Actor** | Sistema (inicia) → Brigadista |
| **Precondición** | CU-05 completado |
| **Postcondición** | El reloj muestra la misión pendiente de respuesta |

**Flujo principal**
1. El sistema envía la asignación al reloj del brigadista por tiempo real.
2. El reloj **vibra** y muestra el tipo, la prioridad, una descripción breve y la distancia.
3. El brigadista ve las acciones **Aceptar** y **Rechazar**.

**Alternativas**
- 1a. **El reloj está desconectado o la app no está en primer plano.** La asignación ya está guardada en el servidor. Cuando el reloj se conecte, la obtiene al resincronizar (CU-S1).
  **Atención:** recibirla **con la app cerrada o la pantalla apagada** es un problema técnico abierto. Se analizará en E4 y E8 (servicio en primer plano o notificaciones *push*).

### CU-11 Aceptar misión (demo)

| | |
|---|---|
| **Actor** | Brigadista |
| **Precondición** | Asignación activa a este brigadista; incidente en *Asignado* |
| **Postcondición** | Incidente en *Aceptado*; la TV y el smartphone lo reflejan |

**Flujo principal**
1. El brigadista toca **Aceptar** (1 toque, RNF-11).
2. El sistema valida que la asignación sigue vigente y que es de este brigadista, cambia la etapa y registra en la bitácora.
3. El reloj pasa a la vista de misión activa, con el botón para la siguiente etapa y el de **Solicitar apoyo**.

**Alternativas y errores**
- 2a. El administrador canceló el incidente mientras tanto: se rechaza con conflicto y el reloj muestra "Misión cancelada".
- 2b. **Reintento por mala conexión:** si el brigadista toca dos veces, o el reloj reintenta un envío que en realidad sí llegó, el sistema detecta que ya está *Aceptado* por la misma asignación y responde con éxito **sin duplicar** la entrada en la bitácora (RNF-04).

### CU-12 Rechazar misión

| | |
|---|---|
| **Actor** | Brigadista |
| **Precondición** | Incidente en *Asignado* a este brigadista |
| **Postcondición** | Incidente en *Rechazado*; asignación terminada; brigadista *Disponible*; alerta al administrador y a la TV |

**Flujo principal**
1. El brigadista toca **Rechazar** y elige un motivo de una lista corta.
2. El sistema termina la asignación con el motivo, cambia la etapa a *Rechazado* y libera al brigadista.
3. El sistema alerta al administrador y destaca el incidente en la TV como "necesita reasignación".

**Lista de motivos `[PRO]`:** Ocupado / Demasiado lejos / Sin equipo adecuado / Otro.

### CU-13 Avanzar etapa (demo)

| | |
|---|---|
| **Actor** | Brigadista |
| **Precondición** | El brigadista tiene la asignación activa; el incidente está en *Aceptado*, *En camino* o *En sitio* |
| **Postcondición** | El incidente avanza exactamente una etapa; la TV actualiza los tiempos |

**Flujo principal**
1. El reloj muestra **un solo botón** con la etapa siguiente (p. ej. "Llegué al sitio").
2. El brigadista lo toca y confirma (para evitar toques accidentales).
3. El sistema valida la transición (RF-24), guarda la nueva etapa con la hora del servidor y registra en la bitácora.
4. La TV y el smartphone actualizan la etapa y los tiempos.

**Secuencia:** Aceptado → En camino → En sitio → Controlado. Al llegar a
*Controlado*, el reloj muestra "Esperando cierre del administrador" y el
brigadista sigue *En misión* (decisión E1 §8.1 #3).

**Alternativas y errores**
- 3a. Transición inválida (p. ej. saltar de *Aceptado* a *Controlado*): se rechaza. La interfaz no debería permitirlo, pero el backend lo valida igual (RNF-07).
- 3b. Incidente cancelado mientras tanto: conflicto; el reloj muestra "Misión cancelada" y vuelve a reposo.
- 3c. Reintento: igual que en CU-11 2b. El sistema reconoce la etapa ya alcanzada y no duplica.

**Decisión pendiente (P-01):** ¿el brigadista puede **deshacer** un avance de
etapa tocado por error? Propuesta: **no**. La confirmación del paso 2 lo
previene, y deshacer complicaría los tiempos de atención. El administrador puede
dejar una nota en la bitácora (ver P-02).

### CU-08 Cerrar incidente (demo)

| | |
|---|---|
| **Actor** | Administrador |
| **Precondición** | Incidente en *Controlado* |
| **Postcondición** | Incidente en *Cerrado*; asignación terminada; brigadista *Disponible*; tiempos finales calculados y consultables |

**Flujo principal**
1. El administrador abre el detalle del incidente (CU-04) y revisa el historial y los tiempos.
2. Elige **Cerrar incidente** y puede escribir una nota de cierre.
3. El sistema cambia la etapa, termina la asignación, libera al brigadista y registra en la bitácora, todo en una operación atómica.
4. El reloj del brigadista vuelve a reposo ("Misión cerrada"). La TV quita el incidente de los activos y actualiza los indicadores.

**Alternativas**
- 3a. El incidente no está en *Controlado*: se rechaza.

### CU-04 Ver detalle e historial (demo)

**Actor:** Administrador. Muestra los datos del incidente, la etapa actual, el
brigadista y su última ubicación (con antigüedad), la **bitácora cronológica** y
los **tiempos** calculados (RF-64): respuesta, traslado, atención y total. Para
un incidente cerrado es la vista de "historial" del paso D5 de la demo. El
detalle se actualiza en tiempo real mientras está abierto.

### CU-14 Reportar ubicación

| | |
|---|---|
| **Actor** | Brigadista (de forma automática, sin acción manual) |
| **Precondición** | Sesión iniciada; disponibilidad *Disponible* o *En misión* |
| **Postcondición** | Última ubicación actualizada; si hay misión, el punto se agrega al recorrido |

**Flujo principal**
1. Cada intervalo configurado, el reloj obtiene la ubicación de la fuente disponible: GPS, red o modo simulado.
2. La envía al backend indicando la fuente.
3. El sistema la guarda y la difunde a la TV y a los smartphones.

**Alternativas**
- 1a. Sin permiso de ubicación: el reloj lo muestra y ofrece concederlo. Mientras no lo tenga, la TV muestra al brigadista "sin ubicación".
- 2a. Sin conexión: el reloj descarta los puntos viejos y envía **solo el más reciente** al reconectar. Para la demo basta con la posición actual; el recorrido puede tener huecos `[PRO]`.
- Si el sistema no recibe puntos durante N segundos, la TV muestra al brigadista como **sin conexión** (E1 §5).

> Las ubicaciones **no** se registran en la bitácora: serían cientos de entradas.
> Se guardan aparte, en el recorrido.

### CU-15 Solicitar apoyo

| | |
|---|---|
| **Actor** | Brigadista |
| **Precondición** | Misión activa en *Aceptado*, *En camino*, *En sitio* o *Controlado* |
| **Postcondición** | Solicitud registrada como *Pendiente*; alerta en el smartphone y en la TV; entrada en la bitácora |

**Flujo principal**
1. El brigadista toca **Solicitar apoyo**.
2. Elige el tipo de una lista corta (máximo 2 toques en total, RNF-11).
3. El sistema guarda la solicitud con la ubicación actual y la hora, y registra en la bitácora.
4. El sistema alerta al administrador y a la TV (CU-19).
5. El reloj confirma "Apoyo solicitado" y muestra el estado de la solicitud.

**Tipos de apoyo `[PRO]`:** Médico / Bomberos / Seguridad / Refuerzo de personal / Otro.
Son **etiquetas de la simulación**. Nunca se contacta a ningún servicio real (RNF-10).

**Reglas `[PRO]`**
- Puede haber varias solicitudes por incidente.
- Si ya hay una solicitud *Pendiente* del **mismo tipo**, no se crea otra: se responde con la existente (protección contra toques repetidos).

### CU-09 Atender solicitud de apoyo

**Actor:** Administrador. Precondición: solicitud *Pendiente*. El administrador
la marca como **Atendida**, con una nota opcional. El cambio se registra en la
bitácora, el reloj del brigadista muestra "Apoyo atendido" y la alerta desaparece
de la TV. Con un solo brigadista por incidente (V-02), "atender" significa
reconocer y gestionar fuera del sistema; no implica asignar más brigadistas.

### CU-18 Monitorear operación (demo)

| | |
|---|---|
| **Actor** | Observador |
| **Precondición** | Pantalla abierta (CU-17) |
| **Postcondición** | — (solo lectura) |

**Contenido continuo**
- **Mapa** (RF-50): incidentes activos con simbología por tipo y prioridad; brigadistas por disponibilidad; brigadistas sin conexión atenuados.
- **Lista de incidentes activos** (RF-51) ordenada por prioridad y antigüedad: etapa, brigadista, tiempo en la etapa actual y tiempo total (RF-53).
- **Unidades** (RF-52): conteo y lista por disponibilidad.
- **Indicadores** (RF-54, C): promedios de tiempos de los incidentes cerrados.

Todo se actualiza solo (RF-55). La pantalla funciona sin interacción (RNF-12).
Los tiempos transcurridos se recalculan cada segundo **en el cliente**, a partir
de las marcas de tiempo del servidor, sin pedir datos nuevos.

### CU-19 Recibir alertas

**Actores:** Administrador (smartphone) y Observador (TV).

| Disparador | Smartphone | TV |
|---|---|---|
| Nuevo incidente **Crítico** | Notificación | Destacado visual |
| Misión **rechazada** | Notificación | Incidente marcado "necesita reasignación" |
| **Solicitud de apoyo** | Notificación | Destacado hasta que se atienda |

Para el reloj, la "alerta" es la vibración de CU-10. Una alerta no es una entidad
aparte: es la **forma de presentar** un evento que ya está guardado. No tiene
estado propio, salvo la solicitud de apoyo (*Pendiente* / *Atendida*).

### CU-S1 Resincronizar tras reconexión

**Actor:** Sistema, en cualquier cliente. Cuando un cliente se reconecta tras
una pérdida de conexión:
1. Pide al backend el **estado actual** que le corresponde: el reloj, su misión activa y su disponibilidad; la TV, todo lo activo; el smartphone, la lista y el incidente abierto.
2. Reemplaza su estado local con esa respuesta.
3. Vuelve a escuchar eventos en tiempo real.

Mientras está desconectado, el cliente lo **indica en pantalla** y deshabilita
las acciones que requieren servidor. Si el cliente no puede asegurar que una
acción enviada justo antes de cortarse se aplicó, la reintenta; la idempotencia
(RNF-04) evita duplicados.

### 4.12 Casos de uso simples

| CU | Descripción breve | Reglas clave |
|---|---|---|
| CU-01 Iniciar sesión | El administrador o el brigadista entra con sus credenciales. La sesión persiste en el dispositivo hasta cerrarla. | El rol determina qué app puede usar: un brigadista no entra a la app del smartphone ni al revés. El mecanismo de autenticación del reloj se define en E4. |
| CU-03 Consultar incidentes | Lista con filtros por etapa y prioridad, ordenada por prioridad y antigüedad. Se actualiza en tiempo real. | Por defecto solo se muestran los activos; los cerrados y cancelados, con filtro. |
| CU-06 Editar incidente | Cambiar la descripción o la prioridad. | Solo si no está *Cerrado* ni *Cancelado*. Cada cambio va a la bitácora con el valor anterior y el nuevo. Subir a *Crítica* dispara la alerta. |
| CU-07 Cancelar incidente | Terminar un incidente sin atenderlo, con motivo obligatorio. | Desde cualquier etapa activa. Termina la asignación y libera al brigadista. El reloj muestra "Misión cancelada". |
| CU-16 Cambiar disponibilidad | El brigadista alterna entre *Disponible* y *Fuera de servicio*. | Solo sin misión activa. *Fuera de servicio* deja de enviar ubicación `[PRO]` (privacidad, RNF-09). |
| CU-17 Abrir centro de operaciones | La TV abre la aplicación con un token de pantalla de solo lectura. | El token no permite modificar nada (RF-57). Cómo se obtiene el token (código de emparejamiento, URL configurada…) se define en E4. |
| CU-20 Consultar directorio y guías | Ver números públicos de emergencia de México (p. ej. 911) y guías breves por tipo de incidente, con su fuente. | Solo texto: la app **no** ofrece botón de llamar (RNF-10). Contenido estático y versionado en el repositorio `[PRO]`. |

## 5. Reglas transversales

Aplican a todo caso de uso que modifique datos:

| ID | Regla | Origen |
|---|---|---|
| RT-01 | Toda modificación de un incidente, de una asignación o de una solicitud de apoyo genera **exactamente una** entrada en la bitácora, dentro de la **misma transacción** que el cambio. | RF-60, RF-61 |
| RT-02 | La hora de cada entrada la pone el servidor. | RF-62 |
| RT-03 | Cada entrada indica el **actor** (usuario y rol) y el **dispositivo de origen**. | RF-60 |
| RT-04 | Los eventos de tiempo real se emiten **después** de confirmar la transacción, nunca antes. | RNF-02 |
| RT-05 | Las reglas (transiciones, permisos, disponibilidad) se validan en el backend aunque el cliente ya las haya validado. | RNF-07 |

## 6. Recorrido de la demostración

```mermaid
sequenceDiagram
    actor A as Administrador (Smartphone)
    participant S as Sistema
    actor B as Brigadista (Reloj)
    actor O as Observador (TV)

    A->>S: CU-02 Registrar incidente
    S-->>O: nuevo incidente en el mapa
    A->>S: CU-05 Asignar brigadista
    S-->>B: CU-10 asignación (vibra)
    S-->>O: incidente Asignado · unidad En misión
    B->>S: CU-11 Aceptar
    S-->>A: Aceptado
    S-->>O: Aceptado · corre tiempo
    loop CU-13 por cada etapa
        B->>S: En camino → En sitio → Controlado
        S-->>A: etapa actualizada
        S-->>O: etapa y tiempos
    end
    Note over B,S: CU-14 ubicación continua en paralelo
    A->>S: CU-08 Cerrar incidente
    S-->>B: Misión cerrada
    S-->>O: incidente sale de activos
    A->>S: CU-04 Ver historial
```

## 7. Decisiones de este entregable (aprobadas 2026-12-09)

| # | Tema | Decisión |
|---|---|---|
| P-01 | ¿El brigadista puede **deshacer** un avance de etapa? | **No.** Se previene con una confirmación al tocar. |
| P-02 | ¿El administrador puede agregar **notas libres** a la bitácora en cualquier momento? | **Sí**, entrada de tipo "nota". Es barato y ayuda a explicar desvíos en la demo. |
| P-03 | Motivos de rechazo (CU-12) | Ocupado / Demasiado lejos / Sin equipo adecuado / Otro |
| P-04 | Tipos de apoyo (CU-15) | Médico / Bomberos / Seguridad / Refuerzo de personal / Otro |
| P-05 | Sin solicitudes de apoyo *Pendientes* duplicadas del mismo tipo | Sí |
| P-06 | Un brigadista *Fuera de servicio* no envía ubicación | Sí (privacidad) |
| P-07 | **Gestión de usuarios** (dar de alta brigadistas y administradores) | **No** hay caso de uso: la rúbrica no lo pide. Los usuarios se crean con datos semilla ficticios (RF-83). |
| P-08 | Directorio y guías como contenido estático en el repositorio | Sí |
| P-09 | Diagrama en Mermaid (no UML formal) | Sí, salvo que tu curso exija UML |

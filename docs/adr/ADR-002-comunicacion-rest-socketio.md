# ADR-002 — Acciones por REST, avisos por Socket.IO y sincronización por foto inicial + eventos

**Estado:** Aceptado (2026-12-09)

## Contexto

- CLAUDE.md pide WebSockets para el tiempo real, contratos claros y manejo de fallos de conexión.
- E3 (M-04, aprobado) estableció que las acciones van por REST y los avisos por Socket.IO.
- Quedaban dos preguntas abiertas:
  1. ¿Por dónde viaja la **ubicación**?
  2. ¿Cómo se **recupera el estado** tras una desconexión?

## Decisión 1 — Ubicación por REST

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. `POST /me/location`** | Mismo camino que el resto de escrituras: autenticación, validación, errores, registro de logs. Funciona aunque el socket esté reconectando. | Una petición HTTP por punto |
| B. `socket.emit("location")` con confirmación | Menos sobrecarga por mensaje | Segundo camino de validación y de manejo de errores; si el socket está caído, el punto se pierde o hay que encolarlo |

**Se elige A.** A la frecuencia prevista la sobrecarga HTTP es irrelevante:
4 peticiones por minuto por brigadista, con decenas de brigadistas (RNF-17).

**Frecuencia propuesta (configurable):**

| Situación | Intervalo | Motivo |
|---|---|---|
| En misión | 15 s | Movimiento visible en el mapa durante la demo |
| Disponible | 60 s | Coincide con la recomendación de Wear OS de pedir ubicación **no más de una vez por minuto**, con prioridad de precisión equilibrada para ahorrar batería [1] |
| Fuera de servicio | No se envía | P-06 |

**Atención:** los 15 s en misión **contradicen a propósito** la recomendación de batería
de Wear OS, porque priorizan la demo. El valor es configurable.

## Decisión 2 — Socket.IO solo del servidor al cliente

Los clientes **no emiten** eventos de dominio por el socket. El socket solo
transporta:
- la autenticación del *handshake*;
- los eventos del servidor hacia las salas.

Así hay **un único camino de entrada** que validar (REST).

**Salas propuestas** (el contrato definitivo va en E7):

| Sala | Miembros |
|---|---|
| `admins` | Sockets de administradores |
| `displays` | Sockets de TV |
| `brigadista:{id}` | Sockets de ese brigadista |

## Decisión 3 — Sincronización: foto inicial + eventos versionados

Al conectar o reconectar, el cliente:
1. Abre el socket y se suscribe.
2. Pide por REST la **foto inicial** que le corresponde según su rol.
3. Aplica la foto y luego los eventos cuya versión sea mayor que la conocida (ADR-010).
4. Los eventos que lleguen durante el paso 2 se guardan y se aplican después.

### Por qué no basta la *connection state recovery* de Socket.IO

Socket.IO 4.6+ puede reenviar los paquetes perdidos durante una desconexión
breve [2]. Aun así, no basta:
- La propia documentación indica que la aplicación **igual necesita sincronizar** el estado local con el del servidor cuando la recuperación no es posible [2][3]. El cliente expone un indicador `recovered` precisamente para ese caso.
- La ventana es corta, de unos 2 minutos por defecto según el registro de cambios de 4.6.0 [4]. Un reloj puede pasar más tiempo sin red.
- Los paquetes se guardan **en memoria del servidor**: un reinicio del backend los pierde.
- No confirmé si el cliente Java para Android la implementa (pendiente de verificar en la Fase 2).

Como la resincronización propia es **obligatoria de todos modos**, se implementa
una sola vez y se usa siempre. Activar además la recuperación de Socket.IO sería
una optimización opcional, no una garantía.

## Decisión 4 — Hora del servidor en cada mensaje

La demo usa 4 máquinas con relojes de sistema independientes (ADR-011). Por eso:
- la foto inicial y **cada evento** incluyen `serverTime`;
- los clientes calculan su desfase con el servidor y lo aplican a los cronómetros en pantalla (RF-53).

Así los tiempos de atención de la TV coinciden con los del servidor aunque la
hora de la máquina de la TV esté mal.

## Compatibilidad de clientes

| Cliente | Biblioteca | Nota |
|---|---|---|
| TV | `socket.io-client` (JS oficial) | — |
| Smartphone y reloj | `io.socket:socket.io-client` 2.x (Java oficial) | La serie 2.x es la compatible con servidores Socket.IO 3.x/4.x [5] |

## Consecuencias

- **Ventaja:** Un único camino de escritura y de validación.
- **Ventaja:** Las desconexiones largas se resuelven igual que las cortas.
- **Atención:** Cada rol necesita un endpoint de foto inicial (E6).
- **Atención:** El cliente debe guardar en espera los eventos que lleguen durante la carga de la foto. Es lógica pequeña y se compartirá en el módulo `core/sync` de Kotlin.

## Fuentes

1. Android Developers, *Conserve power and battery* (Wear OS): https://developer.android.com/training/wearables/apps/power
2. Socket.IO, *Connection state recovery*: https://socket.io/docs/v4/connection-state-recovery/
3. Socket.IO tutorial, *Handling disconnections*: https://socket.io/docs/v4/tutorial/handling-disconnections
4. Socket.IO changelog 4.6.0: https://socket.io/docs/v4/changelog/4.6.0
5. socket.io-client-java, *Installation* (tabla de compatibilidad): https://socketio.github.io/socket.io-client-java/installation.html

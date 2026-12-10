# ADR-010 — Consistencia, concurrencia e idempotencia

**Estado:** Aceptado (2026-12-09)

## Contexto

Hay tres requisitos que se cruzan:

| Requisito | Ejemplo |
|---|---|
| **RNF-05 Concurrencia** | Dos administradores asignan al mismo brigadista a la vez (CU-05 4a) |
| **RNF-04 Idempotencia** | El reloj reintenta "aceptar" porque no recibió la respuesta (CU-11 2b) |
| **RNF-03 Resincronización** | Un evento viejo llega después de la foto inicial (ADR-002) |

## Decisión 1 — Bloqueo pesimista de fila dentro de la transacción

Cada comando de `dispatch`:
1. Abre una transacción.
2. Bloquea con `SELECT … FOR UPDATE` las filas que va a modificar (el incidente y, si aplica, el brigadista), **siempre en el mismo orden**: primero el incidente, después el brigadista. Así se evitan interbloqueos.
3. Valida las reglas sobre los datos **ya bloqueados**.
4. Escribe, registra la bitácora y hace commit.

| Alternativa | Por qué no |
|---|---|
| Concurrencia optimista pura (`UPDATE … WHERE version = n`) | Válida, pero obliga a reintentar en la aplicación ante cada conflicto. Con pocas operaciones simultáneas, el bloqueo es más simple de razonar. |
| Sin control | Viola RNF-05 |

Como **red de seguridad adicional**, el esquema (E5) tendrá restricciones únicas
parciales: "una asignación activa por incidente" y "una por brigadista". Aunque
hubiera un error en el código, la base de datos rechazaría el estado inválido.

## Decisión 2 — Versión por incidente

- Cada incidente tiene `version`, un entero que sube en cada cambio.
- **Las respuestas y los eventos incluyen la versión.**
- Los clientes descartan los eventos con versión menor o igual a la que ya tienen.

Esto resuelve el orden durante la resincronización (ADR-002) sin depender del
orden de llegada en la red.

## Decisión 3 — Comandos con estado destino explícito (idempotencia)

En lugar de "avanzar a la siguiente etapa", el cliente dice **a qué etapa quiere
llegar**:

```
POST /incidents/{id}/stage   { "target": "ON_SITE" }
```

| Situación al recibirlo | Respuesta |
|---|---|
| El incidente está en la etapa previa válida (`EN_ROUTE`) | Transición; 200 con la nueva versión |
| El incidente **ya está** en `ON_SITE` por **esta misma asignación** | **200 sin cambios**: el reintento no duplica la bitácora |
| Cualquier otra etapa | 409 Conflicto con el estado actual |

El mismo criterio aplica a aceptar, rechazar, cerrar y cancelar: el destino
define la operación, y repetirla es inofensivo.

| Alternativa | Por qué no |
|---|---|
| Cabecera `Idempotency-Key` con tabla de claves | Genérica, pero añade una tabla, caducidad y lógica de respuesta almacenada. El destino explícito da la misma garantía con el modelo que ya existe. |

**Excepción:** crear un incidente (`POST /incidents`) no tiene destino natural.
Un reintento podría crear un duplicado. Opciones para E6: que el cliente genere
el `id` (UUID), o una clave de idempotencia **solo en ese endpoint**.

## Consecuencias

- **Ventaja:** Los conflictos de CU-05 4a, CU-11 2a y CU-13 3b devuelven 409 con el estado actual, y el cliente se actualiza.
- **Ventaja:** Los reintentos son seguros sin infraestructura extra.
- **Atención:** La disciplina de bloquear "incidente → brigadista" en orden fijo se documenta y se cubre con pruebas.

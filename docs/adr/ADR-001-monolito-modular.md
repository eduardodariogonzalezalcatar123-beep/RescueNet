# ADR-001 — Backend como monolito modular

**Estado:** Aceptado (2026-12-09, decisión M-01 en E3)

## Contexto

- El backend debe aplicar reglas que cruzan varios módulos en una sola operación. Por ejemplo, asignar cambia el incidente, la asignación, la disponibilidad y la bitácora (E3 §2.3).
- Hay una sola base de datos (CLAUDE.md §4) y la escala es de demostración (RNF-17).

## Opciones

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. Monolito modular** | Una transacción local de PostgreSQL basta para mantener la consistencia. Se despliega, depura y prueba como un solo proceso. | Hay que **respetar las fronteras entre módulos** por disciplina, porque el compilador no lo impide. |
| B. Microservicios | Escalado y despliegue independientes | Exige transacciones distribuidas o sagas para "asignar"; más contenedores, red y observabilidad. Nada de eso aporta a una demo. |
| C. Monolito sin módulos | Lo más rápido de empezar | La lógica se mezcla y contradice CLAUDE.md §4 ("arquitectura modular"). |

## Decisión

**A.** Un solo proceso Node.js con los módulos de E3. Las fronteras se respetan
con estas reglas:
- Cada módulo expone un `index` público y los demás solo importan de ahí.
- Un módulo solo escribe en **sus** tablas. Si necesita otra cosa, llama al servicio del módulo dueño.
- Sin dependencias cíclicas (E3 §2.1). Se puede verificar con una regla de lint en la Fase 2.

## Consecuencias

- **Ventaja:** Asignar, aceptar y cerrar son transacciones ACID locales.
- **Ventaja:** El bus interno puede ser un emisor de eventos en memoria (M-03).
- **Atención:** Escalar a varios procesos obligaría a añadir un adaptador de Socket.IO (p. ej. Redis) y un bus distribuido. Queda documentado en E8, fuera de alcance.

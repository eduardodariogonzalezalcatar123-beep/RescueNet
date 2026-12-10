# ADR-006 — Acceso a datos: SQL directo con `pg` y migraciones en SQL

**Estado:** Aceptado (2026-12-09)

## Contexto

- Las operaciones críticas (asignar, aceptar, cerrar) necesitan transacciones con **bloqueo de fila** (ADR-010) y escrituras en varias tablas.
- CLAUDE.md pide evitar dependencias innecesarias.
- Es un proyecto académico donde **entender el SQL tiene valor** en sí mismo.

## Opciones

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. `pg` (node-postgres) + SQL escrito a mano** | Control total de transacciones y de `SELECT … FOR UPDATE`; una sola dependencia madura; el SQL de la demo es pequeño | Sin tipos generados: hay que tipar a mano los resultados y validarlos |
| B. Constructor de consultas (Kysely, Knex) | Consultas componibles; Kysely ofrece tipos | Una capa más que aprender; el bloqueo se expresa igual, con más sintaxis |
| C. ORM (Prisma, TypeORM) | Modelos y migraciones automáticas; productivo en CRUD | Abstrae justo lo que aquí importa (bloqueos, transacciones); dependencias pesadas; el esquema vive en un lenguaje propio |

## Decisión

**A.** Organización:
- Cada módulo tiene un **repositorio** con sus consultas (E3 §2.4).
- `platform/db` ofrece el pool y una función `withTransaction(fn)` que hace `BEGIN`/`COMMIT`/`ROLLBACK` y pasa el cliente de la transacción a los repositorios.
- **Migraciones en archivos `.sql` numerados**, versionados en el repositorio y aplicados en orden.

**Herramienta de migraciones (a decidir en la Fase 2):**

| Opción | Ventajas | Desventajas |
|---|---|---|
| `node-pg-migrate` | Biblioteca madura | Una dependencia más |
| Script propio | Cero dependencias; unas ~50 líneas que leen la carpeta, registran las migraciones aplicadas en una tabla y aplican las nuevas en una transacción | Código propio que mantener |

Ambas son aceptables. **Recomendación: script propio**, porque el comportamiento
es simple y elimina una dependencia.

**Extensiones de PostgreSQL:** **no** se usa PostGIS. Las distancias (RF-14) se
calculan con la fórmula de Haversine sobre decenas de puntos (RNF-17). No
justifica una extensión que complica la imagen de Docker.

## Consecuencias

- **Ventaja:** El esquema en SQL es exactamente el modelo de E5, sin traducción.
- **Ventaja:** Los bloqueos y transacciones son explícitos y fáciles de revisar.
- **Atención:** Los resultados de las consultas se tipan a mano. Se mitiga con funciones de mapeo por repositorio y pruebas de integración contra PostgreSQL real.

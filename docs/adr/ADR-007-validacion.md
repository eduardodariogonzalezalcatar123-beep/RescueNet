# ADR-007 — Validación de entradas con Zod 4

**Estado:** Aceptado (2026-12-09)

## Contexto

CLAUDE.md §4 exige validar toda entrada (RNF-06). Además, E6 y E7 necesitan
esquemas formales (JSON Schema dentro de OpenAPI) que coincidan con lo que el
backend valida de verdad.

## Opciones

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. Zod 4** | Un esquema da **validación en ejecución + tipo TypeScript**; desde v4 genera **JSON Schema de forma nativa** con `z.toJSONSchema()`, incluido el formato OpenAPI 3.0 [1] | Una dependencia |
| B. Ajv + JSON Schema escrito a mano | Estándar puro; muy rápido | Los tipos TypeScript se escriben aparte, así que hay duplicación |
| C. Validación manual | Sin dependencias | Repetitivo, propenso a errores, sin esquema publicable |

## Decisión

**A. Zod 4** como **fuente única** de las formas de datos del backend:
- validación de cuerpo, parámetros y consulta en cada ruta;
- validación del `auth` del *handshake* del socket;
- tipos TypeScript derivados con `z.infer`, compartibles con la TV;
- JSON Schema generado para documentar o comprobar los contratos de E6 y E7.

El paquete `zod-to-json-schema` **no** se necesita: su autor lo dejó sin
mantenimiento porque Zod 4 ya lo hace de forma nativa [2].

## Relación con E6

E6 escribe primero el contrato OpenAPI como documento (*contract-first*,
Fase 1). En la Fase 2 los esquemas Zod se escriben para **cumplir ese
contrato**, y una prueba automática compara el JSON Schema generado con el
contrato. Así documento e implementación no se separan con el tiempo.

## Consecuencias

- **Ventaja:** Una sola definición por forma de datos en el backend y la TV.
- **Atención:** Los clientes Kotlin no pueden usar Zod. Sus DTO se escriben con `kotlinx.serialization` y se verifican con pruebas de contrato. Se decide en E6 y E9.

## Fuentes

1. Zod, *JSON Schema*: https://zod.dev/json-schema
2. `zod-to-json-schema` (README, aviso de mantenimiento): https://www.npmjs.com/package/zod-to-json-schema

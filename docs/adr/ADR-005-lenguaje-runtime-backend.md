# ADR-005 — TypeScript, Node.js 26 LTS y Express 5 en el backend

**Estado:** Aceptado (2026-12-09)

## Contexto

CLAUDE.md fija Node.js, Express y Socket.IO, pero no el lenguaje. La TV ya
usa TypeScript.

## Decisión 1 — TypeScript

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. TypeScript** | Errores detectados antes de ejecutar; los **tipos de los contratos se comparten con la TV**; mejor autocompletado | Curva de aprendizaje; un paso de comprobación de tipos |
| B. JavaScript | Cero configuración | Los contratos se duplican a mano en la TV y los errores de forma se descubren al ejecutar |

**Se elige A.** El paso de compilación se puede evitar en desarrollo: Node.js
ejecuta archivos `.ts` de forma nativa quitando los tipos (*type stripping*).
Está activado por defecto desde v22.18.0 y v23.6.0, y la documentación actual lo
marca como **estable** [1].

**Restricción que implica:** solo se usa sintaxis TypeScript **borrable**.
No se usan:
- `enum` (se reemplazan por uniones de literales u objetos `as const`);
- `namespace` con código;
- propiedades de parámetro en constructores [1].

Node también **ignora `tsconfig.json`** [1]. La comprobación de tipos se hace
con `tsc --noEmit`, como dependencia de desarrollo, en las pruebas y en CI.

## Decisión 2 — Node.js 26 LTS

Según el calendario oficial, Node 26 salió en abril de 2026, pasó a **LTS en
octubre de 2026** y tiene fin de vida previsto en abril de 2029. Node 24 también
sigue en LTS [2][3]. Se elige **26** porque es la LTS más reciente y tiene el
soporte más largo para la vida del proyecto.

## Decisión 3 — Express 5

Express 5.1 es la versión **por defecto en npm** desde marzo de 2025 [4].
Ventaja concreta: las promesas rechazadas en manejadores `async` se envían
**automáticamente** al middleware de errores [5]. Así no hace falta envolver
cada ruta en `try/catch`, lo que apoya el "manejo de errores explícito" de
CLAUDE.md §7.

## Consecuencias

- **Ventaja:** Tipos compartidos backend↔TV (ver E9 para la ubicación del paquete).
- **Ventaja:** Sin *bundler* ni transpilador en el backend.
- **Atención:** El equipo debe conocer la restricción de sintaxis borrable. Se configura `erasableSyntaxOnly` en `tsconfig` para que `tsc` la haga cumplir.

## Fuentes

1. Node.js, *Modules: TypeScript*: https://nodejs.org/api/typescript.html
2. Node.js, *Releases*: https://nodejs.org/en/about/releases/
3. Node.js Blog, *Evolving the Node.js Release Schedule*: https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule
4. Express, *v5.1 now the default on npm*: https://expressjs.com/2025/03/31/v5-1-latest-release
5. Express, *Migrating to Express 5*: https://expressjs.com/en/guide/migrating-5.html

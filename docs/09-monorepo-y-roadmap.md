# E9 — Estructura del monorepo y hoja de ruta

**Fase:** 1 · Análisis y arquitectura
**Estado:** Aprobado (2026-12-09), incluidas las decisiones G-01…G-10
**Depende de:** E0–E8

---

## Parte A — Estructura del monorepo

> **Revisado (2026-12-09):** adaptado al esqueleto de carpetas que ya existía en
> el repositorio (`apps/`, `backend/`, `infrastructure/`, `shared/`). La
> arquitectura no cambia; solo la ubicación de cada pieza.

### A.1 Árbol

Las carpetas marcadas con * ya existían. Las demás son subcarpetas nuevas dentro
de ellas, salvo `experiments/`, la única carpeta nueva en la raíz.

```text
RescueNet/
├── README.md                    cómo levantar todo + índice de docs/
├── .gitignore                   (ignora .claude/ y CLAUDE.md por decisión tuya)
├── package.json                 raíz de npm workspaces: backend, apps/smart-tv/web
├── package-lock.json
│
├── docs/                        Fase 1
│   ├── 00…09-*.md
│   ├── adr/                     decisiones de arquitectura
│   ├── api/openapi.yaml         contrato REST + esquemas de eventos
│   └── fuentes/                 rúbrica y material de referencia
│
├── apps/ *                      PROYECTO GRADLE (raíz Android) + web de la TV
│   ├── settings.gradle.kts  build.gradle.kts
│   ├── gradle/libs.versions.toml            catálogo único de versiones
│   ├── mobile/ *                Administrador · Compose · MapLibre Native     → :mobile
│   ├── smartwatch/ *            Brigadista · Compose for Wear OS · independiente → :smartwatch
│   ├── smart-tv/ *
│   │   ├── web/                 React · TypeScript · Vite · MapLibre GL JS (workspace npm)
│   │   │   └── src/{app, core, features}
│   │   └── android-shell/       app contenedora WebView para Android TV (ADR-009) → :smart-tv:android-shell
│   └── core/                    Kotlin compartido por mobile y smartwatch
│       ├── model/               DTO con kotlinx.serialization (R-06)          → :core:model
│       ├── network/             cliente REST + Socket.IO, errores RFC 9457     → :core:network
│       ├── sync/                foto + eventos, versiones, desfase de reloj    → :core:sync
│       └── session/             sesión cifrada con el Android Keystore (H5-B)  → :core:session
│
├── backend/ *                   Node 26 · Express 5 · Socket.IO · TypeScript
│   ├── package.json  tsconfig.json  Dockerfile
│   ├── src/ *
│   │   ├── main.ts              arranque: config → db → app http → socket
│   │   ├── platform/            db (pool, withTransaction), validation, errors,
│   │   │                        config, logging, bus, http (middlewares)
│   │   └── modules/             uno por módulo de E3
│   │       ├── auth/  personnel/  incidents/  dispatch/  tracking/
│   │       ├── support/  audit/  metrics/  reference/  realtime/
│   │       └── <módulo>/        index.ts (API pública) · routes.ts · service.ts
│   │                            · domain.ts · repository.ts · *.test.ts
│   ├── tests/ *                 pruebas de integración contra PostgreSQL real
│   ├── migrations/              0001_init.sql, 0002_…sql (ADR-006)
│   ├── seeds/                   datos ficticios de demo (comando explícito)
│   └── content/                 directorio y guías (P-08), estilo de mapa
│
├── shared/ *                    lo que comparten lenguajes o plataformas distintos
│   ├── contracts/ *             esquemas Zod compartidos backend ↔ TV web (A.3)
│   │   ├── common.ts  incidents.ts  brigadists.ts  support.ts  realtime.ts …
│   │   └── contract.test.ts     compara Zod → JSON Schema con docs/api/openapi.yaml
│   └── symbology/               íconos fuente en SVG (tipos, prioridades, unidades)
│
├── infrastructure/ *
│   ├── docker/ *
│   │   ├── compose.yaml         postgres + backend (ADR-011)
│   │   └── .env.example         variables de entorno, sin secretos
│   └── scripts/ *               demo por HTTP (salida de H2), comprobación de red (RSK-01)
│
└── experiments/                 verificaciones VT-01…VT-06 (desechables, E8 §5)
```

### A.2 Qué comparte cada aplicación

```mermaid
flowchart LR
    C[shared/contracts<br/>Zod + tipos] --> BE[backend]
    C --> TV[apps/smart-tv/web]
    OA[docs/api/openapi.yaml] -. pruebas de contrato .-> C
    OA -. ejemplos validados .-> M
    M[apps/core/model] --> N[apps/core/network] --> S[apps/core/sync]
    S --> PH[apps/mobile]
    S --> WA[apps/smartwatch]
    AT[apps/smart-tv/android-shell] -. carga /tv .-> BE
    SY[shared/symbology] --> PH & WA
    SY --> BE
    BE -. sirve estilo de mapa e íconos .-> PH & TV
```

| Qué | Dónde vive | Quién lo usa | Por qué ahí |
|---|---|---|---|
| Esquemas y tipos de la API | `shared/contracts/` | backend, `apps/smart-tv/web` | Una definición para validación y tipos (ADR-007) |
| DTO de Kotlin | `apps/core/model` | mobile, smartwatch | Mismos datos en ambas apps sin duplicar (M-08, R-06) |
| Cliente REST, socket y sincronización | `apps/core/network`, `apps/core/sync` | mobile, smartwatch | La lógica de reconexión y versiones se escribe **una vez** |
| Sesión guardada y cifrada | `apps/core/session` (módulo Android, H5-B) | mobile, smartwatch | El mismo guardado con el Keystore en las dos apps |
| Estilo de mapa e íconos del mapa | `backend/content/` → servidos por HTTP | mobile, TV web | **Mismo** mapa en ambos (ADR-008) sin copiar archivos entre proyectos |
| Íconos de interfaz | `shared/symbology/` (SVG fuente) | backend (mapa), apps Android (convertidos a *vector drawables*) | Una sola fuente de la simbología (RF-71) |

`apps/smart-tv/android-shell` **no** depende de `apps/core/*`: solo muestra la web (ADR-009).

### A.3 Decisiones de ubicación

**¿Por qué `apps/` es la raíz del proyecto Gradle?** Gradle necesita que los
módulos compartidos (`core/*`) estén dentro de su proyecto para tratarlos como
módulos normales. Poniendo `settings.gradle.kts` en `apps/`:
- `mobile`, `smartwatch`, `smart-tv/android-shell` y `core/*` son módulos del mismo proyecto;
- se abre `apps/` en Android Studio;
- `apps/smart-tv/web` queda dentro de la carpeta, pero Gradle **lo ignora** porque no está incluido en `settings.gradle.kts`.

**¿Por qué el Kotlin compartido va en `apps/core/` y no en `shared/`?** Gradle
puede incluir módulos de fuera de su raíz, pero es una configuración menos
habitual y más frágil en Android Studio. Criterio propuesto:
- `shared/` contiene lo que comparten **lenguajes o plataformas distintos**: contratos TypeScript para backend y TV, íconos SVG para todos;
- lo que solo comparten las apps Kotlin vive dentro del proyecto Gradle.

**¿Por qué `shared/contracts/` es una carpeta y no un paquete npm?** Node
ejecuta TypeScript quitando los tipos (ADR-005), pero **no** lo hace para
archivos dentro de `node_modules` [1]. Un paquete de *workspace* se enlaza
dentro de `node_modules`. Que eso active o no la restricción depende de cómo se
resuelvan los enlaces simbólicos, y **no lo pude confirmar**. Existe una opción
experimental para paquetes privados [1], pero no conviene depender de algo
experimental. Por eso:
- el **backend** importa `shared/contracts/` con rutas relativas y extensión `.ts` explícita, como Node exige [1];
- la **TV web** la importa con un alias de Vite, que compila TypeScript por su cuenta;
- `zod` se resuelve desde el `node_modules` raíz del *workspace*.

Se confirma con **VT-06** al inicio de la Fase 2. Plan B: compilar
`shared/contracts/` a JavaScript con `tsc`.

**Consecuencia para Docker:** como el backend importa `shared/contracts/`, la
imagen del backend se construye con **la raíz del repositorio como contexto**:
`compose.yaml` en `infrastructure/docker/` apunta a `../..` y a
`backend/Dockerfile`. El comando para levantar todo es:

```bash
docker compose -f infrastructure/docker/compose.yaml up
```

(Se puede acortar con un script de npm en la Fase 2.)

### A.4 Herramientas del monorepo

| Ámbito | Herramienta | Motivo |
|---|---|---|
| JS/TS | **npm workspaces** (`backend`, `apps/smart-tv/web`) | Viene con Node; no añade herramientas (pnpm, Turborepo…) para dos paquetes |
| Android | **Un proyecto Gradle** en `apps/` con catálogo de versiones `libs.versions.toml` | Las tres apps comparten versiones de Kotlin, Compose y bibliotecas; un solo lugar para actualizarlas |
| Backend + BD | Docker Compose en `infrastructure/docker/` | ADR-011 |
| Calidad | `tsc --noEmit`, pruebas con el ejecutor integrado de Node (`node --test`), ESLint (TS); pruebas JUnit para Kotlin | Sin ejecutor de pruebas extra en el backend; ESLint para reglas de fronteras entre módulos (ADR-001) |

> **Pendiente para la Fase 2, de bajo impacto:** el ejecutor de pruebas de la
> TV web. Vitest encaja con Vite, pero es una dependencia; se decide al empezar
> la TV.

### A.5 Convenciones de trabajo con git

Es una **propuesta**: tú decides cómo trabajas con git.

| Tema | Propuesta |
|---|---|
| Ramas | `main` siempre funcional; una rama por hito o funcionalidad (`feat/backend-dispatch`) |
| Commits | Mensajes en español, en imperativo y con prefijo de ámbito: `backend:`, `mobile:`, `smartwatch:`, `smart-tv:`, `shared:`, `infra:`, `docs:` |
| Secretos | `.env` nunca en git; `.env.example` sí |
| Configuración de Claude | `.claude/` y `CLAUDE.md` ignorados por git (tu decisión): son locales a tu máquina |
| Commits hechos por Claude | **Solo cuando tú lo pidas** (tu indicación de esta sesión) |

---

## Parte B — Hoja de ruta

Sin fecha de entrega definida (V-13), la hoja de ruta se organiza por **hitos en
orden de dependencia**. Cada hito tiene un **criterio de salida** verificable.

**Estrategia:** construir primero el **camino mínimo de la demo de extremo a
extremo** (D1→D5) y después ampliar. Así, si el tiempo se acaba, lo que exista
ya es demostrable. Es la mitigación principal de RSK-03.

### B.1 Vista general

```mermaid
flowchart LR
    H0[H0 · Cierre Fase 1] --> H1[H1 · Esqueleto +<br/>verificaciones]
    H1 --> H2[H2 · Backend núcleo]
    H2 --> H3[H3 · Tiempo real]
    H3 --> H4[H4 · Smartphone mínimo]
    H3 --> H5[H5 · Reloj mínimo]
    H3 --> H6[H6 · TV mínima]
    H4 & H5 & H6 --> DM{{Demo mínima<br/>D1→D5}}
    DM --> H7[H7 · Funciones S]
    H7 --> H8[H8 · Funciones C<br/>y simbología]
    H8 --> H9[H9 · Calidad y<br/>ensayo de demo]
```

H4, H5 y H6 **pueden hacerse en paralelo** si hay más de una persona. Con una
sola, el orden recomendado es H4 → H5 → H6: el reloj necesita al administrador
para emparejarse y recibir asignaciones.

### B.2 Hitos

#### H0 — Cierre de la Fase 1
- **Entregables:** E0–E9 aprobados; índice de `docs/` en el README; `CLAUDE.md` actualizado a "Fase 2", con tu aprobación.
- **Salida:** tú das por cerrada la fase.

#### H1 — Esqueleto y verificaciones tempranas
- **Entregables:**
  - subcarpetas de A.1 dentro del esqueleto existente;
  - `infrastructure/docker/compose.yaml` con PostgreSQL y un backend que solo responde `GET /health`;
  - proyecto Gradle en `apps/` con `mobile`, `smartwatch` y `smart-tv/android-shell` vacíos y los módulos `core/*`;
  - `apps/smart-tv/web` vacío;
  - las verificaciones **VT-01…VT-06** en `experiments/`.
- **Salida:** las 6 verificaciones pasan, o su contingencia está decidida contigo (E8 §5).
- **Riesgos que cierra:** RSK-01, 04, 05, 06, 07, 11, 12.

#### H2 — Backend núcleo
- **Entregables:**
  - migraciones del modelo E5 y datos semilla;
  - `platform/*`;
  - módulos `auth` (login y emparejamiento), `incidents` (con la máquina de estados), `dispatch`, `personnel`, `audit`, `metrics`, `tracking` (última ubicación) y catálogos;
  - fotos iniciales (`/snapshot/operations`, `/me/mission`);
  - `shared/contracts/` con su prueba de contrato;
  - script de demo por HTTP en `infrastructure/scripts/`.
- **Pruebas:**
  - unitarias de la máquina de estados (todas las transiciones válidas e inválidas);
  - de integración de concurrencia (RSK-09);
  - de idempotencia.
- **Salida:** la demo completa de E6 §6 se ejecuta con un **script de pruebas HTTP** contra el backend en Docker, sin ninguna app.
- **Requisitos:** RF-01…06, 10…13, 15, 20…24, 30…32, 60…64, 80…83; RNF-02, 04…08, 13, 15.

#### H3 — Tiempo real
- **Entregables:**
  - bus interno;
  - módulo `realtime` (handshake, salas, los 9 eventos de E7);
  - `serverTime` en todas las cargas.
- **Pruebas:** integración que conecta clientes de prueba con roles distintos, ejecuta la demo por HTTP y verifica **qué evento llega a qué sala**, incluido que la TV no recibe `displayName`.
- **Salida:** todos los eventos de E7 verificados por prueba automática.
- **Requisitos:** RF-55, RNF-01, RNF-03 (lado servidor).

#### H4 — Smartphone mínimo
- **Entregables:**
  - `apps/core/model`, `apps/core/network` y `apps/core/sync` (compartidos);
  - en la app: login, lista de activos en vivo, alta de incidente con mapa, asignación, detalle con bitácora y tiempos, cierre;
  - URL del servidor editable;
  - aviso de simulación.
- **Salida:** en el teléfono físico se completan D1, D2 y D5 contra el backend real, y la lista se actualiza sola.
- **Requisitos:** CU-01…05, CU-08, CU-S1.

#### H5 — Reloj mínimo
- **Entregables:**
  - emparejamiento por código;
  - sesión de servicio con *Ongoing Activity*;
  - recepción de misión con vibración;
  - aceptar y avanzar etapas con confirmación;
  - ubicación simulada y real;
  - pantallas de espera ("Esperando cierre", "Misión cerrada").
- **Salida:** en el emulador de Wear OS se completan D3 y D4 con la pantalla apagada entre acciones.
- **Requisitos:** CU-10, 11, 13, 14, CU-S1; RNF-11.

#### H6 — TV mínima
- **Entregables:**
  - emparejamiento;
  - foto inicial y eventos;
  - mapa con incidentes y unidades;
  - tablero de activos con cronómetros y corrección del desfase;
  - panel de unidades;
  - `apps/smart-tv/android-shell` (contenedora WebView);
  - compilación servida en `/tv`.
- **Salida:** en el emulador de Android TV se ve toda la demo en tiempo real, sin tocar nada.
- **Requisitos:** CU-17, CU-18; RF-50…53, 55, 57; RNF-12.

#### Hito: demo mínima
**Criterio:** la demostración de la rúbrica (D1→D5) funciona de extremo a
extremo en la topología real de 4 máquinas (o en la máquina única), con las
tres pantallas actualizándose en tiempo real.

#### H7 — Funciones de prioridad S y alertas
- **Entregables:**
  - rechazo y reasignación;
  - cancelación;
  - edición;
  - notas;
  - solicitud y atención de apoyo;
  - cambio de disponibilidad;
  - alertas derivadas en las tres apps (E7 §4);
  - directorio de emergencias.
- **Requisitos:** CU-06, 07, 09, 12, 15, 16, 19, 20 (directorio); RF-07, 08, 22, 25, 40…43, 56, 72.

#### H8 — Funciones de prioridad C y simbología
- **Entregables:**
  - distancia informativa (RF-14);
  - recorrido (RF-33);
  - indicadores agregados (RF-54);
  - guías de actuación (RF-73);
  - simbología basada en NOM-003, confirmando la versión vigente (E0 §4.2).
- Es **lo primero que se recorta** si falta tiempo (K-03).

#### H9 — Calidad y ensayo de la demostración
- **Entregables:**
  - pruebas de los casos de error de E2;
  - revisión de seguridad (límites de intentos, tokens, permisos);
  - **guía de demostración** con lista de comprobación de red (RSK-01);
  - README final;
  - **ensayo completo** en la topología real.
- **Salida:** dos ensayos seguidos sin fallos.

### B.3 Trazabilidad: requisitos M por hito

| Grupo de E1 | Hito |
|---|---|
| 3.1 Incidentes (M) | H2 + H4 |
| 3.2 Asignación (M) | H2 + H4 |
| 3.3 Misión y etapas (M) | H2 + H5 |
| 3.4 Ubicación (M) | H2 + H5 |
| 3.5 Apoyo (M) | **H7** (ver nota) |
| 3.6 Centro de operaciones (M) | H3 + H6 |
| 3.7 Historial y tiempos (M) | H2 + H4 |
| 3.8 Recursos públicos (cartografía M) | H4 + H6 |
| 3.9 Usuarios y acceso (M) | H2 + H4/H5/H6 |

**Observación:** la solicitud de apoyo (RF-40…42) es de prioridad **M**
porque la rúbrica la pide para el reloj (RUB-W3), pero **no forma parte del
guion de la demo** (D1–D5). Por eso está en H7, después de la demo mínima, y
**no se recorta**. H7 no es opcional: completa lo que la rúbrica exige.

### B.4 Definición de "terminado" para cada hito

Un hito se considera terminado cuando cumple todo esto (CLAUDE.md §5, §8):
1. Cumple su criterio de salida, verificado y no supuesto.
2. Las pruebas automáticas relevantes pasan.
3. La documentación afectada está actualizada.
4. El informe distingue **implementado**, **probado** y **pendiente**.
5. Tú lo apruebas antes de pasar al siguiente.

## Decisiones de este entregable

| # | Decisión | Propuesta |
|---|---|---|
| G-01 | Monorepo sobre **tu esqueleto**: `apps/`, `backend/`, `shared/`, `infrastructure/`, `docs/`; única carpeta nueva en la raíz: `experiments/` | Aprobado (2026-12-09) |
| G-02 | `shared/contracts/` como carpeta y no como paquete npm | Sí, a confirmar con VT-06 |
| G-03 | npm workspaces, sin pnpm ni Turborepo | Sí |
| G-04 | `apps/` como raíz de un solo proyecto Gradle: `:mobile`, `:smartwatch`, `:smart-tv:android-shell`, `:core:{model,network,sync}` | Sí |
| G-04b | Kotlin compartido en `apps/core/`; `shared/` solo para lo que cruzan lenguajes (contratos TS, íconos SVG) | Sí (A.3) |
| G-04c | Docker Compose en `infrastructure/docker/` con la raíz del repositorio como contexto de construcción | Sí (A.3) |
| G-05 | El backend sirve el estilo de mapa y sus íconos a teléfono y TV | Sí |
| G-06 | Pruebas del backend con `node --test`, sin otro ejecutor | Sí |
| G-07 | Hoja de ruta H0…H9 con **demo mínima** antes de ampliar | Sí |
| G-08 | Nueva verificación VT-06 (importar `shared/contracts/` desde backend y TV web) | Sí |
| G-09 | Convenciones de git de A.5 | Aprobado (2026-12-09) |
| G-10 | Al cerrar la Fase 1: índice de `docs/` en el README y `CLAUDE.md` actualizado a la Fase 2 | Aprobado y hecho (2026-12-09) |

## Fuentes

1. Node.js, *Modules: TypeScript* (restricción de `node_modules`, extensiones obligatorias, opción experimental para paquetes privados): https://nodejs.org/api/typescript.html

# E0 — Fuentes de requisitos y vacíos detectados

**Fase:** 1 · Análisis y arquitectura
**Estado:** Cerrado (2026-12-09)
**Fuentes:** [`fuentes/rubrica.md`](fuentes/rubrica.md) (primaria) · [`../CLAUDE.md`](../CLAUDE.md) (stack y principios)

## 1. Propósito

Este documento extrae de la rúbrica **todo lo que se pide de forma explícita**,
lo separa de lo que es **interpretación**, y lista los **vacíos** que deben
resolverse antes de redactar los requisitos (E1). Ningún requisito nuevo se
introduce aquí.

Convención de origen usada en toda la Fase 1:

| Marca | Significado |
|---|---|
| `[RUB]` | Literal de la rúbrica |
| `[CLA]` | Literal de `CLAUDE.md` |
| `[INT]` | Interpretación razonable de un texto de la rúbrica (debe validarse) |
| `[PRO]` | Propuesta nueva (requiere aprobación explícita) |

## 2. Extracción literal de la rúbrica

### 2.1 Por dispositivo

| ID | Dispositivo | Elemento literal |
|---|---|---|
| RUB-P1 | Smartphone | Registro de incidentes |
| RUB-P2 | Smartphone | Ubicación (del incidente) |
| RUB-P3 | Smartphone | Prioridad (del incidente) |
| RUB-P4 | Smartphone | Asignación de brigadistas |
| RUB-P5 | Smartphone | Seguimiento |
| RUB-T1 | Smart TV | Centro de operaciones con mapa |
| RUB-T2 | Smart TV | Incidentes activos |
| RUB-T3 | Smart TV | Unidades disponibles |
| RUB-T4 | Smart TV | Prioridades |
| RUB-T5 | Smart TV | Tiempos de atención |
| RUB-W1 | Smartwatch | Aceptación de incidentes |
| RUB-W2 | Smartwatch | Actualización de ubicación mediante el sistema disponible |
| RUB-W3 | Smartwatch | Solicitud de apoyo |
| RUB-W4 | Smartwatch | Cambios de estado |

### 2.2 Transversales

| ID | Elemento literal |
|---|---|
| RUB-G1 | Coordinación de brigadistas **y unidades** de atención |
| RUB-G2 | Tipos de situación: emergencias, accidentes, incendios, situaciones de riesgo |
| RUB-R1 | Reto: geolocalización |
| RUB-R2 | Reto: asignación de recursos |
| RUB-R3 | Reto: prioridades |
| RUB-R4 | Reto: alertas |
| RUB-R5 | Reto: seguimiento simultáneo de incidentes |
| RUB-X1 | Recurso real: cartografía |
| RUB-X2 | Recurso real: simbología de protección civil |
| RUB-X3 | Recurso real: directorios públicos de emergencia |
| RUB-X4 | Recurso real: protocolos públicos de actuación |
| RUB-S1 | Demostración simulada, sin contactar servicios reales |

### 2.3 Guion de la demostración (criterio de aceptación global)

| Paso | Literal | Dispositivo implicado `[INT]` |
|---|---|---|
| D1 | Registrar una emergencia simulada | Smartphone |
| D2 | Asignar un brigadista | Smartphone |
| D3 | Aceptar la misión desde el reloj | Smartwatch |
| D4 | Actualizar las etapas de atención | Smartwatch (y visible en TV / Smartphone) |
| D5 | Cerrar el incidente con historial | Smartphone o Smartwatch (**vacío V-06**) |

Este guion es el **camino crítico** del proyecto: todo diseño de la Fase 1 debe
garantizar que D1→D5 funcione de extremo a extremo, con las tres pantallas
actualizándose en tiempo real.

## 3. Interpretaciones que conviene validar

| ID | Texto de origen | Interpretación propuesta | Por qué importa |
|---|---|---|---|
| INT-01 | "Seguimiento" (P5) + "seguimiento simultáneo" (R5) | Ver estado, ubicación y avance de **varios** incidentes a la vez, en tiempo real | Define que el sistema es multi-incidente desde el diseño |
| INT-02 | "Etapas de atención" (D4) + "cambios de estado" (W4) | El incidente (o la misión) recorre una **máquina de estados** con etapas definidas | Es el núcleo del modelo de datos y de los eventos |
| INT-03 | "Tiempos de atención" (T5) | Cada transición de etapa guarda **marca de tiempo**, y de ahí se calculan duraciones (p. ej. tiempo de respuesta, tiempo en sitio) | Obliga a persistir el historial de transiciones, no solo el estado actual |
| INT-04 | "Cerrar con historial" (D5) | Existe una **bitácora inmutable** de eventos por incidente (quién, qué, cuándo) | Afecta modelo ER y auditoría |
| INT-05 | "Mediante el sistema disponible" (W2) | El reloj usa el GPS si lo tiene; si no, otra fuente (teléfono emparejado, ubicación simulada o manual) | Permite hacer la demo en emulador; afecta la decisión de conectividad del reloj |
| INT-06 | "Unidades disponibles" (T3) | La TV muestra recursos con estado de disponibilidad | Depende de V-01 (qué es una "unidad") |
| INT-07 | "Alertas" (R4) | Notificaciones en tiempo real: nueva asignación al reloj (vibración), solicitud de apoyo y prioridad alta destacadas en TV/smartphone | No hay detalle en la rúbrica; alcance a acordar |
| INT-08 | "Simbología de protección civil" (X2) | Iconografía del mapa y de los tipos de incidente basada en una norma pública | Hay que elegir la norma (V-08) |
| INT-09 | "Directorios públicos de emergencia" (X3) | Datos **solo de consulta** (p. ej. números públicos) mostrados en la app; **nunca** se marcan ni se contactan | Restricción de seguridad `[CLA]` §9 |
| INT-10 | "Protocolos públicos de actuación" (X4) | Las etapas de atención y/o checklists por tipo de incidente se inspiran en protocolos públicos | Puede influir en la máquina de estados |
| INT-11 | Smart TV en general | La TV es **principalmente de visualización** (no lista acciones) | Simplifica autenticación y permisos de la TV |

## 4. Vacíos que requieren tu decisión

Ordenados por impacto en el diseño.

| ID | Vacío | Opciones | Bloquea |
|---|---|---|---|
| **V-01** | ¿Qué es una **unidad** frente a un **brigadista**? La rúbrica usa ambos términos. | (a) Son lo mismo: cada brigadista es una unidad. (b) Una unidad agrupa brigadistas (p. ej. "Ambulancia 3" con 2 personas) y se asigna la unidad. (c) Unidades y brigadistas son recursos distintos y se asignan por separado. | E1, E2, E5 |
| **V-02** | ¿A un incidente se le pueden asignar **varios** brigadistas? | Uno solo / varios. "Solicitud de apoyo" sugiere que se pueden sumar más. | E5, E7 |
| **V-03** | ¿Qué **etapas** tiene la atención? | Propuesta a revisar en E1, por ejemplo: Registrado → Asignado → Aceptado → En camino → En sitio → Controlado → Cerrado (+ Rechazado / Cancelado). | E1, E5, E6, E7 |
| **V-04** | ¿El brigadista puede **rechazar** una asignación? ¿Qué pasa si no responde? | Sin rechazo / rechazo con motivo / expiración por tiempo | E2, E7 |
| **V-05** | **Asignación de recursos**: ¿manual, o el sistema sugiere? | (a) Manual desde el smartphone. (b) Manual con sugerencia del más cercano disponible. (c) Automática. | E1, E3 |
| **V-06** | ¿Quién **cierra** el incidente? | Brigadista desde el reloj / administrador desde el smartphone / ambos | E2, E6 |
| **V-07** | ¿A quién llega la **solicitud de apoyo** y qué contiene? | Al administrador (smartphone) y a la TV; tipo de apoyo libre o catálogo | E2, E7 |
| **V-08** | ¿Qué **país o norma** tomamos como referencia para simbología, directorios y protocolos? | p. ej. México (CENAPRED / SINAPROC), otra | E1, recursos visuales |
| **V-09** | **Usuarios y roles**: ¿cuántos administradores? ¿hay supervisor? ¿la TV necesita inicio de sesión? | Propuesta mínima: rol Administrador (smartphone), rol Brigadista (reloj), TV como pantalla de solo lectura emparejada | E2, E6 |
| **V-10** | **Prioridad**: ¿qué escala? | 3 niveles (baja/media/alta), 4 niveles con "crítica", o código de colores tipo triaje | E5 |
| **V-11** | **Tipos de incidente**: ¿catálogo fijo? | Los 4 de la rúbrica (emergencia, accidente, incendio, riesgo) o un catálogo más detallado | E5 |
| **V-12** | ¿Se necesita un **generador o simulador** de datos (brigadistas moviéndose, incidentes de prueba) para la demostración? | Sí / No / solo datos semilla (*seed*) | E3, E9 |
| **V-13** | **Fecha de entrega** y tamaño del equipo | Necesario para dimensionar la hoja de ruta (E9) | E9 |

### 4.1 Decisiones registradas

| Vacío | Decisión | Fecha | Notas de diseño |
|---|---|---|---|
| V-01 | **(a)** Brigadista = unidad. Cada brigadista es una unidad asignable. | 2026-12-09 | "Unidades disponibles" (T3) = brigadistas con disponibilidad *Disponible*. |
| V-02 | **Un solo brigadista por incidente**, "por el momento". | 2026-12-09 | Como la decisión puede cambiar, la asignación se modelará como entidad propia (no como columna en el incidente), para poder admitir varios después sin rediseñar. |
| V-03 | **Base aprobada:** Registrado → Asignado → Aceptado → En camino → En sitio → Controlado → Cerrado, más Rechazado y Cancelado. | 2026-12-09 | Las transiciones y quién puede ejecutarlas se detallan en E1 §4. |
| V-05 | **(a) Asignación manual** desde el smartphone. | 2026-12-09 | Sin sugerencias ni asignación automática. |

| V-08 | **México.** | 2026-12-09 | Referencias en §4.2. |
| V-13 | **Fecha de entrega aún no definida.** | 2026-12-09 | La hoja de ruta (E9) se organizará por hitos y en orden de dependencia, sin fechas, hasta que haya fecha. |

| V-04 | Sin expiración de asignación en la primera versión. | 2026-12-09 | Ver E1 §8.1 |
| V-06 | Cierra el administrador, después de *Controlado*. | 2026-12-09 | Ver E1 §8.1 |
| V-07 | El apoyo llega al smartphone y a la TV; el administrador lo marca como atendido. | 2026-12-09 | Ver E1 §8.1 |
| V-09 | Roles: Administrador, Brigadista, TV de solo lectura. | 2026-12-09 | Ver E1 §8.1 |
| V-10 | Prioridad de 4 niveles: Baja, Media, Alta, Crítica. | 2026-12-09 | |
| V-11 | Tipos: los 4 de la rúbrica. | 2026-12-09 | Tabla catálogo ampliable |
| V-12 | Modo de ubicación simulada, marcado como `simulated`. | 2026-12-09 | |

Todos los vacíos V-01 … V-13 quedan resueltos.

### 4.2 Referencias públicas para México (V-08)

| Recurso de la rúbrica | Referencia | Estado de la verificación |
|---|---|---|
| Simbología (RUB-X2) | **NOM-003-SEGOB-2011**, "Señales y avisos para protección civil. Colores, formas y símbolos a utilizar". DOF 23/12/2011, en vigor desde 22/03/2012. Hoy se denomina **NOM-003-SSPC-2011** por un cambio de nomenclatura, con el mismo contenido. | Registrada como vigente en el Sistema Nacional de Información de Normas de Economía. Existe un **PROY-NOM-003-SSPC-2026** en consulta pública (aviso del 25/09/2026). Antes de diseñar los íconos hay que confirmar en el DOF si ya se publicó la versión definitiva. |
| Simbología cartográfica (RUB-X1, X2) | Pendiente. La NOM-003 regula señalización física, no íconos de mapa. Candidatos: lineamientos de simbología para atlas de riesgos (CENAPRED / SNIEG) y catálogo de símbolos de INEGI. | **No verificado.** Se revisará en E4 al elegir la cartografía. |
| Directorio (RUB-X3) | Número nacional de emergencias **911**, que se mostrará solo como texto informativo. | Dato público conocido. Pendiente citar la fuente oficial. |
| Protocolos (RUB-X4) | Material público del CENAPRED y del Sistema Nacional de Protección Civil. | Pendiente identificar documentos concretos (requisito RF-73, prioridad C). |

Fuentes consultadas:
- https://platiica.economia.gob.mx/normalizacion/NOM-003-SEGOB-2011
- https://platiica.economia.gob.mx/wp-content/uploads/sites/2/historialdocumental/PROY-NOM-003-SSPC-2026.pdf
- https://www.oaxaca.gob.mx/proteccioncivil/wp-content/uploads/sites/26/2024/11/Cambio-Nomenclatura-NOM-SEGOB-a-SSPC-08-Nov-2024.pdf
- https://www.snieg.mx/Documentos/IIN/Acuerdo_10_IX/ConceptosBasicos.pdf

## 5. Restricciones ya firmes

| ID | Restricción | Origen |
|---|---|---|
| C-01 | Smartphone en Kotlin + Jetpack Compose (Android) | `[CLA]` §3 |
| C-02 | Smartwatch en Kotlin + Wear OS + Compose for Wear OS | `[CLA]` §3 |
| C-03 | Smart TV en React + TypeScript | `[CLA]` §3 |
| C-04 | Backend Node.js + Express + Socket.IO | `[CLA]` §3 |
| C-05 | PostgreSQL como única fuente de verdad | `[CLA]` §3, §4 |
| C-06 | Docker y Git | `[CLA]` §3 |
| C-07 | Tiempo real mediante WebSockets | `[CLA]` §4 |
| C-08 | Validar toda entrada y manejar fallos de conexión | `[CLA]` §4 |
| C-09 | Nunca contactar servicios de emergencia reales ni enviar alertas reales | `[RUB]` S1, `[CLA]` §9 |
| C-10 | No exponer información personal sensible | `[CLA]` §9 |

## 6. Observaciones técnicas tempranas

Estas notas no son decisiones. Adelantan temas que se tratarán en E4 y E8.

1. **Conectividad del reloj.** En la rúbrica, el reloj lo usa el brigadista y el
   smartphone el administrador: son personas distintas. Entonces el reloj **no
   puede depender del smartphone del proyecto** para conectarse. Eso apunta a
   un reloj *standalone* que se conecta directo al backend. Se analizará con
   fuentes en el ADR correspondiente.
2. **"Smart TV" con React.** Hay que decidir si es una aplicación web que se
   abre en el navegador de la TV (o en una pantalla conectada) o una app
   empaquetada. La primera opción es la más simple y cumple con el stack
   indicado.
3. **Cartografía.** El mapa aparece en la TV (T1) y, de forma implícita, al
   registrar la ubicación en el smartphone (P2). Hay que elegir un proveedor de
   mapas y revisar sus condiciones de uso y su costo (OpenStreetMap frente a
   proveedores comerciales).
4. **Tiempos de atención.** Exigen guardar el historial de transiciones con
   marcas de tiempo del servidor, no del dispositivo, para que relojes
   desincronizados no distorsionen los tiempos.

## 7. Siguiente paso

Con tus respuestas a V-01 … V-13 (o tu visto bueno para usar las propuestas
indicadas), se redacta **E1 — Requisitos funcionales y no funcionales**, con
cada requisito trazado a su origen (`RUB-*`, `CLA`, o `PRO` aprobado).

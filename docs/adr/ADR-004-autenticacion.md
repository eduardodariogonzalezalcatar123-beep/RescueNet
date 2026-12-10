# ADR-004 — Autenticación y emparejamiento de dispositivos

**Estado:** Aceptado (2026-12-09)

## Contexto

- Tres tipos de cliente con necesidades distintas (V-09, aprobado):
  - **Administrador** en el smartphone, con teclado completo.
  - **Brigadista** en el reloj: escribir en él es incómodo.
  - **TV**: solo lectura, normalmente sin teclado (RNF-12).
- La misma credencial debe servir para REST y para el *handshake* de Socket.IO.

## Decisión 1 — Tokens opacos guardados en la base de datos

| Opción | Ventajas | Desventajas |
|---|---|---|
| **A. Token opaco aleatorio**, guardado como hash en la tabla de sesiones | **Revocable al instante**, útil si se pierde un reloj o al cerrar sesión. Sin dependencias: `crypto.randomBytes` y hash de Node. Fácil de entender. | Una consulta a la base por petición; irrelevante a esta escala |
| B. JWT firmado | Sin consulta por petición; estándar muy difundido | Revocarlo exige listas negras o caducidades cortas con *refresh tokens*: más piezas. Requiere una biblioteca. |
| C. Cookie de sesión | Nativo en navegador | Incómodo en apps nativas y en el *handshake* de sockets |

**Se elige A.** El cliente envía `Authorization: Bearer <token>` en REST y el
mismo token en `auth` del *handshake* de Socket.IO.

- Contraseñas con **scrypt** de `node:crypto`, incluido en Node, sin dependencias.
- Cada sesión guarda: usuario, rol, tipo de dispositivo, creación, último uso y revocación.

## Decisión 2 — Emparejamiento por código para el reloj y la TV

La guía de Wear OS recomienda Credential Manager para iniciar sesión sin
escribir contraseñas, con estas condiciones [1]:
- requiere **API 33** o superior;
- **no permite crear** credenciales en el reloj;
- obliga a ofrecer **al menos otro método** de respaldo.

Entre los métodos de respaldo que la guía acepta está **OAuth 2.0**, incluido el
flujo para dispositivos con entrada limitada [1][2]. Ese flujo se basa en un
código corto que el dispositivo muestra y que se introduce en otro dispositivo
más cómodo.

Se propone un **flujo inspirado en ese patrón**, sin implementar OAuth completo:

```mermaid
sequenceDiagram
    participant D as Reloj o TV
    participant B as Backend
    participant A as Administrador (smartphone)

    D->>B: POST /pairing (tipo: watch | display)
    B-->>D: código "482-913" (expira en 5 min) + id de emparejamiento
    D->>D: muestra el código en pantalla
    A->>B: POST /pairing/{código}/approve<br/>(watch: elige brigadista · display: sin usuario)
    D->>B: consulta el estado cada 3 s
    B-->>D: token de sesión (brigadista o display)
    D->>D: guarda el token cifrado
```

| Cliente | Inicio de sesión | Rol del token |
|---|---|---|
| Smartphone | Usuario y contraseña | `ADMIN` |
| Reloj | Código aprobado por un administrador, que elige el brigadista | `BRIGADISTA` |
| TV | Código aprobado por un administrador | `DISPLAY`, solo lectura (RF-57) |

### Por qué este flujo

- **El reloj y la TV no necesitan teclado:** solo muestran un código.
- **Un solo mecanismo** para dos clientes.
- Encaja con la demo: el administrador "da de alta el reloj del brigadista" en el mismo flujo de trabajo.
- Es el patrón que la guía de Wear OS acepta como respaldo [1].

### Alternativas descartadas

- **Usuario y contraseña en el reloj:** la guía de diseño de Wear OS desaconseja escribir en el reloj [3].
- **Credential Manager como único método:** la guía exige un respaldo, y la demo en emulador lo complica.
- **Compartir el token por la Data Layer desde el teléfono:** el teléfono es del administrador, no del brigadista.

## Consecuencias

- **Ventaja:** Cero contraseñas en el reloj o la TV; revocación inmediata.
- **Ventaja:** Sin dependencias de autenticación en el backend.
- **Atención:** El emparejamiento requiere un administrador presente, aceptable en la demo.
- **Atención:** Los códigos deben **caducar**, ser de un solo uso y limitarse por intentos, para que no se puedan adivinar por fuerza bruta. Va en E6 y E8.
- **Atención:** Sin HTTPS en la red local, el token viaja en claro. Es aceptable en una demo simulada en red local; se documenta en E8.

## Fuentes

1. Android Developers, *Authentication on wearables: Credential Manager*: https://developer.android.com/training/wearables/apps/auth-wear
2. Android Developers Blog, *The evolution of Wear OS authentication* (agosto 2025): https://android-developers.googleblog.com/2025/08/the-evolution-of-wear-os-authentication.html
3. Android Developers, *Sign-in* (patrones de diseño Wear OS): https://developer.android.com/design/ui/wear/guides/behaviors-and-patterns/sign-in

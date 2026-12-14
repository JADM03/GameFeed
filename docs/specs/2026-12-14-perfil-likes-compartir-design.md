# Paquete 3a: perfil con nombre, likes de tráileres y «Compartir» — diseño

**Estado:** PROPUESTO (2026-12-14)
**Rama:** `app-social` (sale de `main`, 22c3779)
**Contexto:** primera parte del paquete 3 (social). Después vendrán 3b (comentarios con respuestas y likes) y 3c (chat entre usuarios de GameFeed). Este diseño solo cubre 3a, pero deja la identidad pública lista para 3b y 3c.

## 1. Intención

GameFeed pasa de ser una experiencia individual a tener una capa social. El primer paso es que cada persona registrada tenga un **nombre público**, que los tráileres tengan **likes visibles para todos** que además **influyen en el feed de todos**, y que cualquier juego se pueda **compartir**. Es un proyecto de portfolio para presentar a Valve: tiene que funcionar bien y verse cuidado, con coste 0 y sin servidor propio.

## 2. Objetivos

1. Una cuenta registrada (correo y contraseña) elige un **nombre de usuario único**, que será su identidad en likes, comentarios (3b) y chat (3c).
2. En el lateral de cada tráiler hay un **corazón** con su número de likes. Un toque da o quita el like.
3. Los likes de todos se ven en el contador (con hasta 6 h de retraso, salvo el tuyo, que se ve al instante).
4. Los juegos con muchos likes **suben algo en «Para ti»** de cualquier usuario. Tu propio like cuenta además como señal fuerte de gusto (como añadir al carrito).
5. Un botón **«Compartir»** abre el menú del sistema con el enlace del juego en Steam.

## 3. Fuera de alcance (no-objetivos)

- Comentarios (3b), chat (3c), notificaciones (plan 5).
- Moderación, denuncias, bloqueo de usuarios, filtro de palabras (decisión del autor: se añadirá si el proyecto crece).
- Fotos de perfil: el avatar es un círculo con la inicial del nombre.
- Perfiles públicos navegables (ver la página de otro usuario): llega con 3b/3c si hace falta.
- Borrar la cuenta.
- Contador exacto en vivo en el feed (ver enfoques).

## 4. Lo que sería un fracaso aunque funcione

- Que desplazarse por el feed gaste lecturas de Firestore por cada tráiler (rompería el coste 0 con pocos usuarios).
- Que una persona pueda inflar el contador de un juego con un solo like, o dar más de un like al mismo juego.
- Que dos personas acaben con el mismo nombre de usuario.
- Que una cuenta anónima pueda dar like.
- Que los likes de todos aplasten los gustos propios en «Para ti» (el feed sigue siendo personal; los likes solo inclinan un poco).
- Que haga falta una credencial secreta nueva y poderosa (clave de servicio de Firebase).

## 5. Restricciones

- Firebase plan Spark (gratuito): sin Cloud Functions. 50.000 lecturas y 20.000 escrituras al día.
- Expo SDK 58 en Expo Go; sin dependencias nativas nuevas. «Compartir» usa la API `Share` de React Native, que ya viene incluida.
- TypeScript strict, tests con Jest (app) y Vitest (ingesta).
- Textos en inglés y español.
- Las reglas de Firestore son la única protección: todo lo que el móvil escribe debe estar validado por ellas.
- Hay que volver a publicar las reglas en la consola de Firebase al terminar (se explicará paso a paso).

## 6. Enfoques (elegidos por el autor el 2026-12-14)

**Nombres únicos.**
- **Elegido: reservar el nombre.** Cada nombre es un documento `usernames/{nombre}` que pertenece a quien lo reservó; las reglas impiden reservar uno ya existente, aunque dos personas lo intenten a la vez.
- Descartado: comprobar antes de guardar (dos registros simultáneos podrían quedarse con el mismo nombre).

**Contadores en el feed.**
- **Elegido: el número sale del catálogo**, que la ingesta actualiza cada 6 h, y tu propio like se ajusta al instante en tu móvil. Desplazarse por el feed no lee Firestore.
- Descartado: leer el contador en vivo de cada tráiler (una lectura por tráiler; con el límite gratuito da para unos cientos de usuarios activos, y retrasa la carga del feed).

**Cómo lee la ingesta los contadores.**
- **Elegido: contadores públicos de solo lectura** a través de la API web de Firestore, con la clave web de la app (que no es secreta: ya va dentro de la app).
- Descartado: clave de servicio de Firebase como secreto de GitHub (credencial capaz de borrar la base de datos; desproporcionada para leer contadores).

## 7. Diseño

### 7.1 Datos en Firestore

| Ruta | Quién lee | Contenido |
|---|---|---|
| `usernames/{name}` | cualquiera (también anónimos) | `{ uid }` — reserva del nombre |
| `profiles/{uid}` | cualquiera | `{ username, createdAt }` — perfil público |
| `users/{uid}/likes/{appid}` | solo el dueño | `{ appid, likedAt }` — tus likes |
| `likeCounts/{appid}` | cualquiera, también sin sesión | `{ count }` — total de likes del juego |

**Reglas (lo que deben garantizar):**
- **Solo cuentas registradas escriben** en `usernames`, `profiles`, `likes` y `likeCounts`: el proveedor de inicio de sesión no puede ser anónimo (`request.auth.token.firebase.sign_in_provider != 'anonymous'`).
- **Nombre:** 3–20 caracteres, solo `a-z`, `0-9` y `_`, siempre en minúsculas (el móvil lo convierte antes de enviarlo). Un nombre solo se crea si no existe; solo su dueño lo puede borrar. `profiles/{uid}.username` debe coincidir con un `usernames/{name}` cuyo `uid` sea el del usuario (comprobado con `getAfter` en la misma operación).
- **Cambiar de nombre:** en una sola operación se crea el nombre nuevo, se borra el viejo y se actualiza el perfil.
- **Like:** en una sola operación (batch) se crea `users/{uid}/likes/{appid}` y se suma 1 a `likeCounts/{appid}` (o se crea con `count: 1`). Quitar el like borra el documento y resta 1. Las reglas del contador solo aceptan **+1 si el like de ese usuario pasa de no existir a existir en esa operación** y **−1 si pasa de existir a no existir** (con `exists`/`existsAfter` sobre `users/{request.auth.uid}/likes/{appid}`). El contador nunca baja de 0 ni acepta otros campos.
- **El acoplamiento va en los dos sentidos** (decisión del constructor, tras la revisión previa): las reglas de `users/{uid}/likes/{appid}` también exigen que la misma operación mueva el contador (al crear, `getAfter(likeCounts/{appid}).count` = valor anterior + 1, contando 0 si no existía; al borrar, − 1). Así no se puede borrar el like sin restar, ni crearlo sin sumar.
- `{appid}` debe ser un número (solo dígitos) en `likes` y `likeCounts`, para que nadie cree contadores basura que la ingesta tendría que leer.
- **Una sola reserva por cuenta:** crear o borrar `usernames/{name}` exige, en la misma operación, que `profiles/{uid}.username` pase a ser (o deje de ser) ese nombre (`getAfter`). Así nadie acapara nombres ni deja un perfil apuntando a un nombre borrado.
- Con esto, cada persona aporta como mucho 1 al contador de cada juego.

### 7.2 Perfil y nombre de usuario

- **Cuándo se elige:** al crear la cuenta (pantalla de Ajustes) se pide el nombre junto al correo y la contraseña. Las cuentas registradas que ya existen sin nombre lo eligen la primera vez que intenten dar like (o desde Ajustes).
- **Comprobación al escribir:** mientras se escribe se valida el formato y se consulta si el nombre está libre (lectura de `usernames/{name}`); al confirmar se intenta reservar. Si ya está cogido: «Ese nombre ya está en uso».
- **Orden al crear la cuenta** (decisión del constructor): se comprueba que el nombre está libre, se crea la cuenta (enlazando la anónima, como hoy), se fuerza la renovación del token (`getIdToken(true)`, para que las reglas vean que ya no es anónima) y se reserva el nombre. Si otra persona lo reservó justo en medio, la cuenta queda creada sin nombre y se le pide otro en ese momento (mismo camino que las cuentas antiguas sin nombre).
- **Ajustes** muestra una sección de perfil: avatar con la inicial, `@nombre` y «Cambiar nombre».
- **Anónimos:** ven los contadores, pero al tocar el corazón aparece un aviso «Crea una cuenta para dar like» con un botón que lleva a Ajustes.
- **Al cerrar sesión** la app vuelve a la cuenta anónima, como hoy; los likes locales se limpian y se recargan al iniciar sesión.

### 7.3 Likes de tráileres

**En el feed (Para ti, Descubrir, categorías, feed de búsqueda):**
```
│        ❤      │ ← corazón (rojo si te gusta)
│      1.234    │ ← contador
│        🔖     │ ← Guardar (ya existe)
│        ↗      │ ← Compartir (nuevo)
```
- El corazón va encima de «Guardar» en el lateral.
- **Contador mostrado** = `game.likes` del catálogo, ajustado con tu like: +1 si te gusta ahora y tu like es posterior a la fecha del catálogo (`generatedAt`); −1 si te gustaba antes de esa fecha y lo has quitado. Para saberlo, el móvil guarda la fecha de cada like y, al quitarlo, una marca local con la fecha del like quitado (decisión del constructor). Es una aproximación: los cambios hechos en otro dispositivo o un reloj del móvil desajustado pueden desviar el número en ±1 hasta la siguiente pasada de la ingesta. Formato corto: 999, 1,2 K, 3,4 M.
- **Toque:** cambia el estado al instante (optimista) y escribe en Firestore. Si el servidor lo rechaza, vuelve atrás y avisa con un mensaje breve. Sin conexión no se puede llegar aquí (la pantalla «Sin conexión» tapa la app); si la escritura queda pendiente por un corte breve, el estado optimista se mantiene hasta que el servidor responda (decisión del constructor).
- **Doble toque sigue siendo «añadir al carrito»**, no like (decisión ya tomada en el plan 4).
- Tus likes se cargan de `users/{uid}/likes` al iniciar sesión (una lectura por like) y se guardan en el móvil para el arranque rápido, igual que el carrito.
- **Juegos de la tienda que no están en el catálogo** (feed de búsqueda): se puede dar like; su contador muestra solo el tuyo hasta que el juego entre en el catálogo.
- **Ficha del juego y visor de carpetas:** también tienen el corazón.

**Señal para «Para ti»:** dar like suma como señal fuerte en los géneros del juego, igual que añadir al carrito. Quitar el like no resta.

### 7.4 Influencia en el feed de todos

- La ingesta lee todos los `likeCounts` en cada pasada (API web de Firestore, `GET …/documents/likeCounts` paginado) y escribe `likes: number` en cada juego del catálogo (0 si no tiene).
- El proyecto y la clave web se pasan a la ingesta como variables de entorno escritas directamente en `ingest.yml` (`FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`): no son secretas (ya van dentro de la app), así que el autor no tiene que configurar nada en GitHub (decisión del constructor). Coste: una lectura por juego con likes en cada pasada, 4 pasadas al día. Si faltan o la lectura falla, la pasada sigue y todos los juegos quedan con su último valor conocido (o 0).
- **«Para ti»:** los juegos con más likes reciben un pequeño impulso en su puntuación, que crece despacio con el número de likes (por ejemplo, logarítmico) y tiene un tope. Nunca debe pesar más que los gustos propios del usuario. La fórmula exacta la decide quien lo construya, con tests.
- `CatalogGame` gana `likes: number`. La app trata como 0 un catálogo sin ese campo (catálogos antiguos en caché).

### 7.5 «Compartir»

- Botón ↗ en el lateral del tráiler (debajo de «Guardar») y en la ficha.
- Abre el menú del sistema (`Share.share`) con el texto: «{nombre del juego} — https://store.steampowered.com/app/{appid}/» (traducido: «Mira {nombre} en Steam»).
- Disponible para todos, también anónimos.
- En 3c se añadirá «Enviar a un usuario de GameFeed» a este botón.

### 7.6 Tests clave

- Reglas de Firestore (con el emulador si está disponible sin coste; si no, tests de la lógica de batch en el cliente y revisión manual de las reglas): anónimo no puede escribir; nombre duplicado rechazado; +2 o −2 rechazados; like doble rechazado; contador negativo rechazado.
- Contador mostrado con y sin like propio, antes y después de `generatedAt`.
- Like optimista que falla vuelve atrás.
- Anónimo que toca el corazón ve el aviso de cuenta.
- Ingesta: escribe `likes` desde una respuesta simulada de Firestore; sigue si la lectura falla.
- Ranking: un juego con muchos likes sube, pero no por encima de uno que encaja con los gustos fuertes del usuario.
- «Compartir» llama a `Share.share` con el texto y el enlace correctos.

## 8. Lo que queda a criterio de quien lo construya

- La fórmula del impulso por likes y su tope.
- Si las reglas se prueban con el emulador de Firestore (solo si se puede instalar sin coste ni red bloqueada) o con tests de cliente más una revisión de las reglas.
- El diseño visual exacto del corazón, la animación al dar like y el formato corto del número.
- Dónde se guarda en el móvil la lista de likes propios (seguir el patrón del carrito o de los guardados).

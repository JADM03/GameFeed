# Borrar una cuenta a mano

Lo normal es que cada persona borre la suya en **Ajustes → Cuenta → Eliminar cuenta**. Esta guía es para quien me lo pide por correo porque ya no tiene la app.

Antes de nada:

- Compruebo que el mensaje llega **desde el correo de la cuenta**. Si llega desde otro, pido que lo repita desde ese.
- Nunca pido la contraseña.
- Tengo 30 días como máximo.

Si la persona puede instalar la app aunque sea un momento, es mejor: se borra todo solo, sin errores míos.

## 1. Encontrar la cuenta

En la [consola de Firebase](https://console.firebase.google.com), **Authentication → Usuarios** (Users), busco el correo y copio el «UID de usuario» (User UID). Todavía no borro nada: el UID hace falta para lo demás.

## 2. Quitarle el nombre

En **Firestore → Datos** (Data):

1. Abro `profiles/{UID}` y apunto el valor de `username`.
2. Borro `profiles/{UID}` y `usernames/{nombre}`.

## 3. Vaciar sus comentarios

En `users/{UID}/commentSeq` hay un documento por cada juego en el que ha comentado; su id es el número del juego. Si no hay ninguno, paso al punto 4.

1. En el generador de consultas (Query builder) elijo **Grupo de colecciones** (Collection group), `replies`, con la condición `uid == {UID}`. Salen sus respuestas.
2. Para cada juego, abro `games/{juego}/comments` y filtro por `uid == {UID}`. Salen sus comentarios.
3. En cada uno que tenga `deleted: false` pongo `deleted: true`, y `text` y `username` vacíos. Bajo 1 el `count` de `commentCounts/{juego}` y, si es una respuesta, también 1 el `replies` del comentario del que cuelga.
4. En los que ya tenían `deleted: true` solo vacío `username`.

No borro los documentos: las respuestas de otras personas cuelgan de ellos.

## 4. Borrar sus mensajes

1. Filtro `chats` por `members` con `array-contains` y el UID.
2. En cada conversación, filtro `messages` por `from == {UID}` y borro esos documentos.
3. Si en la conversación `lastFrom` es su UID, vacío `lastText`.

## 5. Quitar sus likes

- Por cada documento de `users/{UID}/likes`, bajo 1 el `count` de `likeCounts/{juego}`.
- Por cada uno de `users/{UID}/commentLikes`, bajo 1 el `likes` de ese comentario (el documento dice cuál en `appid`, `cid` y `rid`).

## 6. Borrar el resto

1. Borro el documento `users/{UID}` **con todo lo que cuelga de él** (la consola lo ofrece al borrar un documento). Ahí están el carrito, los guardados, las carpetas, los likes y los bloqueos.
2. En **Authentication → Usuarios**, menú de los tres puntos → **Eliminar cuenta** (Delete account).
3. Respondo al correo para avisar de que está hecho, y borro la conversación de mi buzón.

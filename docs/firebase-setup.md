# Configurar Firebase para GameFeed

GameFeed usa Firebase para guardar el carrito, los juegos guardados, las carpetas y los ajustes de cada persona en la nube. Mientras no completes esta guía, la app funciona igual, pero solo en el dispositivo (sin sincronización). Todo cabe en el plan gratuito (Spark).

## 1. Crear el proyecto

1. Entra en <https://console.firebase.google.com> con tu cuenta de Google.
2. Pulsa **Crear un proyecto** y ponle un nombre (por ejemplo `gamefeed`).
3. Cuando pregunte por Google Analytics, desactívalo y pulsa **Crear proyecto**.
4. No hace falta cambiar de plan: se queda en Spark (gratuito). No añadas tarjeta.

## 2. Añadir una app Web

1. En la página principal del proyecto pulsa el icono **Web** (`</>`).
2. Escribe un apodo (por ejemplo `gamefeed-mobile`). No marques Firebase Hosting.
3. Pulsa **Registrar app**. Verás un bloque de código con `const firebaseConfig = { ... }`.
4. Copia ese objeto (apiKey, authDomain, projectId, etc.). Lo usarás en el paso 6.

## 3. Activar el inicio de sesión

1. En el menú izquierdo entra en **Compilación → Authentication** y pulsa **Comenzar**.
2. En la pestaña **Sign-in method** activa el proveedor **Anónimo** y guarda.
3. Activa también **Correo electrónico/contraseña** (solo la primera opción, no el enlace por correo) y guarda.

## 4. Crear la base de datos

1. Entra en **Compilación → Firestore Database** y pulsa **Crear base de datos**.
2. Si te deja elegir, usa una ubicación europea: `eur3 (Europe)` o `europe-west`. Después no se puede cambiar. Si aparece ya fijada (por ejemplo `nam5`, Estados Unidos), acéptala: la app funciona igual y solo añade unos milisegundos a la sincronización del carrito, que ocurre en segundo plano.
3. Elige el modo producción y pulsa **Habilitar**.

## 5. Publicar las reglas de seguridad

1. En Firestore entra en la pestaña **Reglas**.
2. Borra lo que haya y pega el contenido completo del archivo `firebase/firestore.rules` de este repositorio.
3. Pulsa **Publicar**.

Estas reglas permiten que cada persona lea y escriba solo sus propios datos (`users/{uid}`, su carrito `users/{uid}/cart`, sus juegos guardados `users/{uid}/saved` y sus carpetas `users/{uid}/folders`) y validan los tipos básicos de lo que se guarda.

Además hay colecciones para lo social:

- `usernames/{nombre}`: la reserva de un nombre de usuario (guarda el `uid` de su dueño).
- `profiles/{uid}`: el perfil público, de momento solo el nombre.
- `users/{uid}/likes/{appid}`: los juegos a los que has dado like (solo los lees tú).
- `likeCounts/{appid}`: cuántos likes tiene cada juego. Es público, también sin sesión, porque la ingesta lo lee para copiarlo al catálogo.

- `games/{appid}/comments`: los comentarios de cada juego, con sus respuestas dentro. Es público.
- `commentCounts/{appid}`: cuántos comentarios tiene cada juego. También es público, por lo mismo que `likeCounts`.
- `users/{uid}/commentLikes` y `users/{uid}/commentSeq`: los comentarios que te gustan y un documento de control por juego. Solo los lees tú.

Cualquiera puede leer `likeCounts` y consultar un nombre o un perfil concreto, pero nadie puede listar todos los usuarios. Los comentarios se piden en páginas de 50 como mucho. Solo las cuentas con el correo verificado pueden reservar un nombre o dar like. Un like y su contador se escriben juntos, así que nadie puede sumar o restar más de 1 por juego. Con los comentarios pasa igual: cada contador sube o baja 1 junto al documento que lo justifica.

## Cuando cambian las reglas

Cada vez que `firebase/firestore.rules` cambia (por ejemplo, al añadir guardados, likes, comentarios o el chat), hay que volver a publicarlo: copia el archivo entero en Firestore → Reglas → Publicar. Si no, Firestore rechaza los datos nuevos y no se sincronizan.

## Exigir el correo verificado

Las reglas solo dejan reservar un nombre, dar like, comentar o chatear a las cuentas con el correo verificado: sin verificarlo, la cuenta se queda como anónima. Después de actualizar el repositorio hago dos cosas en la consola:

1. Vuelvo a publicar `firebase/firestore.rules`: Firestore → Reglas → pegar el archivo entero → Publicar.
2. En **Authentication → Templates → Email address verification** elijo el idioma de la plantilla (**Template language**), para que el correo de verificación llegue en el idioma de la app.

## Nombrar a quien modera

Las denuncias solo las lee una cuenta que esté en la colección `moderators`. Nadie puede añadirse desde la app: se hace a mano en la consola.

1. En Authentication → Usuarios busco mi correo y copio el «UID de usuario».
2. En Firestore → Datos pulso «Iniciar colección» y pongo `moderators` como ID de la colección.
3. En «ID del documento» pego el UID. Firebase pide un campo: pongo `activo`, tipo `boolean`, valor `true` (la app solo mira que el documento exista).
4. Guardo, cierro la app del todo y la abro otra vez. En Ajustes aparece «Denuncias».

Para inhabilitar a alguien: Authentication → Usuarios → busco el identificador que sale en la denuncia → menú de los tres puntos → «Inhabilitar cuenta». Puede tardar hasta una hora en notarse, lo que dura su sesión ya abierta.

## Crear el índice de comentarios

Los comentarios se ordenan por likes y por fecha, y Firestore necesita un índice compuesto para esa consulta. Sin él, la hoja de comentarios da error al abrirse.

1. En Firestore entra en **Índices → Compuesto** y pulsa **Agregar índice**.
2. Colección: `comments`. Ámbito de la consulta: **Colección**.
3. Campos: `likes` descendente y `createdAt` descendente.
4. Pulsa **Crear** y espera a que el estado pase a «Habilitado» (tarda un par de minutos).

Si prefieres no hacerlo a mano: el primer error de índice que sale en la consola de desarrollo de la app trae un enlace que lo crea con un clic.

El mismo índice está en `firebase/firestore.indexes.json`, por si despliegas con la CLI de Firebase.

## Crear el índice del chat

La bandeja del chat pide «las conversaciones donde estoy, de la más reciente a la más antigua», y esa consulta también necesita un índice. Sin él, la bandeja da error al abrirse. Los nombres son los de la consola en inglés:

1. En Firestore entra en **Indexes** y pulsa **Create index**.
2. Elige **Structured index**.
3. Collection ID: `chats`. Query scope: **Collection**.
4. Campos: `members` con **Array contains** y `lastAt` con **Descending**.
5. Pulsa **Create** y espera a que el estado pase a «Enabled».

También está en `firebase/firestore.indexes.json`.

El chat usa estas colecciones: `chats/{id}` (una por conversación), `chats/{id}/messages` (los mensajes) y `users/{uid}/blocks` (a quién has bloqueado). No hay que crearlas a mano: aparecen con el primer mensaje.

## Probar las reglas

Las reglas tienen tests que corren contra el emulador de Firestore, en local y sin tocar el proyecto real. Necesito Node y Java 21 o superior. La primera vez el emulador se descarga solo.

```sh
cd firebase
npm ci
npm test
```

`npm test` arranca el emulador con `firebase/firestore.rules`, lanza los tests de `firebase/test/` y lo apaga al terminar. Si cambio las reglas, los paso antes de copiarlas en la consola.

## 6. Pegar la configuración en la app

Abre `mobile/src/firebase/config.ts` y sustituye solo los valores `REPLACE_...` por los del objeto que copiaste en el paso 2. No borres `export` ni la última línea (`isFirebaseConfigured`): sin ellas la app cree que Firebase no está configurado y no deja registrarse. Ejemplo:

```ts
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: 'gamefeed-xxxxx.firebaseapp.com',
  projectId: 'gamefeed-xxxxx',
  storageBucket: 'gamefeed-xxxxx.firebasestorage.app',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abcdef',
};
```

En cuanto la `apiKey` ya no empiece por `REPLACE`, la app activa la sincronización. Reinicia con `npx expo start`.

## Nota sobre la apiKey

La `apiKey` de una app Web de Firebase no es secreta: solo identifica tu proyecto y es normal que vaya dentro de la app. La seguridad de tus datos la dan las reglas de Firestore del paso 5, no esa clave.

## 7. Apuntar la ingesta a tu proyecto

La ingesta lee los contadores de likes de tu proyecto. Abre `.github/workflows/ingest.yml` y cambia `FIREBASE_PROJECT_ID` y `FIREBASE_WEB_API_KEY` por el `projectId` y la `apiKey` del objeto que copiaste en el paso 2. Si los dejas como están, el catálogo se llena con los likes de otro proyecto.

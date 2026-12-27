# Configurar Firebase para GameFeed

GameFeed usa Firebase para guardar el carrito, los juegos guardados, las carpetas y los ajustes de cada persona en la nube, y para los nombres, likes, comentarios y chat. Mientras no completes esta guía, la app funciona igual, pero solo en el dispositivo (sin sincronización). Todo cabe en el plan gratuito (Spark).

La consola sale en el idioma de tu cuenta de Google: pongo los nombres en español y, entre paréntesis, en inglés.

## 1. Crear el proyecto

1. Entra en <https://console.firebase.google.com> con tu cuenta de Google.
2. Pulsa **Crear un proyecto** (Create a project) y ponle un nombre (por ejemplo `gamefeed`).
3. Cuando pregunte por Google Analytics, desactívalo y pulsa **Crear proyecto** (Create project).
4. No hace falta cambiar de plan: se queda en Spark (gratuito). No añadas tarjeta.

## 2. Añadir una app Web

1. En la página principal del proyecto pulsa el icono **Web** (`</>`).
2. Escribe un apodo (por ejemplo `gamefeed-mobile`). No marques Firebase Hosting.
3. Pulsa **Registrar app** (Register app). Verás un bloque de código con `const firebaseConfig = { ... }`.
4. Copia ese objeto (apiKey, authDomain, projectId, etc.). Lo usarás en el paso 8.

## 3. Activar el inicio de sesión

1. En el menú izquierdo entra en **Compilación → Authentication** (Build → Authentication) y pulsa **Comenzar** (Get started).
2. En la pestaña **Sign-in method** activa el proveedor **Anónimo** (Anonymous) y guarda.
3. Activa también **Correo electrónico/contraseña** (Email/Password; solo la primera opción, no el enlace por correo) y guarda.
4. En la pestaña **Plantillas** (Templates) → **Email address verification** elige el idioma (Template language), para que el correo de verificación llegue en el idioma de la app.

## 4. Crear la base de datos

1. Entra en **Compilación → Firestore Database** (Build → Firestore Database) y pulsa **Crear base de datos** (Create database).
2. Si te deja elegir, usa una ubicación europea: `eur3 (Europe)` o `europe-west`. Después no se puede cambiar. Si aparece ya fijada (por ejemplo `nam5`, Estados Unidos), acéptala: la app funciona igual y solo añade unos milisegundos a la sincronización del carrito, que ocurre en segundo plano.
3. Elige el modo producción (production mode) y pulsa **Habilitar** (Enable).

## 5. Publicar las reglas de seguridad

1. En Firestore entra en la pestaña **Reglas** (Rules).
2. Borra lo que haya y pega el contenido completo del archivo `firebase/firestore.rules` de este repositorio.
3. Pulsa **Publicar** (Publish).

Estas reglas permiten que cada persona lea y escriba solo sus propios datos (`users/{uid}`, su carrito `users/{uid}/cart`, sus juegos guardados `users/{uid}/saved` y sus carpetas `users/{uid}/folders`) y validan los tipos básicos de lo que se guarda.

Además hay colecciones para lo social:

- `usernames/{nombre}`: la reserva de un nombre de usuario (guarda el `uid` de su dueño).
- `profiles/{uid}`: el perfil público, de momento solo el nombre.
- `users/{uid}/likes/{appid}`: los juegos a los que has dado like (solo los lees tú).
- `likeCounts/{appid}`: cuántos likes tiene cada juego. Es público, también sin sesión, porque la ingesta lo lee para copiarlo al catálogo.
- `games/{appid}/comments`: los comentarios de cada juego, con sus respuestas dentro. Es público.
- `commentCounts/{appid}`: cuántos comentarios tiene cada juego. También es público, por lo mismo que `likeCounts`.
- `users/{uid}/commentLikes` y `users/{uid}/commentSeq`: los comentarios que te gustan y un documento de control por juego. Solo los lees tú.
- `chats/{id}` y `chats/{id}/messages`: una conversación y sus mensajes. Solo las leen sus dos miembros.
- `users/{uid}/blocks`: a quién has bloqueado.
- `reports`: las denuncias. Solo las lee quien modera.

No hay que crear ninguna a mano: aparecen con el primer dato.

Cualquiera puede leer `likeCounts` y consultar un nombre o un perfil concreto, pero nadie puede listar todos los usuarios. Los comentarios se piden en páginas de 50 como mucho. Solo las cuentas con el correo verificado pueden reservar un nombre, dar like, comentar o chatear; sin verificarlo, la cuenta se queda como anónima. Un like y su contador se escriben juntos, así que nadie puede sumar o restar más de 1 por juego. Con los comentarios pasa igual: cada contador sube o baja 1 junto al documento que lo justifica.

Algunas cosas solo se pueden borrar al eliminar la cuenta: los mensajes propios y el nombre de los comentarios. Las reglas lo permiten cuando la cuenta ya no tiene perfil, que es lo primero que borra la app.

## 6. Crear los índices

Firestore necesita un índice para cada una de estas tres consultas. Sin los dos primeros, la hoja de comentarios y la bandeja del chat dan error al abrirse. Sin el tercero, no se puede eliminar una cuenta (la app avisa y no borra nada).

1. En Firestore entra en **Índices** (Indexes) y pulsa **Crear índice** (Create index). Si pregunta el tipo, elige **Structured index**.
2. Crea el de los comentarios:
   - Colección (Collection ID): `comments`. Ámbito de la consulta (Query scope): **Colección** (Collection).
   - Campos: `likes` descendente (Descending) y `createdAt` descendente.
3. Crea el del chat:
   - Colección: `chats`. Ámbito de la consulta: **Colección**.
   - Campos: `members` con **Array contains** y `lastAt` descendente.
4. Crea el de las respuestas de una persona. Es de un solo campo, así que va en otra pestaña:
   - En **Índices** entra en la pestaña **Automático** (Automatic; en algunas versiones de la consola, «Single field») y pulsa **Añadir exención** (Add exemption). Si no aparece, está en la [consola de Google Cloud](https://console.cloud.google.com/firestore/databases): elige la base de datos y luego **Indexes → Automatic**.
   - ID de la colección: `replies`. Ruta del campo (Field path): `uid`. Si pide el ámbito (Query scope), marca **Grupo de colecciones** (Collection group).
   - Activa **Ascendente** (Ascending) para el grupo de colecciones, deja lo demás como está y guarda (Save exemption).
5. Espera a que los tres pasen a «Habilitado» (Enabled). Tarda un par de minutos.

Si prefieres no hacerlo a mano: el primer error de índice que sale en la consola de desarrollo de la app trae un enlace que lo crea con un clic. Los tres están también en `firebase/firestore.indexes.json`, por si despliegas con la CLI de Firebase.

## 7. Nombrar a quien modera

Las denuncias solo las lee una cuenta que esté en la colección `moderators`. Nadie puede añadirse desde la app: se hace a mano en la consola.

1. En **Authentication → Usuarios** (Users) busco mi correo y copio el «UID de usuario» (User UID).
2. En **Firestore → Datos** (Data) pulso «Iniciar colección» (Start collection) y pongo `moderators` como ID de la colección.
3. En «ID del documento» (Document ID) pego el UID. Firebase pide un campo: pongo `activo`, tipo `boolean`, valor `true` (la app solo mira que el documento exista).
4. Guardo, cierro la app del todo y la abro otra vez. En Ajustes aparece «Denuncias».

Para inhabilitar a alguien: Authentication → Usuarios → busco el identificador que sale en la denuncia → menú de los tres puntos → «Inhabilitar cuenta» (Disable account). Puede tardar hasta una hora en notarse, lo que dura su sesión ya abierta.

## 8. Pegar la configuración en la app

Abre `mobile/src/firebase/config.ts` y sustituye los valores de `firebaseConfig`, que son los de mi proyecto, por los del objeto que copiaste en el paso 2. No borres `export` ni la última línea (`isFirebaseConfigured`): sin ellas la app cree que Firebase no está configurado y no deja registrarse. Ejemplo:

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

Reinicia con `npx expo start`. Si quieres la app sin nube, pon una `apiKey` que empiece por `REPLACE`: entonces todo se guarda solo en el dispositivo.

La `apiKey` de una app Web de Firebase no es secreta: solo identifica tu proyecto y es normal que vaya dentro de la app. La seguridad de tus datos la dan las reglas de Firestore del paso 5, no esa clave.

## 9. Apuntar la ingesta a tu proyecto

La ingesta lee los contadores de likes y de comentarios de tu proyecto. Abre `.github/workflows/ingest.yml` y cambia `FIREBASE_PROJECT_ID` y `FIREBASE_WEB_API_KEY` por el `projectId` y la `apiKey` del objeto que copiaste en el paso 2. Si los dejas como están, el catálogo se llena con los contadores de otro proyecto.

## Cuando cambian las reglas

Cada vez que `firebase/firestore.rules` cambia (por ejemplo, al añadir guardados, likes, comentarios o el chat), hay que volver a publicarlo: copia el archivo entero en **Firestore → Reglas → Publicar** (Rules → Publish). Si no, Firestore rechaza los datos nuevos y no se sincronizan.

## Probar las reglas

Las reglas tienen tests que corren contra el emulador de Firestore, en local y sin tocar el proyecto real. Necesito Node y Java 21 o superior. La primera vez el emulador se descarga solo.

```sh
cd firebase
npm ci
npm test
```

`npm test` arranca el emulador con `firebase/firestore.rules`, lanza los tests de `firebase/test/` y lo apaga al terminar. Si cambio las reglas, los paso antes de copiarlas en la consola.

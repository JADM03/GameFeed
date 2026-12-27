# Notas de diseño

Aquí apunto cómo funciona cada parte de GameFeed y por qué la hice así. No es una especificación completa: es lo que me gustaría que supiera alguien que abra el código por primera vez (o yo mismo dentro de unos meses).

## Punto de partida

Quería una app que se sintiera como un feed de vídeo comercial y que sirviera para descubrir juegos nuevos, no solo los grandes lanzamientos. Me puse tres condiciones desde el principio:

- **Coste 0.** Todo en planes gratuitos y sin tarjeta.
- **No tocar nunca la sesión de Steam del usuario.** Ni cookies, ni credenciales, ni pulsar botones por él. Si algún día se la enseño a Valve, esto tiene que estar limpio.
- **Que la demo siga funcionando meses después** sin que yo tenga que mantener un servidor.

Probé tres planteamientos:

- **Expo + Firebase + catálogo estático en GitHub Pages** (el elegido). Firebase solo guarda datos del usuario; el catálogo lo genera un workflow cada 6 horas.
- **Expo + Supabase.** SQL habría venido bien para el historial de precios, pero el plan gratuito pausa el proyecto tras una semana sin uso, y una demo que se apaga sola no me sirve.
- **Sin servidor, consultando Steam desde el móvil.** Lo más rápido de montar, pero choca con los límites de peticiones de Steam y no permite avisos con la app cerrada.

Uso el SDK de JavaScript de Firebase y no `@react-native-firebase` porque la app tiene que funcionar en Expo Go (no tengo Mac, así que en iPhone pruebo con Expo Go).

## Ingesta (`ingest/`)

- Recorre las búsquedas públicas de la tienda de Steam por grupos: nuevos (1.000), en oferta (1.000), próximos (400) y populares (3.000, alternando más vendidos y mejor valorados). Un juego puede estar en varios grupos. Tope total: 5.000.
- Las fichas se piden con `appdetails`, espaciadas para no pasarse del límite de Steam, y se guardan en caché 7 días. Cada pasada dedica como mucho 60 minutos a fichas; lo que no da tiempo se pide en la siguiente, y si una ficha no se puede renovar se reutiliza la vieja.
- Fuera los juegos sin tráiler y los que tienen los descriptores de contenido sexual de Steam (ids 3 y 4). Los que solo tienen restricción por violencia sí entran.
- Las etiquetas de la comunidad salen de `IStoreBrowseService/GetItems`, en lotes de 50. Si un lote falla, se salta ese lote y nada más.
- **Reseñas de verdad.** En esa misma petición vienen el número de reseñas, el porcentaje de positivas y la compatibilidad con Steam Deck. Al principio usaba el recuento de `appdetails`, pero falta en muchos juegos, sobre todo gratuitos: los tomaba por juegos sin reseñas y los descartaba. Así se quedaban fuera más de 500, desde indies muy bien valorados hasta Marvel Rivals. Ahora ese recuento solo se usa si la petición falla.
- Los precios van por región (13 regiones) en archivos separados, porque el catálogo es el mismo para todos y los precios no. La primera pasada del día los refresca todos; las demás, solo ofertas, nuevos y juegos sin precio. Si una pasada va justa de tiempo, refresca solo una parte para no pasarse del límite de GitHub y perderlo todo.
- El código que convierte una ficha de Steam en un juego del catálogo está en `shared/`, porque la app lo usa también para los juegos que encuentra en la búsqueda en vivo.
- **Juegos eróticos.** Los descriptores de Steam no bastan: varios juegos eróticos no los llevan. También miro las etiquetas de la comunidad, pero la gente vota «Hentai» en broma en juegos como Cookie Clicker o Hello Kitty Island Adventure. Por eso solo cuenta si está entre las ocho más votadas, o en cualquier puesto si el juego lleva también «Sexual Content» y «Nudity» y una de las dos está entre las tres primeras. No es perfecto: puede escaparse alguno o caer uno que no debería.
- Lo último que se escribe es `public/version.json`, con la fecha del catálogo y de cada archivo de precios. La app lo mira al arrancar y solo descarga lo que haya cambiado: el catálogo comprimido pesa algo menos de 1 MB y se publica unas pocas veces al día. No uso el `ETag` de GitHub Pages porque a menudo devuelve el archivo entero aunque no haya cambiado.

## Feed

- Lista vertical con FlashList y `expo-video`. Se precarga el siguiente vídeo y se liberan los lejanos para no disparar la memoria.
- **Gestos:** un toque pausa (al principio silenciaba, pero en la práctica pausar era lo que quería), doble toque da like (si ya lo tiene, lo mantiene y sale la animación; el carrito tiene su propio botón), mantener pulsado un borde lo pone a 2x mientras sostienes y mantener el centro abre un menú con las velocidades, «Pantalla completa» y «No me interesa». La barra de tiempo se arrastra para saltar. El zoom con dos dedos llega a 3x y esconde la interfaz; al volver a 1x reaparece.
- **Pantalla completa** con el reproductor nativo en horizontal, desde el menú de mantener pulsado o girando el móvil. Girar solo la abre si el tráiler está sonando, sin menú, hoja ni aviso abiertos y sin zoom; en Android la app va bloqueada en vertical y solo se desbloquea en esos momentos, así que respeta el bloqueo de rotación del sistema. Al salir vuelve a vertical aunque siga sujetando el móvil de lado, y no se reabre hasta que el sistema informa de vertical, cambia el tráiler o algo desactiva el giro (pausa, menú, hoja). Con el bloqueo de rotación activado hay que usar la ✕.
- **Giro en iPhone.** Allí la app nunca gira: se queda en vertical. Al girar, iOS rotaba toda la interfaz antes de avisarme, así que se veía la app en horizontal con zoom y la pantalla completa a veces no llegaba a abrirse. Ahora leo el acelerómetro (`expo-sensors`): si el móvil está de lado medio segundo mientras suena un tráiler, abro la misma pantalla completa que el botón del menú, con las mismas condiciones de antes. Al salir con el móvil aún de lado no se reabre hasta que el sensor lo lee vertical, aunque pause o abra el menú; si paso a otro tráiler con el móvil de lado, vuelve a abrirse. iOS no deja leer el bloqueo de rotación, así que añadí en Ajustes «Girar para pantalla completa» (activado por defecto): apagado, no se abre al girar en ninguna plataforma. Se guarda solo en el móvil, no en Firebase.

## Ficha del juego

- Al abrirla pido a Steam (`appdetails`, en el idioma y la región de la app) la descripción corta, hasta 6 capturas en una fila horizontal, el desarrollador y el editor («Desarrollador: X · Editor: Y») y el precio. Mientras carga salen rectángulos grises. Si Steam no responde, no hay error: la ficha se queda como antes.
- Si el catálogo no trae precio y Steam sí, uso el de Steam; mientras Steam carga, la línea del precio va vacía para no enseñar algo que luego cambie.
- Un juego de pago sin precio muestra «No disponible en tu región» en todos los sitios donde sale el precio (feed, ficha, carrito, búsqueda, carpetas de guardados y página de la tienda), nunca mientras aún se espera un precio en vivo.
- Un juego que no está en el catálogo (enviado por chat o guardado desde la búsqueda) abre la misma ficha con lo que dice Steam en ese momento. Si Steam no responde, se puede reintentar o abrir su página; si es para adultos, solo pone «No disponible».

- Bajo el precio sale la compatibilidad con Steam Deck (verificado, jugable o no compatible) y, junto al número de reseñas, el porcentaje de positivas. Si Steam no ha valorado el juego, no sale nada.
- **Lista de deseados.** Un juego que aún no ha salido no se puede comprar, así que en lugar del carrito lleva una estrella que abre su página de Steam. Steam no ofrece forma de añadirlo desde fuera ni de saber si lo hiciste, y por eso el botón no cambia nunca.
- Los géneros se guardan siempre en inglés, como los da Steam, y solo se traducen al enseñarlos. El buscador acepta los dos nombres.

## Personalización

Todo pasa en el móvil; no hay recomendación en servidor.

- **Arranque en frío:** mezcla de 40 % nuevos, 40 % ofertas y 20 % próximos.
- **Señales:** ver un tráiler casi entero o repetirlo suma; saltarlo en menos de 2 segundos resta; añadir al carrito, guardar o marcar «Me interesa» suma mucho. Cada señal mueve un peso por género.
- **Exploración:** un 20 % de cada tanda se reserva para juegos fuera de tus gustos, con preferencia por los nuevos, y hay una cuota para indies recién salidos que aún no tienen reseñas.
- **Populares:** los juegos que solo son populares ocupan como mucho el 20 % de cada tanda de «Para ti». Si no hubiera suficientes de lo demás para llenar la tanda, se permiten más; prefiero eso a un feed que se queda corto.
- **«Descubrir»** es el mismo feed pero ordenado al revés: primero géneros que nunca has tocado, luego los que te gustan poco y al final los que rechazaste. «No me interesa» oculta el juego para siempre y baja el peso de sus géneros.
- **Joyas ocultas:** juegos ya publicados, con entre 50 y 2.000 reseñas y al menos un 90 % positivas. Son lo que más me interesa enseñar, porque un superventas ya se descubre solo. Tienen su categoría y 3 de cada 20 sitios en «Para ti», empezando por las más cercanas a tus gustos. Sin esa reserva casi desaparecían en cuanto la app aprendía algo: en mis pruebas bajaban del 15 % al 1-6 %.
- **Elegir géneros la primera vez.** De 1 a 3, o «Ahora no». Cada uno cuenta como un «me gusta» y se salta el arranque en frío, que ignora los gustos; dar solo los pesos no cambiaba nada. Con Carreras, Deportes y Casual, los juegos de esos géneros pasan del 37 % al 85 % de «Para ti». Quien ya usaba la app no ve la pregunta; está en Ajustes. El feed espera a leer el perfil para que la primera tanda ya siga la respuesta. Todo se queda en el móvil.
- **Ocultar un juego no mueve el feed.** Lo que ocultas en una pestaña solo desaparece de la otra si aún no habías llegado a él. Quitar uno que ya habías pasado cambiaba el juego que estabas viendo, así que esos se quedan hasta que se vuelve a crear la lista.

## Búsqueda

- Al escribir salen primero las categorías y los juegos del catálogo, al instante. Debajo, en «En Steam», los resultados de la tienda en cuanto llegan (con 300 ms de espera desde la última tecla). Las respuestas viejas se descartan y no se repiten juegos que ya están en el catálogo.
- La búsqueda en vivo solo enseña un resultado si puede confirmar que no es contenido adulto. Si Steam no responde, la búsqueda sigue funcionando con el catálogo.
- **Feed de búsqueda:** al tocar un resultado empieza por ese juego y sigue con juegos parecidos; al pulsar «Buscar» salen primero los que coinciden y luego los parecidos. Lo que ves ahí también cuenta para «Para ti».
- **Juegos parecidos:** se comparan etiquetas, y las primeras (las más votadas) pesan más. Si un juego tiene pocas etiquetas, se completan con sus géneros. Se mezcla un poco el orden para que no salgan siempre los mismos.
- Las etiquetas y géneros de los juegos de la tienda se piden siempre en inglés, aunque la app esté en español, para que coincidan con las del catálogo. Los precios sí van en la región del usuario.
- Un juego de la tienda que no está en el catálogo carga su tráiler en el momento. Si no tiene tráiler, se ve su imagen y un botón «Ver en Steam». Si resulta ser para adultos, desaparece sin mostrar nada.

## Carrito y «Añadir todo»

- El carrito se guarda primero en el móvil y se sincroniza con Firestore cuando hay red. En cada juego se apunta el precio al añadirlo, para poder avisar más adelante si baja.
- **Preguntar antes de leer.** Leer la colección entera en cada sincronización gastaba una lectura por juego. Ahora la app pide primero a Firestore cuántos documentos hay y la suma de sus fechas (1 lectura por cada 1.000 documentos). Si coincide con lo último que sabía, solo sube lo suyo; si no, o si no hay respuesta, lee todo y mezcla. Los guardados, las carpetas y los «me gusta» hacen lo mismo. No filtro por fecha de modificación porque la pone cada móvil: un cambio hecho sin conexión llegaría con una fecha antigua y los demás no lo verían.
- Al cerrar sesión se suben antes los cambios pendientes del carrito y de guardados (5 segundos como mucho), porque después se vacían en el móvil. Si no se puede, la app pregunta en vez de perderlos.
- Steam no tiene ningún enlace que meta varios juegos en su carrito. Así que «Añadir todo» avisa primero de que voy a la tienda oficial de Steam y, al continuar, abre esa tienda en un navegador dentro de la app, con una barra «Juego 2 de 5 · Siguiente». Tú inicias sesión en Steam si hace falta y pulsas su botón de añadir; la app solo navega entre páginas públicas.
- La integración está detrás de una interfaz (`StoreCartProvider`), para que si algún día existiera una API oficial bastara con cambiar esa pieza.

## Guardados

- «Guardar» guarda al instante en «Todos los guardados» y ofrece elegir carpeta. Un juego puede estar en varias carpetas.
- «Me interesa» es una carpeta de sistema: no se puede borrar ni renombrar, solo vaciar.
- En Firestore, un documento por juego guardado y otro por carpeta, con la misma lógica de sincronización que el carrito (gana el cambio más reciente de cada documento).
- Al abrir un juego de una carpeta, se pasa al siguiente deslizando en horizontal, como en Fotos.

## Cuenta, región e idioma

- Al abrir la app se crea una cuenta anónima; registrarse con correo es opcional y conserva lo mismo (se enlaza la cuenta anónima).
- Al registrarme se envía un correo de verificación. Hasta que lo confirmo, la cuenta cuenta como anónima para likes, comentarios, nombre de usuario, perfil y chat (y las reglas de Firestore lo exigen también). En Ajustes puedo reenviar el correo o pulsar «Ya lo he verificado», y la app lo vuelve a comprobar sola al volver a primer plano. El nombre de usuario que elegí al registrarme se queda guardado en el móvil y se reserva al verificar.
- La región y el idioma salen del móvil la primera vez y se pueden cambiar en Ajustes. Al iniciar sesión se leen los que tengas guardados en la cuenta.
- La app necesita conexión: sin red aparece la pantalla «Sin conexión» encima de todo y reintenta sola. Por dentro sigue usando la caché, para arrancar rápido y no perder cambios por un corte breve.
- El catálogo se guarda en el móvil como archivo y no en AsyncStorage, porque con 5.000 juegos pesa unos 4,5 MB y en Android AsyncStorage no admite tanto por entrada.

## Social

Están el nombre de usuario, los likes, Compartir, los comentarios y el chat. Solo las cuentas con el correo verificado escriben; las anónimas y las que aún no lo han verificado solo leen.

- **Nombre de usuario único.** Cada nombre es un documento propio (`usernames/{nombre}`) y las reglas no dejan crear uno que ya existe, aunque dos personas lo intenten a la vez. Descarté comprobar antes de guardar: dos registros simultáneos podían quedarse con el mismo. Son 3 a 20 caracteres (`a-z`, `0-9`, `_`) y la app los pasa a minúsculas antes de enviarlos. Cada cuenta tiene una sola reserva: crear o borrar el nombre exige cambiar `profiles/{uid}` en la misma operación.
- **Likes.** Cada like es un documento del usuario (`users/{uid}/likes/{appid}`) y, en la misma operación, el contador público del juego (`likeCounts/{appid}`) sube o baja 1. Las reglas atan las dos cosas en los dos sentidos: no se puede dar like sin sumar ni quitarlo sin restar, y el contador no baja de 0. Así nadie aporta más de 1 por juego.
- **El número sale del catálogo.** La ingesta lee `likeCounts` en cada pasada (cada 6 h) con la API REST de Firestore y copia `likes` en cada juego. Desplazarse por el feed no lee Firestore. Para no depender de una clave de servicio (que podría borrar la base de datos) usé la clave web de la app. No es secreta: ya va dentro de la app, y por eso está en claro en `ingest.yml`. Tu propio like se suma al instante en el móvil. Para no contarlo dos veces, comparo su fecha con el momento en que se leyeron los contadores (`likesAt` en el catálogo), y si lo quitas guardo cuándo, para restarlo mientras el catálogo todavía lo cuente y dejar de hacerlo en cuanto llegue uno más nuevo. Un catálogo sin `likesAt` no leyó ningún contador, así que ahí sumo siempre tu like. Si una pasada no puede leerlos, reutiliza los números del catálogo anterior y también su `likesAt`.
- **El corazón es optimista.** Si pulsas dos veces seguidas gana el último toque y solo se garantiza el estado final: un segundo toque mientras la primera escritura sigue en curso puede provocar una segunda escritura. Si el servidor lo rechaza, vuelve atrás y avisa. Con una cuenta anónima o sin verificar sale un aviso con un botón a Ajustes («Regístrate…» o «Verifica tu correo…»).
- **Empujón en «Para ti».** Dar like cuenta como señal fuerte, igual que el carrito, y quitarlo no resta. Además los juegos con muchos likes suben algo en el feed de todos, con una curva logarítmica y un tope, para que nunca pesen más que tus gustos.
- **Compartir** abre una hoja propia. Con cuenta, arriba salen tus 5 conversaciones más recientes para mandar el juego con un toque, y «Buscar…» para elegir a otra persona. Debajo está «Más opciones», el menú del sistema con el nombre del juego y su enlace de Steam, que funciona también sin cuenta.
- **Comentarios.** Cada juego tiene su hilo en `games/{appid}/comments`, con las respuestas (a un solo nivel) en una subcolección. Se ordenan por likes y, a igualdad, por fecha; las respuestas, de más antigua a más nueva. Leer es público; comentar, responder y dar like a un comentario exige cuenta con el correo verificado. El texto tiene de 1 a 500 caracteres tras quitar espacios, y lo mismo comprueban las reglas.
- **El documento de control.** Cada contador (`commentCounts/{appid}`, las `replies` de un comentario, los `likes`) solo se mueve ±1 junto al documento que lo justifica, como con los likes de tráiler. El problema es que las reglas no pueden buscar un comentario nuevo cuyo id no conocen, y sin eso cualquiera podía inflar los contadores. Por eso hay un documento por persona y juego (`users/{uid}/commentSeq/{appid}`) con cuántos ha escrito y cuál fue el último. El id de cada comentario sale de ahí (`{uid}_{n}`), así que las reglas pueden nombrar el documento que justifica cada contador. Descarté guardar todo el hilo en un solo documento: tiene tope de 1 MB y dos escrituras a la vez se pisan.
- **Diez segundos entre comentarios.** Es la forma barata de que una sola cuenta no se gaste las escrituras gratuitas. Lo comprueban las reglas con la hora del servidor guardada en el documento de control; la app solo avisa de que espere. Ese aviso solo sabe de lo que publico en esta sesión: si vuelvo a publicar antes de 10 s desde otro dispositivo o tras reabrir la app, el servidor lo rechaza y la app muestra el error genérico de no haber podido publicar.
- **Borrar siempre es suave.** El comentario queda con `deleted: true` y sin texto, y el contador baja 1. Si tenía respuestas, se ve «Comentario eliminado» y las respuestas se quedan. Si no, desaparece. Nunca se borra el documento: así las respuestas no se quedan huérfanas.
- **El nombre se queda.** Cada comentario guarda el nombre de su autor al escribirlo. Si luego lo cambia, los antiguos conservan el anterior: las reglas no dejan que otros los editen y reescribirlos todos costaría muchas escrituras.
- **El número del 💬 sale del catálogo.** La ingesta copia `commentCounts` en cada juego igual que `likeCounts`; un catálogo antiguo sin el campo cuenta como 0. Deslizar el feed no lee Firestore. Al abrir la hoja de un juego, su número se actualiza en vivo (el resto sigue con el del catálogo).
- **Coste.** Comentar son 3 escrituras (comentario, contador y documento de control), responder 4 (suma el comentario padre) y dar like a un comentario 2. Abrir la hoja cuesta unas 21 lecturas (el contador y 20 comentarios) y cada «Ver respuestas», hasta 20. Publicar cuenta para «Para ti» como señal fuerte, una vez por juego y sesión; dar like a un comentario no cuenta.
- **Chat uno a uno.** Cualquier cuenta con el correo verificado puede escribir a otra por su `@nombre`. Cada conversación es un documento, `chats/{uidMenor_uidMayor}`, con los dos identificadores ordenados: entre dos personas solo puede existir una, y las reglas saben quién participa con solo mirar el id, incluso antes de que exista. El documento guarda la vista previa (último mensaje, de quién y cuándo) y, por persona, hasta dónde ha leído. Los mensajes van en `chats/{id}/messages`. Descarté guardar una copia de la bandeja para cada persona: cada mensaje costaba una escritura más y las dos copias podían quedar descuadradas.
- **Ids fijos para no duplicar.** Igual que con los comentarios, cada mensaje tiene un id que sale de un contador por persona (`{uid}_{n}`). Enviar es una sola operación con el mensaje y la conversación, y las reglas atan las dos cosas: la vista previa tiene que corresponder a un mensaje que existe de verdad. Si un envío falla, «Reintentar» vuelve a leer el contador: si el mensaje ya había llegado, se marca como enviado; si no, se envía con el número siguiente. Nunca sale dos veces.
- **Un segundo entre mensajes.** Lo comprueban las reglas con la hora del servidor guardada en la conversación, como los 10 s de los comentarios. Los mensajes no se editan, y solo se borran al eliminar la cuenta.
- **Bloquear corta en los dos sentidos.** El bloqueo es un documento mío (`users/{uid}/blocks/{otro}`) y las reglas lo miran antes de aceptar un mensaje en cualquiera de las dos direcciones. Quien está bloqueado no puede leer mis bloqueos, así que solo ve «No se pudo enviar el mensaje», igual que con cualquier otro fallo. Nadie desaparece de la búsqueda.
- **Los nombres salen del perfil.** La conversación no guarda nombres: la app lee `profiles/{uid}` y lo recuerda durante la sesión. Guardarlos dentro era arriesgado, porque si alguien cambia de nombre otra cuenta puede quedarse con el antiguo.
- **En directo solo con la app abierta.** Mientras está en primer plano, la app escucha tus 30 conversaciones más recientes (para el punto verde de no leídos) y los 30 últimos mensajes de la conversación abierta. Al pasar a segundo plano deja de escuchar y al volver retoma sin duplicar mensajes. Los no leídos salen de comparar el último mensaje con hasta dónde leíste, sin contadores aparte, y marcar como leído se hace como mucho una vez cada 5 s. Todavía no hay notificaciones.
- **Juegos en el chat.** Un juego enviado es un mensaje más, con su nombre, su imagen y una tarjeta que abre la ficha. Cuenta para «Para ti» como compartir (señal fuerte, igual que un like), una vez por juego y sesión. La imagen solo puede venir de los servidores de Steam: si se aceptara cualquier dirección, quien envía el mensaje podría ver la IP de quien lo abre.
- **Coste.** Enviar un mensaje es 1 lectura y 2 escrituras (más una lectura del contador la primera vez por conversación y sesión). Abrir una conversación son unas 31 lecturas, y mientras la app está abierta cada cambio en tus conversaciones es 1 lectura. Deslizar el feed no gasta nada.
- **Denunciar.** Cada comentario ajeno tiene un botón «⋯» con «Denunciar» y «Bloquear»; en el chat se mantiene pulsado el mensaje. Se elige un motivo de cinco, sin texto libre. Cada denuncia es un documento, `reports/{objetivo}__{uid}`: el id fijo impide denunciar dos veces lo mismo, y las reglas comprueban que el autor y el texto copiados son los reales, así que nadie puede inventarse una denuncia. Lo denunciado deja de verse en mi móvil al momento. De los comentarios de alguien a quien he bloqueado tampoco se ve ninguno.
- **Tres denuncias pliegan, no borran.** Con tres personas distintas, el comentario se ve como «Comentario denunciado · Ver» para todos. Nunca se borra solo: si bastara con denunciar, tres cuentas podrían callar a cualquiera.
- **Quien modera.** Es una cuenta con un documento en `moderators/{uid}`, que solo se crea a mano en la consola de Firebase. Le aparece «Denuncias» en Ajustes, con las 50 últimas agrupadas por comentario o mensaje. Un comentario se borra o se marca como correcto (y ya no se vuelve a plegar); un mensaje solo se descarta. De un chat se ve el mensaje denunciado y nada más de la conversación. Para echar a alguien hay que inhabilitar su cuenta en Firebase Authentication con el identificador que sale en la denuncia.
- **Palabras ofensivas.** La app tapa con «••••» insultos de odio y acoso en comentarios, mensajes y nombres. Solo al pintarlos: lo guardado no cambia, y se puede quitar en Ajustes. Busca palabras enteras (también con acentos, números por letras o letras repetidas), por eso «computadora» no se toca, y deja fuera los tacos corrientes y las palabras con otro significado normal. Un nombre de usuario nuevo con una de esas palabras no se acepta; eso lo comprueba la app, no las reglas.
- **Eliminar la cuenta.** Lo hace el propio móvil, sin servidor: Firebase Functions obliga a dar una tarjeta, y una tarea en GitHub necesitaría una clave con acceso a toda la base de datos. La app pide la contraseña, mira todo lo que hay antes de tocar nada y borra primero el perfil y el nombre. Las reglas solo dejan borrar mensajes y quitar el nombre de los comentarios a una cuenta sin perfil, así que en el día a día siguen siendo permanentes. Cada paso se puede repetir: si se corta la conexión, la app lo recuerda y sigue al volver a abrirla. Mientras borra, el resto de la app se comporta como si no hubiera sesión, para no volver a subir el carrito.
- **Lo que queda.** «Comentario eliminado» donde había comentarios, y los mensajes de la otra persona, que ve «Cuenta eliminada» y no puede escribir. Si otro móvil tiene la misma cuenta abierta en ese momento, su sesión puede tardar hasta una hora en cerrarse.
- El chat de Steam no se puede integrar: no hay forma pública de leerlo ni de escribir en él.

## Versión para Android

- **Compilada en GitHub Actions.** Descarté EAS Build (los servidores de Expo) por el cupo mensual gratuito y la cuenta extra, y compilar en mi PC porque Android Studio en Windows es una instalación pesada y la clave quedaría en un solo ordenador. Como el repositorio es público, Actions es gratis y repite lo que ya hago con el catálogo: al subir una etiqueta `v1.2.3`, `android.yml` pasa los tests, genera el proyecto, compila y publica el APK en Releases. Con el botón «Run workflow» sale un APK de prueba que se guarda 7 días, sin release.
- **La carpeta `android/` no se guarda.** Se genera en cada compilación con `npx expo prebuild` a partir de `app.json`, que sigue siendo la única configuración. Así Expo Go sigue igual y no hay dos sitios que mantener a la vez.
- **La firma.** Un plugin propio (`mobile/plugins/withReleaseSigning.js`) añade al proyecto generado la firma con mi clave, que llega por variables de entorno desde los secretos del repositorio. Si falta, la compilación se para: nunca sale un APK firmado con la clave de depuración. La clave es lo único que no se puede perder: Android solo instala una versión nueva encima de la anterior si está firmada con la misma, así que sin ella habría que desinstalar la app para actualizar. Cómo crearla y guardarla está en [android-release.md](android-release.md).
- **El número de versión interno** (`versionCode`) son los minutos transcurridos desde el 1 de enero de 2026 al compilar. Descarté el contador de ejecuciones de GitHub porque vuelve a 1 si el flujo se renombra, y entonces un APK nuevo no podría instalarse encima. La versión visible sigue siendo `expo.version`, y la etiqueta tiene que coincidir con ella o el flujo falla antes de compilar.
- Un solo APK para todas las arquitecturas, con mínimo Android 7. Lo pruebo en un Android 10.

## Accesibilidad y errores

- **Lectores de pantalla.** iOS lee un elemento pulsable como una sola pieza y no deja entrar en lo que contiene. Por eso ni la página del feed ni el fondo de los menús son elementos: el tráiler es un botón aparte (pausa, velocidad y pantalla completa) y cada botón se alcanza por separado. Solo se lee la página que está en pantalla.
- **Si falla una pantalla**, sale un aviso con «Reintentar» e «Ir al inicio» y el resto de la app sigue funcionando. Si falla la app entera, el aviso usa el idioma del móvil, porque los ajustes pueden ser justo lo que ha fallado.

## Pendiente

- Avisos de bajada de precio (solo Android: en iPhone haría falta la cuenta de pago de Apple).
- Reproducción en web (los tráilers son HLS y hay que integrar hls.js).
- Comprobar en Android que la página de pago de Steam carga bien dentro del navegador integrado.
- Versión para iPhone (TestFlight): necesita la cuenta de desarrollador de Apple, que es de pago.
- Avisar a quien modera cuando llega una denuncia: ahora hay que abrir la pantalla para verlas.
- Notificaciones de mensajes nuevos con la app cerrada: el plan gratuito de Firebase no tiene funciones de servidor que las envíen.
- Un juego guardado que ya no está en el catálogo no tiene corazón (sí tiene Compartir).
- Los likes hechos desde otro dispositivo, o con el reloj del móvil mal puesto, pueden salir con ±1 de diferencia hasta el siguiente catálogo.

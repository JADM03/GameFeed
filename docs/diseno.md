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
- Los precios van por región (13 regiones) en archivos separados, porque el catálogo es el mismo para todos y los precios no. La primera pasada del día los refresca todos; las demás, solo ofertas, nuevos y juegos sin precio. Si una pasada va justa de tiempo, refresca solo una parte para no pasarse del límite de GitHub y perderlo todo.
- El código que convierte una ficha de Steam en un juego del catálogo está en `shared/`, porque la app lo usa también para los juegos que encuentra en la búsqueda en vivo.

## Feed

- Lista vertical con FlashList y `expo-video`. Se precarga el siguiente vídeo y se liberan los lejanos para no disparar la memoria.
- **Gestos:** un toque pausa (al principio silenciaba, pero en la práctica pausar era lo que quería), doble toque añade al carrito, mantener pulsado un borde lo pone a 2x mientras sostienes, mantener el centro abre el menú de velocidad y «No me interesa». La barra de tiempo se arrastra para saltar. El zoom con dos dedos llega a 3x y esconde la interfaz; al volver a 1x reaparece.
- **Pantalla completa** con el reproductor nativo en horizontal. Al girar el móvil a vertical se sale sola; con el bloqueo de rotación activado hay que usar la ✕.

## Personalización

Todo pasa en el móvil; no hay recomendación en servidor.

- **Arranque en frío:** mezcla de 40 % nuevos, 40 % ofertas y 20 % próximos.
- **Señales:** ver un tráiler casi entero o repetirlo suma; saltarlo en menos de 2 segundos resta; añadir al carrito, guardar o marcar «Me interesa» suma mucho. Cada señal mueve un peso por género.
- **Exploración:** un 20 % de cada tanda se reserva para juegos fuera de tus gustos, con preferencia por los nuevos, y hay una cuota para indies recién salidos que aún no tienen reseñas.
- **Populares:** los juegos que solo son populares ocupan como mucho el 20 % de cada tanda de «Para ti». Si no hubiera suficientes de lo demás para llenar la tanda, se permiten más; prefiero eso a un feed que se queda corto.
- **«Descubrir»** es el mismo feed pero ordenado al revés: primero géneros que nunca has tocado, luego los que te gustan poco y al final los que rechazaste. «No me interesa» oculta el juego para siempre y baja el peso de sus géneros.

## Búsqueda

- Al escribir salen primero las categorías y los juegos del catálogo, al instante. Debajo, en «En Steam», los resultados de la tienda en cuanto llegan (con 300 ms de espera desde la última tecla). Las respuestas viejas se descartan y no se repiten juegos que ya están en el catálogo.
- La búsqueda en vivo solo enseña un resultado si puede confirmar que no es contenido adulto. Si Steam no responde, la búsqueda sigue funcionando con el catálogo.
- **Feed de búsqueda:** al tocar un resultado empieza por ese juego y sigue con juegos parecidos; al pulsar «Buscar» salen primero los que coinciden y luego los parecidos. Lo que ves ahí también cuenta para «Para ti».
- **Juegos parecidos:** se comparan etiquetas, y las primeras (las más votadas) pesan más. Si un juego tiene pocas etiquetas, se completan con sus géneros. Se mezcla un poco el orden para que no salgan siempre los mismos.
- Las etiquetas y géneros de los juegos de la tienda se piden siempre en inglés, aunque la app esté en español, para que coincidan con las del catálogo. Los precios sí van en la región del usuario.
- Un juego de la tienda que no está en el catálogo carga su tráiler en el momento. Si no tiene tráiler, se ve su imagen y un botón «Ver en Steam». Si resulta ser para adultos, desaparece sin mostrar nada.

## Carrito y «Llevar a Steam»

- El carrito se guarda primero en el móvil y se sincroniza con Firestore cuando hay red. En cada juego se apunta el precio al añadirlo, para poder avisar más adelante si baja.
- Steam no tiene ningún enlace que meta varios juegos en su carrito. Así que «Llevar a Steam» abre la tienda oficial en un navegador dentro de la app, con una barra «Juego 2 de 5 · Siguiente». Tú inicias sesión en Steam si hace falta y pulsas su botón de añadir; la app solo navega entre páginas públicas.
- La integración está detrás de una interfaz (`StoreCartProvider`), para que si algún día existiera una API oficial bastara con cambiar esa pieza.

## Guardados

- «Guardar» guarda al instante en «Todos los guardados» y ofrece elegir carpeta. Un juego puede estar en varias carpetas.
- «Me interesa» es una carpeta de sistema: no se puede borrar ni renombrar, solo vaciar.
- En Firestore, un documento por juego guardado y otro por carpeta, con la misma lógica de sincronización que el carrito (gana el cambio más reciente de cada documento).
- Al abrir un juego de una carpeta, se pasa al siguiente deslizando en horizontal, como en Fotos.

## Cuenta, región e idioma

- Al abrir la app se crea una cuenta anónima; registrarse con correo es opcional y conserva lo mismo (se enlaza la cuenta anónima).
- La región y el idioma salen del móvil la primera vez y se pueden cambiar en Ajustes. Al iniciar sesión se leen los que tengas guardados en la cuenta.
- La app necesita conexión: sin red aparece la pantalla «Sin conexión» encima de todo y reintenta sola. Por dentro sigue usando la caché, para arrancar rápido y no perder cambios por un corte breve.
- El catálogo se guarda en el móvil como archivo y no en AsyncStorage, porque con 5.000 juegos pesa unos 4,5 MB y en Android AsyncStorage no admite tanto por entrada.

## Social (en curso)

Lo siguiente es una capa social. Solo las cuentas registradas podrán dar like, comentar y chatear; las anónimas solo leen.

- **Nombre de usuario único.** Cada nombre es un documento propio en Firestore (`usernames/{nombre}`), y las reglas impiden que dos personas reserven el mismo. Cada cuenta tiene exactamente uno.
- **Likes en los tráileres.** Cada like es un documento del usuario, y en la misma operación se suma 1 al contador del juego. Las reglas solo dejan que el like y el contador cambien juntos, así que nadie puede aportar más de 1 por juego.
- **El número que ves sale del catálogo**, no de Firestore: la ingesta copia los contadores cada 6 horas y tu propio like se suma al instante en tu móvil. Así desplazarse por el feed sigue sin gastar lecturas. A cambio, los likes de los demás tardan hasta 6 horas en verse.
- Los juegos con muchos likes suben un poco en «Para ti» de todos, pero sin pasar por delante de tus propios gustos.
- **Compartir** usa el menú del sistema con el enlace de Steam del juego.
- Después vendrán los comentarios (con respuestas y likes) y un chat entre usuarios de GameFeed. El chat de Steam no se puede integrar: Steam no ofrece ninguna forma pública de leerlo ni de escribir en él.

## Pendiente

- Avisos de bajada de precio (solo Android: en iPhone haría falta la cuenta de pago de Apple).
- Reproducción en web (los tráilers son HLS y hay que integrar hls.js).
- Comprobar en Android que la página de pago de Steam carga bien dentro del navegador integrado.
- Versión instalable: APK en GitHub Releases y, si se puede, TestFlight.

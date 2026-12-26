<img src="mobile/assets/icon.png" alt="" width="96">

# GameFeed

[English](README.md) · **Español**

**Una app tipo TikTok, pero solo de tráilers de Steam.** Deslizas, ves un juego nuevo y, si te gusta, lo guardas o lo metes en un carrito para comprarlo en Steam.

<p align="center"><img src="docs/demo.webp" alt="Deslizar entre tráilers, escribir un comentario, dar like a un juego, añadirlo al carrito y abrir el carrito" width="300"></p>

## Por qué

En Steam hay muchísimos juegos, pero para descubrir uno casi siempre tengo que entrar a buscarlo. Quería lo contrario: que los juegos vinieran a mí, en vídeo y en segundos, y que comprarlos siguiera pasando en la tienda oficial. La hice como proyecto de portfolio de desarrollo móvil, y la idea de fondo es enseñársela algún día a Valve como propuesta.

Tres decisiones que la definen:

- **El feed no necesita servidor.** Es un archivo estático que GitHub Actions genera cada 6 horas, y el orden se calcula en el propio móvil.
- **Cuesta 0.** GitHub y el plan gratuito de Firebase bastan, porque la app pregunta si algo ha cambiado antes de volver a leerlo.
- **Más de 1.300 tests** entre la app, las reglas de Firestore y el catálogo, y pasan en cada subida.

Hecha con React Native, Expo, TypeScript y Firebase.

## Qué hace

- **Feed de tráilers a pantalla completa.** Un toque pausa, doble toque da like, mantener pulsado un lado lo pone a 2x y el centro abre un menú con la velocidad, «Pantalla completa» y «No me interesa». Hay barra de tiempo, zoom con dos dedos (al ampliar desaparece la interfaz) y, si giro el móvil a horizontal mientras el tráiler suena, se abre la pantalla completa (en Android respeta el bloqueo de rotación; en iPhone lo detecta el acelerómetro y se puede desactivar en Ajustes con «Girar para pantalla completa»). El carrito tiene su propio botón.
- **Ficha del juego.** Al abrirla pido a Steam la descripción, hasta 6 capturas, el desarrollador y el editor, y el precio de mi región. Mientras carga salen rectángulos grises y, si Steam no responde, la ficha se queda como estaba. Si un juego de pago no tiene precio, pone «No disponible en tu región».
- **«Para ti» y «Descubrir».** La primera vez eliges tus géneros y «Para ti» empieza por ahí; luego se ordena según lo que ves. «Descubrir» va a propósito por géneros que no sueles ver.
- **Joyas ocultas.** Juegos muy bien valorados que ha jugado poca gente. Tienen su propia categoría y un sitio reservado en «Para ti», para que no salgan solo los superventas.
- **Lista de deseados y Steam Deck.** Los juegos que aún no han salido te llevan a su página de Steam para añadirlos a deseados, y la ficha dice si el juego funciona en Steam Deck.
- **Búsqueda.** Busca en el catálogo y, a la vez, en la tienda de Steam. Al tocar un resultado se abre un feed con ese juego y otros parecidos (por etiquetas de la comunidad).
- **Guardados y carpetas.** Para apartar juegos sin comprarlos, organizados en carpetas.
- **Carrito y «Añadir todo».** Steam no tiene una API pública para rellenar su carrito, así que «Añadir todo» te avisa de que vas a la tienda oficial y, si continúas, te lleva juego por juego dentro de un navegador integrado. La app nunca toca tu sesión de Steam. Cada juego también tiene su botón «Abrir en Steam».
- **Perfil, likes y Compartir.** Las cuentas con el correo verificado eligen un nombre de usuario único. Cada tráiler tiene un corazón con el número de likes de todos, y un botón para compartir el juego con su enlace de Steam. Los likes empujan un poco «Para ti», sin pasar por encima de tus gustos.
- **Comentarios.** Cada juego tiene su hilo, con respuestas y likes en cada comentario. Se leen sin cuenta; para escribir hace falta una con el correo verificado.
- **Chat.** Conversaciones uno a uno entre cuentas con el correo verificado, buscando a la otra persona por su `@nombre`, con punto de no leídos y opción de bloquear. Desde «Compartir» se manda un juego a alguien de tus conversaciones.
- **Denuncias y moderación.** Los comentarios y mensajes se pueden denunciar. Con tres denuncias un comentario queda plegado hasta que alguien lo revisa desde la propia app. Los insultos de odio salen tapados, y se puede cambiar en Ajustes.
- **Verificar el correo.** Al registrarme me llega un correo de verificación. Hasta que lo confirmo, la cuenta funciona como una anónima: no puedo dar like, comentar ni chatear, y la app me lo dice con un botón a Ajustes.
- **Región e idioma.** Precios en 13 regiones y la app en inglés y español.

## Cómo está montado

```
Steam (endpoints públicos de la tienda)
        │
GitHub Actions, cada 6 h  ──►  catálogo y precios en JSON  ──►  GitHub Pages
                                                                   │
App Expo  ◄────────────────────────────────────────────────────────┘
 ├─ descarga el catálogo y lo guarda en el móvil
 ├─ ordena el feed en el propio móvil
 ├─ reproduce los tráilers desde el CDN de Steam
 └─ Firebase: cuenta (anónima o con correo), carrito, guardados, nombres, likes y comentarios
```

Algunas decisiones que creo que vale la pena explicar:

- **El feed no lee de Firestore.** El catálogo es un JSON estático en GitHub Pages; Firestore solo guarda lo tuyo (carrito, guardados). Así el plan gratuito aguanta y desplazarse por el feed no cuesta nada.
- **La personalización vive en el móvil.** Cada vídeo visto entero, repetido o saltado mueve unos pesos por género. Una parte del feed siempre se reserva para cosas fuera de tus gustos, para no encerrarte en lo de siempre.
- **Nada de juegos eróticos.** La ingesta descarta los juegos con los descriptores de contenido sexual de Steam y los que la comunidad etiqueta así, y la búsqueda en vivo hace la misma comprobación antes de enseñar un resultado.
- **Descarté leer Steam directamente desde el móvil** para todo: choca con sus límites de peticiones. La búsqueda en vivo es la excepción, porque es una consulta puntual.
- **El APK se compila solo.** Al subir una etiqueta de versión, un flujo de GitHub Actions (`android.yml`) pasa los tests, genera el proyecto Android, lo firma con mi clave y publica el APK en Releases.

Las notas de diseño más detalladas están en [docs/diseno.md](docs/diseno.md).

## El catálogo

La ingesta (`ingest/`) recorre las búsquedas de la tienda de Steam y junta hasta 5.000 juegos: nuevos, en oferta, próximos y populares (más vendidos y mejor valorados). De cada juego guarda su ficha, su tráiler y sus etiquetas de la comunidad, y publica:

- `https://jadm03.github.io/GameFeed/public/catalog.json`
- `https://jadm03.github.io/GameFeed/public/prices/<región>.json` (por ejemplo `es.json`)
- `https://jadm03.github.io/GameFeed/public/version.json` (fechas de los archivos anteriores)

Detalles prácticos:

- Steam limita las peticiones, así que cada pasada pide fichas durante un máximo de 60 minutos y deja el resto para la siguiente. Un catálogo nuevo tarda uno o dos días en llenarse.
- Los precios se actualizan todos una vez al día; en las demás pasadas solo las ofertas y los juegos nuevos.
- El workflow programado ejecuta la rama `main`, así que los cambios de la ingesta solo cuentan una vez fusionados ahí.
- Si algún día Steam empezara a pedir clave para las etiquetas, se puede crear una gratuita en https://steamcommunity.com/dev/apikey y guardarla en GitHub como secreto `STEAM_API_KEY` (Settings → Secrets and variables → Actions). Ahora mismo no hace falta.

Para ejecutarla en local, desde `ingest/`: `npx tsx src/main.ts --data <carpeta> [--limit N]`.

## Instalar en Android

1. En la página de [Releases](https://github.com/JADM03/GameFeed/releases) descarga el último `GameFeed-x.y.z.apk` desde el móvil. Chrome puede avisar de que el archivo puede ser dañino: elige «Descargar de todos modos». Hace falta Android 7 o superior.
2. Ábrelo. Android pedirá permiso para instalar apps desconocidas a la app desde la que lo abres (Chrome o el gestor de archivos): concédelo solo para esa app.
3. Si Play Protect avisa de que no conoce la app, pulsa «Más detalles» → «Instalar de todos modos». Sale porque la app no viene de Google Play.
4. Para actualizar, instala el APK nuevo encima: se conservan la sesión y los datos.

El carrito abre la tienda de Steam en un navegador integrado que depende de «Android System WebView». Si esa parte se ve mal, actualízalo desde Google Play.

En iPhone no hay versión instalable: haría falta la cuenta de desarrollador de Apple, que es de pago. Ahí la app se prueba con Expo Go.

## Probarla

Hace falta Node.js 22.

```powershell
git clone https://github.com/JADM03/GameFeed.git
cd GameFeed/mobile
npm ci
npx expo start --tunnel
```

Escanea el QR con Expo Go (Android o iPhone). Con `--tunnel` funciona aunque el móvil esté en otra red; si estáis en la misma Wi-Fi, sin `--tunnel` va más rápido. Algunas redes Wi-Fi bloquean el CDN de Steam: si los tráilers no cargan, prueba con datos móviles.

En web la app arranca, pero los tráilers todavía no se reproducen (son HLS y falta integrar un reproductor para navegador).

Para usar tu propio Firebase, sigue [docs/firebase-setup.md](docs/firebase-setup.md).

## Tests

- App: `cd mobile && npx jest` y `npx tsc --noEmit`
- Ingesta: `cd ingest && npm test`
- Reglas de Firestore: `cd firebase && npm test` (necesita Java 21)

## Lo siguiente

- Avisos de bajada de precio.

## Aviso legal

GameFeed es un proyecto independiente, sin afiliación, patrocinio ni aprobación de Valve Corporation. Steam y el logotipo de Steam son marcas comerciales o marcas registradas de Valve Corporation en EE. UU. y otros países. Los tráilers, las imágenes y los nombres de los juegos pertenecen a sus respectivos dueños.

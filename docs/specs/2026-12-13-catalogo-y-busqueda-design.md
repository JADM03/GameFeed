# Paquete 2 — Catálogo de 5.000 juegos y búsqueda en vivo

**Estado:** IMPLEMENTADO (2026-12-13)
**Rama:** `app-catalog`, que sale de `app-playback`.

## 1. Intención

GameFeed no debe parecer limitado: cualquier juego que se le ocurra al usuario tiene que poder encontrarse, y buscar tiene que ser otra forma de descubrir juegos. El catálogo pasa de unos 1.500 a 5.000 juegos. La búsqueda consulta también la tienda de Steam en vivo y abre un feed de tráileres con lo buscado y juegos parecidos. Lo que el usuario ve en ese feed enseña al algoritmo de «Para ti», igual que el feed de categoría.

## 2. Objetivos

1. El catálogo publicado tiene hasta **5.000 juegos**. Los grupos actuales (nuevos, ofertas, próximos) se mantienen, y se añade un grupo **«populares»**: los más vendidos y los mejor valorados de Steam con muchas reseñas.
2. Cada juego del catálogo lleva sus **etiquetas de la comunidad** de Steam (roguelike, soulslike, metroidvania…), que se usan para encontrar juegos parecidos.
3. **Búsqueda en vivo.** Al escribir, primero salen las categorías y los juegos del catálogo, al instante. En cuanto responde el buscador de Steam, se añaden debajo los juegos de la tienda que no están en el catálogo.
4. **Feed de búsqueda**, una pantalla aparte con «←», tráileres verticales y los mismos gestos que el resto de feeds:
   - **A. Tocar un juego de los resultados:** el feed empieza con ese juego y sigue con juegos parecidos por etiquetas.
   - **B. Pulsar «Buscar» en el teclado con un texto:** el feed muestra primero los juegos cuyo nombre coincide (catálogo y tienda) y después juegos parecidos a ellos.
5. Un juego que **no está en el catálogo** se ve en el feed con su tráiler, que el móvil pide a Steam al acercarse a él. Si no tiene tráiler, se muestran su imagen, su nombre, su precio y «Ver en Steam». Se puede guardar y añadir al carrito como cualquier otro.
6. Lo que se ve en el feed de búsqueda (vídeos completos, repeticiones, saltos, guardar, doble toque, «No me interesa») cuenta para «Para ti», como en el feed de categoría.
7. Sin respuesta de Steam (red lenta, Steam caído o límite alcanzado), la búsqueda sigue funcionando solo con el catálogo, sin errores visibles más allá de que no aparecen resultados de la tienda.

## 3. Fuera de alcance

- Likes, comentarios, compartir y chat: son el paquete 3.
- El perfil de gustos sigue basado en géneros. Las etiquetas solo se usan para buscar parecidos, no para puntuar «Para ti».
- No se muestran las etiquetas en la interfaz ni se usan como categorías de búsqueda.
- La web no gana nada nuevo: los tráileres siguen sin reproducirse allí (pendiente de hls.js).

## 4. Lo que sería un fracaso aunque funcione

- Que abrir la app sea notablemente más lento con datos móviles por el catálogo más grande.
- Que la búsqueda muestre contenido sexual explícito que el catálogo ya excluye (descriptores de Steam 3 y 4).
- Que buscar algo deje la pantalla en blanco o en error porque Steam no responde.
- Que la ingesta deje de terminar dentro de su tiempo y el catálogo deje de actualizarse.
- Que se pierda la posición de «Para ti» al entrar y salir del feed de búsqueda.

## 5. Restricciones

- Coste 0: GitHub Actions, GitHub Pages y Firebase Spark. Sin servidores propios ni Cloud Functions.
- Firebase no cambia: el catálogo nunca pasa por Firestore. No hay que tocar las reglas.
- Todo funciona en Expo Go (SDK 58). Solo se pueden añadir librerías incluidas en Expo Go.
- La ingesta respeta los límites de Steam: peticiones espaciadas (hoy 1,6 s entre llamadas) y un trabajo de como máximo 120 min. La pasada completa debe quedar holgadamente por debajo, en torno a 100 min o menos.
- El catálogo publicado debe seguir siendo un solo archivo JSON (hoy 1,4 MB con 1.500 juegos; se esperan unos 4,5 MB).
- TypeScript estricto, tests con Jest (app) y con el runner actual (ingesta).
- Textos de la interfaz en inglés y español.

## 6. Enfoques considerados

**Etiquetas de la comunidad**
- **a) Servicio público de la tienda de Steam (`IStoreBrowseService/GetItems`) — elegido.** Es oficial y gratuito, y devuelve las etiquetas de muchos juegos por llamada (unas 100 peticiones para 5.000 juegos). Los nombres de las etiquetas salen de su lista pública (`IStoreService/GetTagList`).
- b) Leer la página de cada juego: 5.000 peticiones más y frágil ante cambios de diseño.
- c) SteamSpy: de terceros, lento a veces y sin garantías.

**Cómo guarda el móvil el catálogo**
- **a) Como archivo en el móvil (`expo-file-system`) — elegido.** El almacenamiento interno actual (AsyncStorage) admite en Android unos 2 MB por entrada y fallaría con 4,5 MB.
- b) Partir el catálogo en trozos: complica descarga y caché sin ganar nada.

**Búsqueda en vivo**
- **a) El móvil llama directamente al buscador público de Steam (`store.steampowered.com/api/storesearch`) — elegido.** Sin servidor y gratis. El límite de Steam es por dispositivo y sobra para un usuario.
- b) Servidor propio: exige el plan de pago de Firebase.

El autor eligió a, a y a.

## 7. Diseño

### 7.1 Ingesta: 5.000 juegos

- `maxCatalog` sube a **5.000**. Al pool se añade el grupo `popular` (más vendidos y mejor valorados con muchas reseñas). Los tamaños de cada grupo los decide el constructor para llegar a 5.000 tras los filtros. Hoy son nuevos 700, ofertas 600 y próximos 300.
- `GameGroup` gana `'popular'`.

### 7.1b App: categoría «Populares» y peso en «Para ti» (decisión del autor)

- Nueva categoría **«Populares»** (en inglés «Popular») en el menú de búsqueda, junto a Nuevos, Ofertas y Próximos. Es un filtro nuevo con su regla (juegos del grupo `popular`), su ruta de feed de categoría, sus textos en inglés y español y su mensaje de lista vacía.
- En **«Para ti»** los juegos que *solo* están en el grupo `popular` entran con **algo menos de peso** que los nuevos, las ofertas y los próximos. Un clásico debe aparecer de vez en cuando, más si encaja con los gustos del usuario, pero sin desplazar las novedades. El constructor decide la fórmula (un factor sobre la puntuación o una cuota por lote), con un test que compruebe que en un lote típico predominan los no populares cuando el perfil es neutro.
- En Descubrir, la búsqueda y la categoría «Populares» entran con peso normal.
- **Llenado gradual.** Con 1,6 s por ficha, los 3.500 juegos nuevos no caben en una pasada: el límite de 75 min para fichas ya hace que los que faltan esperen a la siguiente. El catálogo crecerá en dos o tres pasadas (unas 12–18 h). Es aceptable y no requiere cambios, salvo comprobar que el mínimo de seguridad (`minCatalog`) no salte durante el llenado.
- **Presupuesto de tiempo.** Los precios de 5.000 juegos en 13 regiones, en lotes de 50, son unas 1.300 llamadas (~35 min). Junto con fichas, etiquetas y fechas de fin de oferta, la pasada no debe pasar de ~100 min. Las palancas, a elección del constructor y medidas en una pasada real:
  - lotes de precios más grandes, si Steam los admite;
  - refrescar en cada pasada solo los precios de juegos en oferta, nuevos o sin precio previo, y el resto una vez al día, reutilizando los anteriores;
  - recortar la fase de fichas.
  El historial de precios (mínimos) no debe estropearse al reutilizar precios.
- **Caché de fichas.** `details-cache.json` pesa hoy 7,3 MB y crecerá a unos 25 MB en la rama `data`. Está por debajo del límite de GitHub (aviso a 50 MB, máximo 100 MB) y la rama se reescribe con un solo commit, así que es aceptable. Si se acercara a 50 MB, el constructor debe guardar solo los campos que se usan.

### 7.2 Ingesta: etiquetas

- Nuevo campo en `CatalogGame`: `tags: string[]`. Son nombres de etiqueta en inglés, como mucho 20 por juego, ordenados por peso (de más a menos votadas).
- Se piden en lotes a `IStoreBrowseService/GetItems` y se traducen de id a nombre con `GetTagList`. Se cachean como las fichas, con la misma vigencia de 7 días.
- Si el servicio falla, el juego sale sin etiquetas (`[]`) y la ingesta no se detiene.
- *Decisión del constructor (revisión previa):* si `GetItems` solo funciona con clave de la Web API de Steam, la ingesta la lee de un secreto de GitHub (`STEAM_API_KEY`). El autor tendría que crear la clave, que es gratis, y guardarla como secreto. La app nunca lleva clave: si desde el móvil no se pueden pedir etiquetas, el modo A para juegos de la tienda usa sus géneros. Si los lotes admitidos son menores de 50, se usan lotes más pequeños dentro del presupuesto de tiempo.
- Juegos con menos de 3 etiquetas: se usan sus géneros como etiquetas de reserva al calcular parecidos (en la app, no en el catálogo).

### 7.3 App: catálogo como archivo

- El catálogo descargado se guarda como archivo con `expo-file-system`, no en AsyncStorage.
- La caché antigua en AsyncStorage se migra o se ignora y se borra en el primer arranque.
- El comportamiento de arranque no cambia: se usa la caché para empezar rápido y se descarga la versión nueva en segundo plano.
- Si la descarga tarda, la pantalla de inicio no espera más de lo que espera hoy.

### 7.4 App: búsqueda en vivo

- Al escribir, tras una pausa de unos 300 ms y con al menos 2 caracteres, el móvil consulta `storesearch` con el texto, la región (`cc`) y el idioma (`l`).
- Las respuestas que llegan tarde a una consulta ya superada se descartan.
- La lista de resultados tiene tres partes: las **categorías** que coinciden; los **juegos del catálogo** que coinciden (como hoy); y los **juegos de la tienda** que no están en el catálogo, con imagen pequeña, nombre y precio de la región, debajo y con un pequeño título «En Steam».
- Solo se muestran resultados de tipo juego (`type: app`).
- **Contenido adulto.** El catálogo excluye los descriptores 3 y 4. La búsqueda en vivo no debe mostrar esos juegos. El constructor debe comprobar qué devuelve `storesearch` para juegos adultos conocidos. Si los devuelve, hay que filtrarlos antes de mostrarlos, por ejemplo pidiendo sus descriptores en lote a `GetItems`, que es una llamada por búsqueda. Mientras no se sepa si un resultado de la tienda es adulto, no se muestra.
- Sin respuesta o con error de Steam, la lista se queda con categorías y catálogo, sin mensaje de error.

### 7.5 App: feed de búsqueda

- Ruta nueva, por ejemplo `/search-feed`, con el mismo armazón que el feed de categoría: cabecera con «←», el texto buscado o el nombre del juego como título, `FeedView` con sus gestos, pausa al perder el foco y posición propia. «Para ti» no cambia.
- **Modo A (tocar un resultado):** el primer elemento es el juego tocado y siguen sus parecidos.
- **Modo B («Buscar» con texto):** primero los juegos que coinciden por nombre, del catálogo y de la tienda (como mucho 20), y después los parecidos al conjunto.
- **Parecidos:** se puntúan los juegos del catálogo por coincidencia de etiquetas con el juego o juegos de origen, ponderando más las primeras etiquetas. Se quitan los ocultados con «No me interesa», los que no son aptos en la región (`isEligible`) y los que ya están en la lista. Se mezclan un poco los de puntuación parecida para que no salgan siempre en el mismo orden. Se cargan en lotes, como el resto de feeds, y la lista termina cuando se agotan los parecidos con alguna coincidencia.
- Un juego de la tienda tocado en modo A, que no está en el catálogo, no tiene etiquetas en el catálogo: se piden sus etiquetas a `GetItems` desde el móvil. Si fallan, se usan sus géneros de la ficha de Steam.
- Las señales de vista se registran como en el feed de categoría.

### 7.6 App: juegos que no están en el catálogo

- Al acercarse a uno en el feed (elemento activo o vecino), el móvil pide su ficha a `store.steampowered.com/api/appdetails` con la región (para el precio) y siempre en inglés (para que etiquetas y géneros coincidan con el catálogo), y la convierte en un `CatalogGame` con la **misma normalización que la ingesta**. El código de normalización y el filtro de adultos se comparten entre ingesta y app (`shared/`), sin duplicarse.
- Las fichas pedidas se guardan en memoria durante la sesión.
- Su precio sale de la propia ficha (`price_overview`). Ser apto en la región sigue la misma regla que el catálogo: sin precio, solo es apto si es gratis o es un próximo lanzamiento.
- Si es adulto (descriptores 3 o 4), no se muestra y se salta.
- *Decisión del constructor (revisión previa):* si el juego tocado en el modo A resulta no apto (no se vende en la región o la ficha falla), su página se muestra igualmente con imagen, nombre, «No disponible en tu región» (o «No disponible») y «Ver en Steam», y el feed sigue con sus parecidos. En el modo B, las coincidencias de la tienda que resulten no aptas se saltan sin avisar.
- La normalización compartida admite juegos sin tráiler para el uso en vivo: el tráiler pasa a ser opcional en el tipo que usa la app para estos juegos. La ingesta sigue descartando los juegos sin tráiler, como hoy.
- Si no tiene tráiler, la página muestra imagen, nombre, precio y «Ver en Steam», como la página de juego fuera de catálogo que ya existe.
- Guardar y añadir al carrito funcionan como con cualquier juego: carrito y guardados ya guardan nombre e imagen.
- Abrir su ficha desde Guardados sigue mostrando la página de juego fuera de catálogo que ya existe, que puede usar la ficha en vivo si está disponible. Esto último queda a criterio del constructor.

## 8. Tests clave

- Ingesta:
  - el grupo `popular` entra en la mezcla;
  - las etiquetas se piden en lotes, se cachean y su fallo no rompe la pasada;
  - el tope de 5.000;
  - el presupuesto de precios (reutilización sin estropear el historial);
  - el filtro de adultos sigue aplicándose.
- Compartido: la normalización de una ficha da el mismo `CatalogGame` en ingesta y app.
- App:
  - el catálogo se guarda y se lee como archivo, y se migra la caché antigua;
  - la búsqueda en vivo espera la pausa, descarta respuestas viejas, quita duplicados del catálogo, quita adultos y sigue funcionando sin red;
  - la puntuación de parecidos ordena por etiquetas y excluye ocultos, no aptos y repetidos;
  - en el feed de búsqueda, los modos A y B ponen el orden correcto, las señales de vista se registran y «Para ti» conserva su posición;
  - un juego fuera de catálogo pide su ficha al acercarse, muestra el tráiler o la página sin tráiler, y se puede guardar y añadir al carrito.

## 9. Decisiones del autor

- 5.000 juegos en el catálogo y búsqueda en vivo en Steam.
- Lo visto en el feed de búsqueda influye en «Para ti».
- Al buscar valen las dos formas: tocar un resultado (A) y pulsar «Buscar» (B).
- Los juegos añadidos son los más vendidos y los mejor valorados con muchas reseñas.
- Habrá categoría «Populares», y en «Para ti» los populares tendrán algo menos de peso (7.1b).
- Enfoques 1a, 2a y 3a (sección 6).

## 10. A criterio del constructor

- Los tamaños de cada grupo de la ingesta y las palancas del presupuesto de tiempo (7.1).
- Cómo comprobar y filtrar adultos en la búsqueda en vivo (7.4), cumpliendo que no se muestren.
- La fórmula exacta de puntuación de parecidos y cuánto se mezcla (7.5).
- Si la página de juego fuera de catálogo en Guardados usa la ficha en vivo (7.6).
- Los nombres de rutas, archivos y componentes.

Decisiones tomadas al construir:

- Tamaños de grupo en la ingesta: nuevos 1.000, ofertas 1.000, próximos 400 y populares 3.000; tope del catálogo 5.000.
- Presupuesto de tiempo: los detalles se cortan a los 60 minutos por ejecución (o tras 10 fallos seguidos); lo pendiente espera a la siguiente.
- Etiquetas: lotes de `TAG_BATCH` = 50 juegos por llamada, caché de 7 días.
- Precios: refresco completo en la primera ejecución del día (hora UTC 0 a 6); el resto, parcial (ofertas, nuevos y sin precio).
- «Para ti»: `popularShare` = 0,2 (los solo populares ocupan como máximo el 20 % de una tanda).
- Búsqueda en vivo: 300 ms de espera, adultos (descriptores 3 y 4) nunca visibles y los resultados que Steam no confirma se descartan.

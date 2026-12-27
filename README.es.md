<img src="mobile/assets/icon.png" alt="" width="96">

# GameFeed

[![Tests](https://github.com/JADM03/GameFeed/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/JADM03/GameFeed/actions/workflows/test.yml)
[![Versión](https://img.shields.io/github/v/release/JADM03/GameFeed?label=versi%C3%B3n&color=8bc53f)](https://github.com/JADM03/GameFeed/releases/latest)
![Android 7+](https://img.shields.io/badge/Android-7%2B-3ddc84?logo=android&logoColor=white)

[English](README.md) · **Español**

**Una app tipo TikTok, pero solo de tráilers de Steam.** Deslizas, ves un juego nuevo y, si te gusta, lo guardas o lo metes en un carrito para comprarlo en Steam.

**[⬇ Descargar el APK para Android](https://github.com/JADM03/GameFeed/releases/latest)** · [cómo instalarlo](#instalar-en-android)

<p align="center"><img src="docs/demo.webp" alt="Deslizar entre tráilers, escribir un comentario, dar like a un juego, añadirlo al carrito y abrir el carrito" width="300"></p>

## Por qué

En Steam hay muchísimos juegos, pero para descubrir uno casi siempre tengo que entrar a buscarlo. Quería lo contrario: que los juegos vinieran a mí, en vídeo y en segundos, y que comprarlos siguiera pasando en la tienda oficial. La hice como proyecto de portfolio de desarrollo móvil.

Tres decisiones que la definen:

- **El feed no necesita servidor.** Es un archivo estático que GitHub Actions genera cada 6 horas, y el orden se calcula en el propio móvil.
- **Cuesta 0.** GitHub y el plan gratuito de Firebase bastan, porque la app pregunta si algo ha cambiado antes de volver a leerlo.
- **Más de 1.400 tests** entre la app, las reglas de Firestore y el catálogo, y pasan en cada subida.

Hecha con React Native, Expo, TypeScript y Firebase.

## Qué hace

- **Feed de tráilers a pantalla completa.** Un toque pausa, doble toque da like, mantener pulsado un lado lo pone a 2x y el centro abre un menú con la velocidad, la pantalla completa y «No me interesa». Hay barra de tiempo, zoom con dos dedos y, al girar el móvil, el tráiler se abre a pantalla completa.
- **«Para ti» y «Descubrir».** La primera vez eliges tus géneros y «Para ti» empieza por ahí; luego se ordena según lo que ves. «Descubrir» va a propósito por géneros que no sueles ver.
- **Joyas ocultas.** Juegos muy bien valorados que ha jugado poca gente. Tienen su propia categoría y un sitio reservado en «Para ti», para que no salgan solo los superventas.
- **Lista de deseados y Steam Deck.** Los juegos que aún no han salido te llevan a su página de Steam para añadirlos a deseados, y la ficha dice si el juego funciona en Steam Deck.
- **Ficha del juego.** Descripción, capturas, desarrollador, editor y el precio de tu región, preguntados a Steam en el momento.
- **Búsqueda.** Busca en el catálogo y en la tienda de Steam a la vez. Al tocar un resultado se abre un feed con ese juego y otros parecidos.
- **Guardados y carpetas.** Para apartar juegos sin comprarlos.
- **Carrito y «Añadir todo».** Steam no tiene una API pública para rellenar su carrito, así que la app te lleva a la tienda oficial, juego por juego, en un navegador integrado. Nunca toca tu sesión de Steam.
- **Perfil, likes, comentarios y chat.** Las cuentas con el correo verificado eligen un nombre de usuario único, dan like y comentan los juegos, y hablan uno a uno, con opción de bloquear.
- **Denuncias y moderación.** Los comentarios y mensajes se pueden denunciar; con tres denuncias un comentario queda plegado hasta que alguien lo revisa desde la propia app. Los insultos de odio salen tapados de serie.
- **Tu cuenta, tuya.** Se elimina desde Ajustes, con todos sus datos. No hay anuncios ni herramientas de seguimiento.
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
 └─ Firebase: cuenta, carrito, guardados, nombres, likes, comentarios y chat
```

Algunas decisiones que creo que vale la pena explicar:

- **El feed no lee de Firestore.** La base de datos solo guarda lo tuyo y lo social, así que desplazarse no cuesta nada.
- **La personalización vive en el móvil.** Cada tráiler visto entero, repetido o saltado mueve unos pesos por género. Una parte del feed siempre se reserva para cosas fuera de tus gustos.
- **Nada de juegos eróticos.** El catálogo deja fuera los juegos con los avisos de contenido sexual de Steam y los que la comunidad etiqueta así, y la búsqueda en vivo hace la misma comprobación. No es perfecto: las etiquetas las votan los jugadores, a veces en broma.
- **El APK se compila solo.** Al subir una etiqueta de versión, GitHub Actions pasa los tests, firma la app y la publica en Releases.

Notas más detalladas: [diseño](docs/diseno.md), [el catálogo](docs/catalogo.md), [instalar y probar](docs/instalar.md), [configurar Firebase](docs/firebase-setup.md) y [publicar versiones](docs/android-release.md).

## Instalar en Android

1. Desde el móvil, descarga el `GameFeed-x.y.z.apk` de la [última versión](https://github.com/JADM03/GameFeed/releases/latest). Hace falta Android 7 o posterior.
2. Ábrelo y permite que la app desde la que lo abres instale apps desconocidas.
3. Si Play Protect no la reconoce, pulsa «Más detalles» → «Instalar de todos modos». Sale porque no viene de Google Play.

En iPhone no hay versión instalable, porque la cuenta de desarrollador de Apple es de pago. Ahí funciona con Expo Go.

## Probarla

Hace falta Node.js 22.

```powershell
git clone https://github.com/JADM03/GameFeed.git
cd GameFeed/mobile
npm ci
npx expo start --tunnel
```

Escanea el QR con Expo Go. En web la app arranca, pero los tráilers todavía no se reproducen.

## Tests

- App: `cd mobile && npx jest` y `npx tsc --noEmit`
- Catálogo: `cd ingest && npm test`
- Reglas de Firestore: `cd firebase && npm test` (necesita Java 21)

## Lo siguiente

- Avisos de bajada de precio.

## Aviso legal

GameFeed es un proyecto independiente, sin afiliación, patrocinio ni aprobación de Valve Corporation. Steam y el logotipo de Steam son marcas comerciales o marcas registradas de Valve Corporation en EE. UU. y otros países. Los tráilers, las imágenes y los nombres de los juegos pertenecen a sus respectivos dueños.

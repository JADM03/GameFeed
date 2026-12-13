# GameFeed — Paquete 1: gestos y reproducción (diseño corto)

**Estado:** IMPLEMENTADO (2026-12-12)
**Rama:** `app-playback`, sale de `app-tweaks`.
**Contexto:** el autor propuso 11 ideas nuevas tras probar los ajustes del plan 4. Se agruparon en tres paquetes y este es el primero:
- **Paquete 1 (este):** gestos y reproducción.
- **Paquete 2:** catálogo de 5.000 juegos y búsqueda en vivo en Steam, más el feed a partir de una búsqueda.
- **Paquete 3:** comentarios con respuestas y likes, likes de tráileres que influyen en el feed, botón "Compartir" y chat entre usuarios, sin moderación por ahora.

## 1. Intención

Que ver tráileres se sienta como una app de vídeo moderna:
- acelerar manteniendo pulsado;
- un menú con más opciones;
- moverse dentro del vídeo;
- verlo en horizontal;
- ampliarlo para verlo sin nada encima.

## 2. Objetivos, no-objetivos, anti-objetivos

**Objetivos.** Ideas 4, 5, 6, 8, 9 y 10 del autor:
- menú con mantener pulsado;
- línea de tiempo;
- pantalla completa;
- 2x con mantener pulsado;
- zoom;
- ocultar el panel al ampliar.

**No-objetivos:**
- Filtro de contenido sensible: la ingesta ya excluye los descriptores de Steam 3 y 4, y el autor lo descartó.
- Que la app entera gire a horizontal.
- Zoom y menú en la ficha o en el visor de carpetas.

**Anti-objetivos:**
- Que un gesto nuevo rompa los actuales: toque = pausa, doble toque = carrito, deslizar = siguiente.
- Que arrastrar la barra o mover el vídeo ampliado cambie de juego.
- Perder el juego o el segundo al salir de pantalla completa.

## 3. Restricciones

- Expo Go y coste 0.
- Dependencias nuevas, solo con `npx expo install` y la versión del SDK (en este entorno, `EXPO_OFFLINE=1`): `react-native-gesture-handler` y `react-native-reanimated`. También `react-native-worklets`, si Reanimated la exige.
- TypeScript strict y Jest.
- Todos los textos en `src/i18n/strings.ts`.

## 4. Enfoques

- **Gestos con `react-native-gesture-handler` + `react-native-reanimated` — elegido.** Es la única forma fiable de combinar pellizco, arrastre y pulsación larga con el desplazamiento de la lista. Funcionan en Expo Go.
- **`PanResponder` de React Native — descartado.** Los toques múltiples pelean con el desplazamiento de FlashList y no hay animación en el hilo nativo.
- **Pantalla completa con el reproductor nativo de `expo-video` — elegido por el autor,** en lugar de girar la app entera.

## 5. Diseño

### 5.1 Velocidad
- **Velocidad global de sesión:** 0,5x, 1x, 1,25x, 1,5x o 2x. Por defecto 1x. No se guarda al cerrar la app.
- **Dónde se aplica:** a todos los tráileres, también en la ficha y en el visor de carpetas.

### 5.2 Mantener pulsado (feed: "Para ti", Descubrir y categorías)
- **En los bordes** (franja izquierda o derecha, un 20 % del ancho cada una): reproduce a **2x** mientras se mantiene el dedo, con un indicador "2x ▸▸" arriba. Al soltar vuelve a la velocidad de sesión.
- **En el centro**, se abre un menú con:
  - **Velocidad:** las cinco opciones, con la actual marcada.
  - **"No me interesa":** oculta el juego, señal `notInterested` (−2) y pasa al siguiente con la animación, igual que en Descubrir.
  - **"Cancelar".**
- **Mientras dura la pulsación** no hay pausa ni carrito. El toque y el doble toque siguen como hasta ahora.

### 5.3 Línea de tiempo
- **Forma:** una barra fina abajo, con el progreso del tráiler activo.
- **Al tocarla o arrastrarla:** se ensancha, muestra "0:42 / 1:30" y el feed no se desliza. Al soltar, el vídeo salta a ese punto.
- **Dónde está:** en el feed, en la ficha y en el visor.

### 5.4 Pantalla completa
- **Botón ⛶** junto al de sonido. Abre el reproductor nativo de pantalla completa de `expo-video`, que permite girar el móvil a horizontal. La app sigue en vertical. Al volver a poner el móvil en vertical se sale de la pantalla completa (también con la ✕ de los controles, que aparecen al tocar el vídeo).
- **Al salir** se sigue en el mismo tráiler y en el mismo segundo.
- **Dónde está:** en el feed, en la ficha y en el visor.

### 5.5 Zoom (solo en el feed)
- **Ampliar con los dedos:** el vídeo se amplía hasta 3x y **se oculta todo el panel**: nombre, precio, botones laterales y barra.
- **Con el vídeo ampliado:** se puede mover con un dedo y el feed no cambia de juego.
- **Al reducir hasta 1x:** el panel vuelve y el deslizamiento entre juegos funciona otra vez.
- **Al pasar a otro juego** el zoom se reinicia.

### 5.6 Textos nuevos (en/es)
- "Velocidad" / "Speed".
- "Normal" para 1x.
- "Pantalla completa" / "Full screen".
- El formato de tiempo "m:ss".
- Se reutilizan "No me interesa" y "Cancelar".

## 6. Tests clave
- **Pulsación larga:** en un borde da 2x y al soltar vuelve; en el centro abre el menú.
- **Menú:** cambiar la velocidad afecta a todos los tráileres; "No me interesa" oculta, baja el peso de los géneros y avanza.
- **Gestos actuales:** la pulsación larga no pausa ni añade al carrito, y el toque y el doble toque siguen funcionando.
- **Línea de tiempo:** arrastrar salta al punto y no desliza el feed.
- **Pantalla completa:** se abre y, al salir, el tráiler sigue en el mismo segundo.
- **Zoom:** por encima de 1x se oculta el panel y se bloquea el deslizamiento; a 1x vuelven; al cambiar de juego se reinicia.
- **Ficha y visor:** tienen línea de tiempo, pantalla completa y velocidad.

## 7. Lo que queda al constructor
- La forma visual del menú: reutilizar `ActionMenu` si encaja.
- El indicador de 2x.
- La barra.
- Cómo se simulan los gestos en Jest (mocks de gesture-handler y reanimated).
- Las opciones exactas de pantalla completa que ofrece `expo-video` en esta versión: se leen de sus tipos.

## 8. Decisiones del constructor (para revisar)
1. La velocidad dura hasta cerrar la app y no se guarda.
2. El menú y el zoom solo están en el feed; la ficha y el visor tienen barra, pantalla completa y velocidad.
3. La franja de 2x es del 20 % del ancho a cada lado.
4. Con zoom se oculta también la barra de tiempo.
5. El zoom se ancla en el centro del vídeo, no en el punto entre los dedos.
6. En "Para ti", tras responder al último juego de la lista no se muestra el estado vacío.
7. Al salir de la pantalla completa solo se recupera el segundo de entrada si el reproductor volvió cerca de 0.

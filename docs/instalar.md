# Instalar y probar GameFeed

## Instalar el APK en Android

Hace falta Android 7 o posterior.

1. Desde el móvil, descarga el `GameFeed-x.y.z.apk` de la [última versión](https://github.com/JADM03/GameFeed/releases/latest). Chrome puede avisar de que el archivo puede ser dañino: elige «Descargar de todos modos».
2. Ábrelo. Android pedirá permiso para instalar apps desconocidas a la app desde la que lo abres (Chrome o el gestor de archivos): concédelo solo para esa app.
3. Si Play Protect avisa de que no conoce la app, pulsa «Más detalles» → «Instalar de todos modos». Sale porque la app no viene de Google Play.
4. Para actualizar, instala el APK nuevo encima: se conservan la sesión y los datos.

El carrito abre la tienda de Steam en un navegador integrado que depende de «Android System WebView». Si esa parte se ve mal, actualízalo desde Google Play.

## Probarla con Expo Go (Android o iPhone)

Hace falta Node.js 22.

```powershell
git clone https://github.com/JADM03/GameFeed.git
cd GameFeed/mobile
npm ci
npx expo start --tunnel
```

Escanea el QR con Expo Go. Con `--tunnel` funciona aunque el móvil esté en otra red; si los dos están en la misma Wi-Fi, sin `--tunnel` va más rápido.

Algunas redes Wi-Fi bloquean el CDN de Steam: si los tráilers no cargan, prueba con datos móviles.

En web la app arranca, pero los tráilers todavía no se reproducen: son HLS y falta integrar un reproductor para navegador.

# Publicar el APK de Android

El APK lo compila y lo publica GitHub Actions (`.github/workflows/android.yml`). Esto es lo que tengo que hacer yo: crear la clave de firma una sola vez y, después, publicar cada versión con una etiqueta. Los comandos son para PowerShell en Windows.

## 1. Crear la clave de firma (una sola vez)

`keytool` viene con Java (el mismo Java 21 que uso para los tests de las reglas). Fuera de la carpeta del repositorio, en una carpeta que siempre existe:

```powershell
New-Item -ItemType Directory -Force $HOME\gamefeed-clave
cd $HOME\gamefeed-clave
keytool -genkeypair -v -keystore gamefeed.jks -alias gamefeed -keyalg RSA -keysize 2048 -validity 10000
```

Pide una contraseña para el almacén (la escribe dos veces), unos datos de nombre y organización (se pueden dejar en blanco con Enter) y la confirmación con `yes`. Si al final pregunta otra contraseña para la clave, Enter usa la misma.

Guardo en un sitio seguro (un gestor de contraseñas o una copia fuera del PC):
- el archivo `gamefeed.jks`;
- la contraseña;
- el alias, `gamefeed`.

Si pierdo la clave, ningún APK nuevo podrá instalarse encima del anterior: habría que desinstalar la app. Nunca va dentro del repositorio (`*.jks` y `*.keystore` están en `.gitignore`). Después puedo mover la carpeta a un sitio seguro, siempre con una copia fuera del PC.

## 2. Pasarla a texto

GitHub solo guarda texto en los secretos, así que convierto el archivo a base64 y lo copio al portapapeles:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\gamefeed-clave\gamefeed.jks")) | Set-Clipboard
```

## 3. Guardar los secretos en GitHub

En el repositorio: **Settings → Secrets and variables → Actions → New repository secret**, uno por uno:

| Name | Secret |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | lo que copió el paso 2 (pegar con Ctrl+V) |
| `ANDROID_KEYSTORE_PASSWORD` | la contraseña del almacén |
| `ANDROID_KEY_ALIAS` | `gamefeed` |
| `ANDROID_KEY_PASSWORD` | la contraseña de la clave (la misma si pulsé Enter) |

GitHub no deja volver a ver un secreto, solo reemplazarlo. Si falta un secreto o el base64 está vacío o es inválido, el flujo para antes de compilar y dice qué secreto revisar. Si la contraseña o el alias son incorrectos, falla más tarde, en el paso «Compilar», con un error que menciona el keystore: entonces reemplazo ese secreto.

## 4. Probar sin publicar

**Actions → android → Run workflow**, rama `main`. Tarda unos 15–25 minutos. Al terminar, el APK de prueba está abajo en la ejecución, en **Artifacts** (dentro de un zip). Se borra a los 7 días.

Con ese APK pruebo en el móvil:
- abrir la app;
- un tráiler a pantalla completa en horizontal;
- «Añadir todo» en el carrito;
- abrir sin conexión;
- iniciar sesión;
- enviar un mensaje.

Si la app se cierra nada más abrirla, el primer sospechoso es la reducción de código de las compilaciones release (R8), y el sitio donde mirar es el log de la ejecución.

## 5. Publicar una versión

1. Subo `expo.version` en `mobile/app.json` (por ejemplo de `1.0.0` a `1.0.1`).
2. Pongo la misma versión en `mobile/package.json` y `mobile/package-lock.json`. Este comando cambia los dos, sin crear commit ni etiqueta:

```powershell
npm version 1.0.1 --no-git-tag-version --prefix mobile
```

3. Hago commit de los tres archivos en `main`.
4. Creo la etiqueta con la misma versión y la subo:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

El flujo comprueba que la etiqueta coincide con `expo.version`, compila y crea la release **GameFeed 1.0.1** con el APK y la lista de cambios. Si la etiqueta no coincide, para sin compilar: borro la etiqueta (`git tag -d v1.0.1` y `git push origin :refs/tags/v1.0.1`), corrijo y la vuelvo a crear.

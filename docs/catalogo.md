# El catálogo

La ingesta (`ingest/`) recorre las búsquedas de la tienda de Steam y junta hasta 5.000 juegos: nuevos, en oferta, próximos y populares (más vendidos y mejor valorados). De cada juego guarda su ficha, su tráiler y sus etiquetas de la comunidad. GitHub Actions la ejecuta cada 6 horas (`.github/workflows/ingest.yml`) y publica:

- `https://jadm03.github.io/GameFeed/public/catalog.json`
- `https://jadm03.github.io/GameFeed/public/prices/<región>.json` (por ejemplo `es.json`)
- `https://jadm03.github.io/GameFeed/public/version.json` (fechas de los archivos anteriores)

## Detalles prácticos

- Steam limita las peticiones, así que cada pasada pide fichas durante un máximo de 60 minutos y deja el resto para la siguiente. Un catálogo nuevo tarda uno o dos días en llenarse.
- Los precios se actualizan todos una vez al día; en las demás pasadas solo las ofertas y los juegos nuevos.
- El workflow programado ejecuta la rama `main`, así que los cambios de la ingesta solo cuentan una vez fusionados ahí.
- Si algún día Steam empezara a pedir clave para las etiquetas, se puede crear una gratuita en <https://steamcommunity.com/dev/apikey> y guardarla en GitHub como secreto `STEAM_API_KEY` (**Settings → Secrets and variables → Actions**). Ahora mismo no hace falta.

## Ejecutarla en local

Desde `ingest/`, con Node.js 22:

```powershell
npm ci
npx tsx src/main.ts --data <carpeta> --limit 5
```

`--data` es la carpeta donde escribe el resultado. `--limit` es opcional: con un número pequeño la prueba acaba en un par de minutos.

Por qué está hecha así lo cuento en las [notas de diseño](diseno.md).

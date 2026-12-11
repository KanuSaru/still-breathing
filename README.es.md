# still-breathing

[![npm](https://img.shields.io/npm/v/still-breathing)](https://www.npmjs.com/package/still-breathing) [![tests](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml/badge.svg)](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml)

[English](README.md) · Español

¿Los enlaces de tu sitio todavía respiran?

Un pequeño verificador de enlaces para sitios personales, notas y documentación. Apúntalo a un sitio ya compilado o a una carpeta de Markdown: le pregunta a cada enlace externo si todavía responde, puede revisar que los enlaces entre tus propias páginas lleven a algún lado, te dice cuáles murieron y **dónde está cada uno**, y puede abrirte un issue en GitHub una vez al mes.

- **Sin dependencias**, nada que configurar. Node 18 o más reciente.
- **Honesto con lo que no puede saber.** Muchos sitios rechazan a los robots. Esos enlaces salen como "no se pudo saber", aparte de los que de verdad ya no existen, para que un sitio quisquilloso no dé falsas alarmas.
- **Educado.** Unos pocos enlaces a la vez, y nunca más de dos al mismo tiempo en el mismo sitio.

## Úsalo

```bash
npx still-breathing out/                 # un sitio compilado
npx still-breathing out/ --internal      # y los enlaces entre sus páginas
npx still-breathing README.md docs/      # archivos y carpetas
```

El informe sale en inglés:

```
Dead (2)
  out/notes/old-post/
    —  no such file
    in out/index.html:31
  https://example.com/an-old-page
    404  not found
    in out/notes/index.html:42, out/learn/index.html:310

Couldn't tell (1): check these by hand
  https://www.linkedin.com/in/someone
    999  the site turns robots away
    in out/index.html:88

96 links: 93 ok, 2 dead, 1 unsure.
```

Termina con código `1` cuando algo está muerto, así puede hacer fallar una compilación o activar el siguiente paso de un workflow.

## Las tres respuestas

| | Qué significa |
| --- | --- |
| **ok** | La dirección respondió, directamente o después de una redirección |
| **dead** (muerto) | `404`, `410`, o el dominio ya no existe. Para un enlace entre tus propias páginas: no hay ningún archivo ahí |
| **unsure** (no se pudo saber) | El sitio bloquea robots (`401`, `403`, `429`…), tardó demasiado o tuvo un error del servidor. Ábrelo a mano |

## Qué lee

- En **HTML** lee `href` y `src`, así que solo cuentan los enlaces reales, no las direcciones que aparecen dentro de un script.
- En **todo lo demás** (Markdown, texto, código) toma cada dirección `http(s)://` que encuentra.
- Con `--internal`, los **enlaces entre tus propias páginas** salen de `href` y `src` en las etiquetas HTML (`/notes/old-post`, `../img.png`, no de scripts ni comentarios) y de los enlaces `[texto](ruta)` y `[etiqueta]: ruta` en Markdown (no del código, ni del HTML escrito dentro del Markdown).
- Dentro de las carpetas lee `html, htm, md, mdx, markdown, txt`. Un archivo que nombras directamente siempre se lee. Se saltan `node_modules`, `.git` y las carpetas ocultas.
- Los enlaces a `localhost` quedan fuera. La misma dirección encontrada en diez lugares se revisa una sola vez y se reporta con los diez.

## Tus propias páginas

Con `--internal`, un enlace entre tus propias páginas está bien cuando su archivo está ahí, tal como lo serviría un hosting estático:

- el archivo mismo (sin contar `?consulta` ni `#parte`, y con `%20` leído como espacio)
- una carpeta con un `index.html`, para `/notes/`
- el nombre más `.html`, para `/about` servido desde `about.html`. Un enlace que termina en `/` necesita la carpeta.

Desde Markdown, una carpeta sola está bien, porque GitHub muestra lo que tiene, y también una página nombrada sin `.md`, como las enlazan VitePress y Docusaurus.

Un enlace que empieza con `/` apunta dentro de la carpeta que le diste: con `npx still-breathing out/ --internal`, `/notes/` es `out/notes/`. Para un archivo nombrado directamente es la carpeta actual; `--root` la cambia. Si tu sitio se sirve bajo una ruta, como `usuario.github.io/repo/`, dásela con `--base /repo/`. Los sitios cuyo hosting reescribe direcciones (`_redirects`, `vercel.json`) verán esos enlaces como muertos: déjalos fuera con `--ignore`.

En el informe y en el JSON, estos enlaces aparecen como el archivo al que apuntan (`out/notes/old-post/`) en lugar de una dirección, y `--ignore` se aplica tanto al enlace como está escrito como a ese archivo.

## Enlaces que se mudaron

Un enlace que redirige sigue contando como ok, pero una página muerta muchas veces redirige a la portada del sitio. `--moved` lista cada enlace que termina en otra dirección, primero los que caen en una portada. Pasar a `https`, poner o quitar `www.` o una barra final no cuenta.

## Opciones

| | |
| --- | --- |
| `--markdown` | Un informe en Markdown con tablas, para un issue o un pull request |
| `--json` | Todo en JSON |
| `--ignore <texto>` | Salta las direcciones que contienen este texto. `--ignore /patrón/` acepta una expresión regular. Se puede repetir |
| `--ext <a,b,c>` | Tipos de archivo que lee dentro de las carpetas |
| `--timeout <segundos>` | Cuánto espera cada enlace. Por defecto 15 |
| `--concurrency <n>` | Enlaces revisados a la vez. Por defecto 8 |
| `--moved` | También lista los enlaces que funcionan pero terminan en otra dirección |
| `--internal` | También revisa los enlaces entre tus propias páginas |
| `--root <carpeta>` | Con `--internal`: a dónde apunta un enlace que empieza con `/`. Por defecto: la carpeta que le diste |
| `--base <ruta>` | Con `--internal`: la ruta bajo la que se sirve el sitio, como `/repo/` |
| `--strict` | También falla cuando un enlace no se pudo revisar |
| `--local` | También revisa los enlaces a localhost |
| `--quiet` | Sin progreso mientras corre |

## Cada mes, solo

`examples/monthly-check.yml` es un workflow de GitHub Actions. Cópialo a `.github/workflows/links.yml`: el día 1 de cada mes compila tu sitio, revisa sus enlaces y abre un issue con la etiqueta `dead-links` que dice qué murió y dónde. Si ese issue sigue abierto el mes siguiente, agrega un comentario en lugar de abrir otro.

## Desde código

```js
import { collect, checkLinks, markdownReport } from "still-breathing";

const { links, internal } = collect(["out"], { ignore: ["example.com"], internal: true });
const results = await checkLinks([...links.keys()], { onResult: (r, done, total) => console.log(done, total, r.state) });
console.log(markdownReport(results, links, { moved: true }));
```

`internal` tiene los enlaces entre tus propias páginas, cada uno con `found` y dónde aparece; `internalResults(internal)` los convierte en resultados como los demás. También se exportan: `extractLinks(text, { html })`, `extractInternalLinks(text, { html })`, `checkLink(url)`, `movedLinks(results)`, `textReport`, `jsonReport` y `summarize`.

## Licencia

MIT, Erick Donado.

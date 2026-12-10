# still-breathing

[![npm](https://img.shields.io/npm/v/still-breathing)](https://www.npmjs.com/package/still-breathing) [![tests](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml/badge.svg)](https://github.com/KanuSaru/still-breathing/actions/workflows/tests.yml)

[English](README.md) · Español

¿Los enlaces de tu sitio todavía respiran?

Un pequeño verificador de enlaces para sitios personales, notas y documentación. Apúntalo a un sitio ya compilado o a una carpeta de Markdown: le pregunta a cada enlace externo si todavía responde, te dice cuáles murieron y **dónde está cada uno**, y puede abrirte un issue en GitHub una vez al mes.

- **Sin dependencias**, nada que configurar. Node 18 o más reciente.
- **Honesto con lo que no puede saber.** Muchos sitios rechazan a los robots. Esos enlaces salen como "no se pudo saber", aparte de los que de verdad ya no existen, para que un sitio quisquilloso no dé falsas alarmas.
- **Educado.** Unos pocos enlaces a la vez, y nunca más de dos al mismo tiempo en el mismo sitio.

## Úsalo

```bash
npx still-breathing out/                 # un sitio compilado
npx still-breathing README.md docs/      # archivos y carpetas
```

El informe sale en inglés:

```
Dead (1)
  https://example.com/an-old-page
    404  not found
    in out/notes/index.html:42, out/learn/index.html:310

Couldn't tell (1): check these by hand
  https://www.linkedin.com/in/someone
    999  the site turns robots away
    in out/index.html:88

73 links: 71 ok, 1 dead, 1 unsure.
```

Termina con código `1` cuando algo está muerto, así puede hacer fallar una compilación o activar el siguiente paso de un workflow.

## Las tres respuestas

| | Qué significa |
| --- | --- |
| **ok** | La dirección respondió, directamente o después de una redirección |
| **dead** (muerto) | `404`, `410`, o el dominio ya no existe |
| **unsure** (no se pudo saber) | El sitio bloquea robots (`401`, `403`, `429`…), tardó demasiado o tuvo un error del servidor. Ábrelo a mano |

## Qué lee

- En **HTML** lee `href` y `src`, así que solo cuentan los enlaces reales, no las direcciones que aparecen dentro de un script.
- En **todo lo demás** (Markdown, texto, código) toma cada dirección `http(s)://` que encuentra.
- Dentro de las carpetas lee `html, htm, md, mdx, markdown, txt`. Un archivo que nombras directamente siempre se lee. Se saltan `node_modules`, `.git` y las carpetas ocultas.
- Los enlaces a `localhost` quedan fuera. La misma dirección encontrada en diez lugares se revisa una sola vez y se reporta con los diez.

Revisa los enlaces a **otros** sitios. Los enlaces entre tus propias páginas todavía no se revisan.

## Opciones

| | |
| --- | --- |
| `--markdown` | Un informe en Markdown con tablas, para un issue o un pull request |
| `--json` | Todo en JSON |
| `--ignore <texto>` | Salta las direcciones que contienen este texto. `--ignore /patrón/` acepta una expresión regular. Se puede repetir |
| `--ext <a,b,c>` | Tipos de archivo que lee dentro de las carpetas |
| `--timeout <segundos>` | Cuánto espera cada enlace. Por defecto 15 |
| `--concurrency <n>` | Enlaces revisados a la vez. Por defecto 8 |
| `--strict` | También falla cuando un enlace no se pudo revisar |
| `--local` | También revisa los enlaces a localhost |
| `--quiet` | Sin progreso mientras corre |

## Cada mes, solo

`examples/monthly-check.yml` es un workflow de GitHub Actions. Cópialo a `.github/workflows/links.yml`: el día 1 de cada mes compila tu sitio, revisa sus enlaces y abre un issue con la etiqueta `dead-links` que dice qué murió y dónde. Si ese issue sigue abierto el mes siguiente, agrega un comentario en lugar de abrir otro.

## Desde código

```js
import { collect, checkLinks, markdownReport } from "still-breathing";

const { links } = collect(["out"], { ignore: ["example.com"] });
const results = await checkLinks([...links.keys()], { onResult: (r, done, total) => console.log(done, total, r.state) });
console.log(markdownReport(results, links));
```

También se exportan: `extractLinks(text, { html })`, `checkLink(url)`, `textReport`, `jsonReport` y `summarize`.

## Licencia

MIT, Erick Donado.

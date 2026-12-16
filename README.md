# legalize-eu-es

Normas de la Unión Europea en español, una por fichero Markdown, con el historial de cada redacción consolidada en git. Es el equivalente europeo de `legalize-es` (BOE): mismo formato de fichero, para que lo lea el mismo analizador.

Fuente: [EUR-Lex](https://eur-lex.europa.eu/) a través de Cellar, la API de la Oficina de Publicaciones de la UE.

## Qué hay

| Fichero | Norma | Alias |
|---|---|---|
| `eu/32016R0679.md` | Reglamento (UE) 2016/679 | RGPD, GDPR |
| `eu/32024R1689.md` | Reglamento (UE) 2024/1689 | Reglamento de IA, AI Act, RIA |
| `eu/32014R0910.md` | Reglamento (UE) n.º 910/2014 | eIDAS |
| `eu/32023R2854.md` | Reglamento (UE) 2023/2854 | Ley de Datos, Data Act |
| `eu/32024R2847.md` | Reglamento (UE) 2024/2847 | Ley de Ciberresiliencia, CRA |
| `eu/32022R2065.md` | Reglamento (UE) 2022/2065 | Ley de Servicios Digitales, DSA |

El nombre del fichero es el CELEX de la norma base (`3` + año + `R` + número). La lista vive en [`normas.json`](normas.json).

## Formato de cada fichero

- Cabecera YAML con título, `identifier` (CELEX), `rank`, `publication_date`, `last_updated` (fecha de la redacción), `status`, `entry_into_force`, `application_dates`, `application_note` (si la aplicación es escalonada, el artículo que fija las fechas), `aliases`, `celex_consolidated`, `url_eli`, `url_html`, `official_journal` y el aviso de fuente.
- `# Título` y, debajo, `## Considerandos` (separados de los artículos; no llevan encabezado de artículo).
- Cada artículo es `###### Artículo N. Rótulo.` con sus apartados, letras y tablas legibles. Capítulos, secciones y títulos son `##`, `###` y `####`.
- Cada anexo es `## ANEXO X. Título.`.
- Notas al pie: `<sup>N</sup>` en el texto y `> <small><sup>N</sup> texto</small>` tras la unidad.
- Sin marcas de consolidación (▼B, ▼M, ►C…).

## Historial

Un commit por redacción consolidada, en orden cronológico desde la primera. La fecha del autor y del committer es la de la redacción, y el campo `last_updated` del fichero también. Se usa el texto consolidado más reciente; si una norma no tiene versión consolidada con contenido en Cellar, el texto original del Diario Oficial (hoy: DSA, `32022R2065`).

Los textos consolidados no incluyen los considerandos, así que se toman del acto original.

## Uso

Requiere Node ≥ 22.13 y pnpm 11.

```bash
pnpm install
pnpm actualizar            # descarga lo que falte y crea un commit por redacción nueva
pnpm test                  # tests con muestras guardadas, sin red
pnpm tipos                 # comprobación de tipos
```

Opciones de `pnpm actualizar`:

- `--solo 32016R0679` — solo esa norma (se puede repetir).
- `--solo-comprobar` — descarga y valida, no escribe nada.
- `--cache <carpeta>` — guarda y reutiliza el HTML descargado.
- `--pie "<texto>"` — añade una línea final a los mensajes de commit.
- `--repo <ruta>` y `--config <fichero>` — otra carpeta de datos u otra lista.

Respeta el `Crawl-delay` de 10 s entre peticiones y usa un User-Agent genérico. Si no hay redacciones nuevas no cambia nada. Si el resultado parece roto (sin artículos, artículos vacíos o repetidos, marcas de consolidación sin limpiar, notas sin resolver, menos del 80 % de los artículos de la redacción anterior), falla sin escribir ningún fichero.

### Añadir una norma

Una línea en `normas.json`:

```json
{ "celex": "32016R0679", "alias": ["RGPD", "GDPR"] }
```

Después `pnpm actualizar`. El CELEX es el del acto base (`3AAAAR NNNN`). Hoy solo se admiten reglamentos.

### Actualizar

Cuando EUR-Lex publica una redacción consolidada nueva, `pnpm actualizar` añade un commit con la nueva versión del fichero. No reescribe los anteriores.

## Límites conocidos

- Cellar no tiene HTML consolidado del DSA (`02022R2065-20221027`); se usa el original.
- Los considerandos no se versionan por redacción: son los del acto original.
- Las fechas de aplicación se leen del texto del último artículo (incluidos incisos y listas anidadas); la entrada en vigor, de Cellar. Pueden faltar las que el texto no dice. Para el detalle de qué artículo se aplica cuándo, `application_note` remite al artículo.
- Solo reglamentos; directivas y decisiones tienen otra estructura y no están probadas.

## Licencia y atribución

Contenido © Unión Europea, https://eur-lex.europa.eu/, reutilizado bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) conforme a la [Decisión 2011/833/UE](https://eur-lex.europa.eu/eli/dec/2011/833/oj) de la Comisión.

**Cambios realizados:** conversión del HTML de EUR-Lex a Markdown; eliminación de las marcas de consolidación; separación de considerandos, artículos y anexos; tablas y notas al pie reformateadas; cabecera con metadatos añadida. El texto de las disposiciones no se modifica.

**Aviso:** solo los textos publicados en el Diario Oficial de la Unión Europea tienen carácter auténtico. Los textos consolidados y esta copia son documentación sin valor jurídico. Cada fichero lleva el enlace ELI al Diario Oficial.

El código de este repositorio es de uso interno.

# legalize-eu-es

Normas de la UE en español (Cellar/EUR-Lex) en Markdown, un fichero por norma, un commit por redacción. Ver `README.md`.

- Solo pnpm 11 y Node ≥ 22.13. Nunca npm/npx. Se ejecuta TypeScript con `--experimental-strip-types`; `tsc` solo comprueba tipos.
- `normas.json` es la lista de normas. Añadir una norma = una línea.
- `eu/*.md` los genera `pnpm actualizar`; no se editan a mano. Si el formato cambia, se corrige el conversor y se regenera el historial.
- Formato compatible con el analizador de `favos` (`modules/normas/src/texto.ts`): artículos `######`, anexos `##`, considerandos bajo `## Considerandos`, notas `> <small>…</small>`.
- Tests con muestras en `fixtures/` (`.html.gz`), sin red: `pnpm test` y `pnpm tipos`.
- Cellar: una petición cada 10 s, User-Agent genérico. No incluir nombres ni correos en peticiones.
- El PR con datos se funde con merge commit, nunca squash (importa el historial por redacción).
- Sin GitHub Actions. Documentación, commits y PRs en español. Nunca `git add -A`.

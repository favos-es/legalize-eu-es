import assert from 'node:assert/strict';
import { test } from 'node:test';

import { leerConsiderandos, leerDocumento } from '../src/convert.ts';
import { comprobar, fechasDelTexto, renderizar, type Metadatos } from '../src/render.ts';
import { fixture } from './ayuda.ts';

const meta = (celex: string, consolidado: string): Metadatos => ({
  celex, celexConsolidado: consolidado, fechaRedaccion: '2000-01-01', alias: [], eli: null, entradaEnVigor: null,
  fechasAplicacion: [], firma: null, publicacion: null, diarioOficial: null, vigente: true,
});

function convertir(consolidado: string, original: string) {
  const doc = leerDocumento(fixture(consolidado));
  const rec = leerConsiderandos(fixture(original));
  const celex = original;
  const r = renderizar(doc, rec, meta(celex, consolidado));
  return { r, ...comprobar(r) };
}

const articulo = (md: string, n: number): string => {
  const m = new RegExp(`^###### Artículo ${n}\\..*?(?=^#{1,6} )`, 'ms').exec(md);
  assert.ok(m, `no está el artículo ${n}`);
  return m[0].trim();
};

// Recuento de artículos, anexos y considerandos de cada redacción (comprobados contra el HTML de Cellar y la web de EUR-Lex).
const CASOS: [string, string, number, number, number][] = [
  ['02016R0679-20160504', '32016R0679', 99, 0, 173],
  ['02024R1689-20240712', '32024R1689', 113, 13, 180],
  ['02024R1689-20260727', '32024R1689', 119, 14, 180],
  ['02014R0910-20140917', '32014R0910', 52, 4, 77],
  ['02014R0910-20240520', '32014R0910', 83, 7, 77],
  ['02014R0910-20241018', '32014R0910', 82, 7, 77],
  ['02023R2854-20231222', '32023R2854', 50, 0, 119],
  ['02024R2847-20241120', '32024R2847', 71, 8, 130],
];

for (const [consolidado, original, arts, anexos, rec] of CASOS) {
  test(`${consolidado}: ${arts} artículos, ${anexos} anexos, ${rec} considerandos y sin marcas`, () => {
    const { r, errores } = convertir(consolidado, original);
    assert.deepEqual(errores, []);
    assert.equal(r.articulos, arts);
    assert.equal(r.anexos, anexos);
    assert.equal(r.considerandos, rec);
    assert.doesNotMatch(r.markdown, /[▼►◄]/);
    assert.equal((r.markdown.match(/^###### Artículo /gm) ?? []).length, arts);
    assert.equal((r.markdown.match(/^## ANEXO/gm) ?? []).length, anexos);
  });
}

test('sin consolidado: el texto original del DSA se convierte con 93 artículos', () => {
  const doc = leerDocumento(fixture('32022R2065'));
  const r = renderizar(doc, leerConsiderandos(fixture('32022R2065')), meta('32022R2065', ''));
  assert.deepEqual(comprobar(r).errores, []);
  assert.equal(r.articulos, 93);
  assert.equal(r.anexos, 0);
  assert.equal(r.considerandos, 156);
});

test('RGPD: art. 15 completo y con las correcciones incorporadas', () => {
  const { r } = convertir('02016R0679-20160504', '32016R0679');
  const a = articulo(r.markdown, 15);
  assert.match(a, /^###### Artículo 15\. Derecho de acceso del interesado\./);
  for (const n of ['1', '2', '3', '4']) assert.match(a, new RegExp(`^${n}\\\\\\. `, 'm'));
  for (const l of 'abcdefgh') assert.match(a, new RegExp(`^${l}\\) `, 'm'));
  // Corrección ▼C2 (DO L 74, 4.3.2021): sin ella el original del DOUE de 2016 no lleva esta coletilla.
  assert.match(a, /en particular destinatarios en terceros países u organizaciones internacionales;/);
  assert.match(a, /El derecho a obtener copia mencionado en el apartado 3 no afectará negativamente a los derechos y libertades de otros\.$/);
});

test('RGPD: art. 83 completo (9 apartados y letras a–k en el 2)', () => {
  const { r } = convertir('02016R0679-20160504', '32016R0679');
  const a = articulo(r.markdown, 83);
  for (let n = 1; n <= 9; n++) assert.match(a, new RegExp(`^${n}\\\\\\. `, 'm'), `falta el apartado ${n}`);
  for (const l of 'abcdefghijk') assert.match(a, new RegExp(`^${l}\\) `, 'm'), `falta la letra ${l}`);
  assert.match(a, /multas administrativas de 20 000 000 EUR como máximo o, tratándose de una empresa, de una cuantía equivalente al 4 % como máximo del volumen de negocio total anual global/);
  assert.match(a, /el presente artículo podrá aplicarse de tal modo que la incoación de la multa corresponda a la autoridad de control competente/);
  assert.match(a, /Los Estados miembros de que se trate notificarán a la Comisión/);
});

test('los considerandos van aparte, antes del articulado, y no abren unidades de artículo', () => {
  const { r } = convertir('02016R0679-20160504', '32016R0679');
  const i = r.markdown.indexOf('\n## Considerandos\n');
  const j = r.markdown.indexOf('\n###### Artículo 1.');
  assert.ok(i > 0 && i < j);
  assert.match(r.markdown, /^\(173\) /m);
  assert.doesNotMatch(r.markdown.slice(i, j), /^###### /m);
});

test('formato del kit: título, apartados con barra, definiciones y tabla de datos', () => {
  const rgpd = convertir('02016R0679-20160504', '32016R0679').r.markdown;
  assert.match(rgpd, /^# Reglamento \(UE\) 2016\/679 del Parlamento Europeo y del Consejo, de 27 de abril de 2016, relativo a/m);
  assert.match(articulo(rgpd, 4), /^1\) «datos personales» : /m);
  const cra = convertir('02024R2847-20241120', '32024R2847').r.markdown;
  assert.match(cra, /^\| --- \| --- \|/m);
});

test('texto suelto dentro del contenedor del artículo no se pierde (CRA art. 68)', () => {
  const cra = convertir('02024R2847-20241120', '32024R2847').r.markdown;
  assert.match(articulo(cra, 68), /^En el cuadro de la parte C1, se añade la entrada siguiente:$/m);
});

test('tablas anidadas no duplican su contenido (DSA art. 3)', () => {
  const dsa = convertir('32022R2065', '32022R2065').r.markdown;
  const art = articulo(dsa, 3);
  assert.equal(art.split('— un número significativo de destinatarios').length - 1, 1);
});

test('notas al pie: marca en el texto y nota tras la unidad', () => {
  const { r } = convertir('02016R0679-20160504', '32016R0679');
  assert.match(articulo(r.markdown, 4), /<sup>1<\/sup>/);
  assert.match(articulo(r.markdown, 4), /^> <small><sup>1<\/sup> Directiva \(UE\) 2015\/1535/m);
});

test('eIDAS: título con «n.º» y siglas en mayúscula', () => {
  const { r } = convertir('02014R0910-20241018', '32014R0910');
  assert.match(r.titulo, /^Reglamento \(UE\) n\.º 910\/2014 del Parlamento Europeo y del Consejo, de 23 de julio de 2014, relativo a la identificación electrónica/);
});

test('un resultado roto no pasa la comprobación', () => {
  const html = fixture('02016R0679-20160504');
  const rec = leerConsiderandos(fixture('32016R0679'));
  // Cortado a la mitad: faltan artículos o quedan vacíos.
  const corto = renderizar(leerDocumento(html.slice(0, html.length / 2)), rec, meta('32016R0679', 'x'));
  assert.ok(corto.articulos < 99);
  // Marca sin limpiar.
  const buena = renderizar(leerDocumento(html), rec, meta('32016R0679', 'x'));
  const sucia = { ...buena, markdown: buena.markdown.replace('###### Artículo 2.', '►M1 ###### Artículo 2.') };
  assert.match(comprobar(sucia).errores.join(), /marcas de consolidación/);
  // Artículo vacío.
  const vacia = { ...buena, markdown: buena.markdown.replace(/(###### Artículo 3\..*\n)[\s\S]*?(?=\n###### Artículo 4\.)/, '$1') };
  assert.match(comprobar(vacia).errores.join(), /unidad vacía: Artículo 3/);
  // Sin considerandos.
  assert.match(comprobar({ ...buena, considerandos: 0 }).errores.join(), /no hay considerandos/);
});

test('fechas de entrada en vigor y aplicación que dice el texto', () => {
  assert.deepEqual(fechasDelTexto(leerDocumento(fixture('32022R2065'))), ['2022-11-16', '2024-02-17']);
  assert.deepEqual(fechasDelTexto(leerDocumento(fixture('02016R0679-20160504'))), ['2018-05-25']);
  const ia = fechasDelTexto(leerDocumento(fixture('02024R1689-20240712')));
  assert.ok(ia.includes('2025-02-02') && ia.includes('2026-08-02') && ia.includes('2027-08-02'), ia.join());
});

test('fechas escalonadas del art. 113 del Reglamento de IA, incluidos incisos anidados', () => {
  const doc = leerDocumento(fixture('02024R1689-20260727'));
  assert.deepEqual(fechasDelTexto(doc), ['2025-02-02', '2025-08-02', '2026-07-27', '2026-08-02', '2026-12-02', '2027-12-02', '2028-08-02']);
  const md = renderizar(doc, [], { ...meta('32024R1689', '02024R1689-20260727'), entradaEnVigor: '2024-08-01', fechasAplicacion: fechasDelTexto(doc) }).markdown;
  assert.match(md, /^application_dates: \[.*"2027-12-02", "2028-08-02"\]$/m);
  assert.match(md, /^application_note: "Aplicación escalonada: ver art\. 113"$/m);
});

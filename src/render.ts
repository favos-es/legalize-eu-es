/** Documento convertido → fichero Markdown (frontmatter + cuerpo) y comprobaciones de que no salió roto. */
import type { Considerando, Documento } from './convert.ts';

export interface Metadatos {
  /** CELEX del acto base: `32016R0679`. */
  celex: string;
  /** CELEX de la redacción consolidada (`02016R0679-20160504`) o '' si se usa el original. */
  celexConsolidado: string;
  /** Fecha de la redacción (`yyyy-mm-dd`). */
  fechaRedaccion: string;
  alias: string[];
  eli: string | null;
  entradaEnVigor: string | null;
  fechasAplicacion: string[];
  firma: string | null;
  publicacion: string | null;
  diarioOficial: string | null;
  vigente: boolean;
}

export interface Resultado {
  markdown: string;
  titulo: string;
  articulos: number;
  anexos: number;
  considerandos: number;
}

const SIGLAS: Record<string, string> = { ue: 'UE', ce: 'CE', cee: 'CEE', euratom: 'Euratom', ceea: 'CEEA' };

/** `REGLAMENTO (UE) No 910/2014 DEL PARLAMENTO EUROPEO Y DEL CONSEJO` → `Reglamento (UE) n.º 910/2014 del Parlamento Europeo y del Consejo`. */
export function titulo(lineas: string[]): string {
  const [primera = '', fecha = '', objeto = ''] = lineas;
  let p = primera.replace(/\s+/g, ' ').trim().toLowerCase();
  p = p.replace(/\(([^)]*)\)/g, (_m, dentro: string) => `(${dentro.split(/,\s*/).map((s) => SIGLAS[s.trim()] ?? s).join(', ')})`);
  p = p.replace(/\bn\s?o\s+(?=\d)/g, 'n.º ').replace(/\bn\.º\s*(?=\d)/g, 'n.º ');
  p = p.replace(/\b(parlamento europeo|consejo|comisi[oó]n europea|banco central europeo)\b/g, (m) => m.replace(/(^|\s)(\S)/g, (_x, a: string, b: string) => a + b.toUpperCase()));
  p = p.charAt(0).toUpperCase() + p.slice(1);
  const f = fecha.replace(/\s+/g, ' ').trim();
  const o = objeto.replace(/\s+/g, ' ').trim();
  return [p, f, o].filter((x) => x !== '').join(', ');
}

const yamlTexto = (s: string): string => JSON.stringify(s);
const yamlLista = (l: string[]): string => `[${l.map(yamlTexto).join(', ')}]`;

/** Aviso de que la norma no se aplica entera desde la entrada en vigor, con el artículo que fija las fechas. */
function notaAplicacion(m: Metadatos, ultimoArticulo: string | null): string | null {
  if (m.fechasAplicacion.length === 0) return null;
  const donde = ultimoArticulo === null ? '' : `: ver ${ultimoArticulo.replace(/^Artículo/, 'art.')}`;
  return yamlTexto(m.fechasAplicacion.length > 1 ? `Aplicación escalonada${donde}` : `Se aplica desde una fecha posterior a la entrada en vigor${donde}`);
}

export function frontmatter(m: Metadatos, t: string, cuentas: { articulos: number; anexos: number; considerandos: number }, ultimoArticulo: string | null = null): string {
  const urlEurlex = `https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX:${m.celex}`;
  const lineas: [string, string | null][] = [
    ['title', yamlTexto(t)],
    ['identifier', yamlTexto(m.celex)],
    ['country', yamlTexto('eu')],
    ['rank', yamlTexto('reglamento')],
    ['publication_date', m.publicacion === null ? null : yamlTexto(m.publicacion)],
    ['last_updated', yamlTexto(m.fechaRedaccion)],
    ['status', yamlTexto(m.vigente ? 'in_force' : 'repealed')],
    ['source', m.eli === null ? yamlTexto(urlEurlex) : yamlTexto(m.eli)],
    ['article_count', String(cuentas.articulos)],
    ['annex_count', String(cuentas.anexos)],
    ['recital_count', String(cuentas.considerandos)],
    ['celex_consolidated', yamlTexto(m.celexConsolidado)],
    ['signature_date', m.firma === null ? null : yamlTexto(m.firma)],
    ['entry_into_force', m.entradaEnVigor === null ? null : yamlTexto(m.entradaEnVigor)],
    ['application_dates', m.fechasAplicacion.length === 0 ? null : yamlLista(m.fechasAplicacion)],
    ['application_note', notaAplicacion(m, ultimoArticulo)],
    ['aliases', m.alias.length === 0 ? null : yamlLista(m.alias)],
    ['official_journal', m.diarioOficial === null ? null : yamlTexto(m.diarioOficial)],
    ['url_eli', m.eli === null ? null : yamlTexto(m.eli)],
    ['url_html', yamlTexto(urlEurlex)],
    ['source_notice', yamlTexto('Texto consolidado de carácter meramente informativo, sin efecto jurídico. Solo es auténtico el publicado en el Diario Oficial de la Unión Europea.')],
    ['source_attribution', yamlTexto('© Unión Europea, https://eur-lex.europa.eu/, CC BY 4.0. Texto convertido a Markdown y reordenado; se han retirado las marcas de consolidación.')],
    ['reuse_conditions', yamlTexto('https://eur-lex.europa.eu/content/legal-notice/legal-notice.html')],
  ];
  return `---\n${lineas.filter((l): l is [string, string] => l[1] !== null).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
}

function encabezadoUnidad(etiqueta: string, rotulo: string): string {
  const r = rotulo.replace(/[.\s]+$/, '');
  return r === '' ? `${etiqueta}.` : `${etiqueta}. ${r}.`;
}

export function renderizar(doc: Documento, considerandos: Considerando[], m: Metadatos): Resultado {
  const ultimoArt = [...doc.piezas].reverse().find((p) => p.tipo === 'articulo');
  const t = titulo(doc.lineasTitulo);
  const salida: string[] = [`# ${t}`];
  if (considerandos.length > 0) {
    salida.push('## Considerandos');
    for (const c of considerandos) salida.push(c.markdown);
  }
  let articulos = 0;
  let anexos = 0;
  let refs: string[] = [];
  let abierta = false;
  const cerrar = (): void => {
    if (!abierta) return;
    const unicas = refs.filter((r, i, a) => a.indexOf(r) === i);
    for (const r of unicas) salida.push(`> <small>${doc.notas.get(r) ?? `[falta la nota ${r}]`}</small>`);
    refs = [];
    abierta = false;
  };
  let empezado = false;
  for (const p of doc.piezas) {
    if (p.tipo === 'division') {
      cerrar();
      empezado = true;
      salida.push(`${'#'.repeat(p.nivel)} ${p.texto}`);
    } else if (p.tipo === 'articulo') {
      cerrar();
      empezado = true;
      articulos++;
      abierta = true;
      salida.push(`###### ${encabezadoUnidad(p.etiqueta, p.rotulo)}`);
    } else if (p.tipo === 'anexo') {
      cerrar();
      empezado = true;
      anexos++;
      abierta = true;
      salida.push(`## ${p.rotulo === '' ? p.etiqueta : encabezadoUnidad(p.etiqueta, p.rotulo)}`);
    } else if (p.tipo === 'final') {
      cerrar();
      salida.push('## Fórmula final');
      abierta = true;
    } else if (empezado) {
      salida.push(p.markdown);
      refs.push(...(p.refs ?? []));
    }
  }
  cerrar();
  const cuerpo = salida.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  const cuentas = { articulos, anexos, considerandos: considerandos.length };
  return { markdown: `${frontmatter(m, t, cuentas, (ultimoArt?.tipo === 'articulo' ? ultimoArt.etiqueta : null))}\n${cuerpo}\n`, titulo: t, ...cuentas };
}

/** Problemas que delatan una conversión rota (`errores`) y rarezas que conviene ver (`avisos`). */
export function comprobar(r: Resultado, opciones: { exigirConsiderandos?: boolean } = {}): { errores: string[]; avisos: string[] } {
  const errores: string[] = [];
  const avisos: string[] = [];
  const cuerpo = r.markdown.slice(r.markdown.indexOf('\n---\n', 4) + 5);
  if (r.articulos === 0) errores.push('no hay ningún artículo');
  if (/[▼►◄]/.test(cuerpo)) errores.push(`quedan marcas de consolidación: ${[...new Set(cuerpo.match(/[▼►◄][A-Z]?\d*/g) ?? [])].join(' ')}`);
  if (/<a[\s>]|<\/a>|&nbsp;|&amp;|&lt;|undefined|\[falta la nota/.test(cuerpo)) errores.push('quedan restos de HTML o notas sin resolver');
  if (opciones.exigirConsiderandos !== false && r.considerandos === 0) errores.push('no hay considerandos');

  // Cada artículo y anexo con contenido, sin repetidos y sin saltos de numeración.
  const bloques = cuerpo.split(/^(?=#{1,6} )/m);
  const vistos = new Set<string>();
  let ultimo = 0;
  for (const b of bloques) {
    const m = /^###### (Art[ií]culo (\d+)(?:\s+([^\s.]+))?)\.?/.exec(b) ?? null;
    const a = /^## (ANEXO\b[^\n]*)\n/.exec(b) ?? null;
    if (m === null && a === null) continue;
    const clave = (m?.[1] ?? a?.[1] ?? '').split('\n')[0] as string;
    if (vistos.has(clave)) errores.push(`unidad repetida: ${clave}`);
    vistos.add(clave);
    const texto = b.split('\n').slice(1).join('\n').replace(/^> <small>.*$/gm, '').trim();
    if (texto === '') errores.push(`unidad vacía: ${clave}`);
    if (m !== null) {
      const n = Number(m[2]);
      // Un artículo suprimido deja hueco de verdad (eIDAS tras 2024): solo se avisa.
      if (n > ultimo + 1) avisos.push(`salto de numeración: tras el artículo ${ultimo} viene el ${n}`);
      ultimo = Math.max(ultimo, n);
    }
  }
  return { errores, avisos };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const RE_FECHA_TEXTO = new RegExp(`(\\d{1,2})\\s+de\\s+(${MESES.join('|')})\\s+de\\s+(\\d{4})`, 'gi');

/**
 * Fechas de entrada en vigor y de aplicación que dice el texto en su último artículo («será aplicable a partir del 17 de febrero
 * de 2024»). Solo frases que hablan de aplicar o de entrar en vigor, para no confundir la fecha de otro acto citado.
 */
export function fechasDelTexto(doc: Documento): string[] {
  let ultimo = -1;
  doc.piezas.forEach((p, i) => {
    if (p.tipo === 'articulo') ultimo = i;
  });
  const fechas = new Set<string>();
  const finales: string[] = [];
  for (const p of doc.piezas.slice(Math.max(0, ultimo))) {
    if (p.tipo === 'anexo') break;
    if (p.tipo === 'bloque' && !/^Hecho en /.test(p.markdown)) finales.push(p.markdown);
  }
  // Todo el último artículo: las fechas de aplicación también van en incisos y listas anidadas
  // («a partir del: i) 2 de diciembre de 2027…») que no repiten la palabra «aplicable».
  for (const m of finales.join('\n').matchAll(RE_FECHA_TEXTO)) {
    fechas.add(`${m[3]}-${String(MESES.indexOf((m[2] as string).toLowerCase()) + 1).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`);
  }
  return [...fechas].sort();
}

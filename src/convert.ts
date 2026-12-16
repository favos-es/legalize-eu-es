/**
 * HTML de EUR-Lex/Cellar (texto consolidado u original del Diario Oficial) → Markdown en el formato de legalize-es.
 * Código puro: sin red ni disco. Acepta los dos marcados que sirve Cellar:
 *  - consolidado moderno (`eli-subdivision`, `title-article-norm`, `grid-list`…);
 *  - consolidado antiguo, plano (sin contenedores ELI) y el original del DOUE (`oj-*`).
 * No se fía de los contenedores: lo que manda son las clases de los títulos, que son comunes.
 */
import { HTMLElement, NodeType, parse, type Node } from 'node-html-parser';

export interface Considerando {
  numero: string;
  markdown: string;
}

export type Pieza =
  | { tipo: 'division'; nivel: number; texto: string }
  | { tipo: 'articulo'; etiqueta: string; rotulo: string }
  | { tipo: 'anexo'; etiqueta: string; rotulo: string }
  | { tipo: 'final' }
  | { tipo: 'bloque'; markdown: string; refs?: string[] };

export interface Documento {
  /** Líneas del título tal como salen (primera línea en mayúsculas, fecha, objeto). */
  lineasTitulo: string[];
  /** `(DO L 119 de 4.5.2016, p. 1)` */
  referenciaDO: string | null;
  piezas: Pieza[];
  /** Notas al pie ya resueltas: clave → texto. */
  notas: Map<string, string>;
}

const MARCAS = /[▼►◄][A-Z]?\d*/g;

const espacios = (s: string): string => s.replace(/[   ]/g, ' ').replace(/[ \t\r\n]+/g, ' ');

function esElemento(n: Node): n is HTMLElement {
  return n.nodeType === NodeType.ELEMENT_NODE;
}

const clases = (e: HTMLElement): string[] => (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
const tiene = (e: HTMLElement, c: string): boolean => clases(e).includes(c);
const etiqueta = (e: HTMLElement): string => e.tagName.toLowerCase();

/** Texto plano de un nodo, sin marcas de consolidación. */
export function textoPlano(n: Node): string {
  return espacios(n.text).replace(MARCAS, '').replace(/\s+/g, ' ').trim();
}

interface Contexto {
  /** Referencias a notas vistas en la unidad en curso (clave de nota). */
  refs: string[];
  notasRef: Map<string, string>;
}

const esMarca = (s: string): boolean => /^\s*[▼►◄][A-Z]?\d*\s*$/.test(s);

function claveNota(a: HTMLElement): string | null {
  const href = a.getAttribute('href');
  const sup = a.querySelector('span.superscript, span.oj-super');
  if (href === undefined || sup === null || !href.startsWith('#')) return null;
  if (!/^\(?\*?\d+\)?$/.test(textoPlano(a))) return null;
  return href.slice(1);
}

/** Contenido en línea → Markdown. */
function enLinea(nodo: Node, ctx: Contexto): string {
  if (nodo.nodeType === NodeType.TEXT_NODE) return espacios(nodo.text);
  if (!esElemento(nodo)) return '';
  const t = etiqueta(nodo);
  if (t === 'br') return '<br>';
  if (esMarca(nodo.text)) return '';
  if (t === 'a') {
    const clave = claveNota(nodo);
    if (clave !== null) {
      ctx.refs.push(clave);
      return `<sup>${textoPlano(nodo).replace(/[()]/g, '')}</sup>`;
    }
    return hijosEnLinea(nodo, ctx);
  }
  const dentro = hijosEnLinea(nodo, ctx);
  if (dentro.trim() === '') return dentro;
  if (t === 'sup' || tiene(nodo, 'superscript') || tiene(nodo, 'oj-super')) {
    const s = dentro.trim();
    return s === 'o' || s === 'a' ? (s === 'o' ? 'º' : 'ª') : `<sup>${s}</sup>`;
  }
  if (t === 'sub' || tiene(nodo, 'subscript') || tiene(nodo, 'oj-sub')) return `<sub>${dentro.trim()}</sub>`;
  if (t === 'b' || t === 'strong' || tiene(nodo, 'boldface') || tiene(nodo, 'bold') || tiene(nodo, 'oj-bold')) return envolver(dentro, '**');
  if (t === 'i' || t === 'em' || tiene(nodo, 'italics') || tiene(nodo, 'oj-italic')) return envolver(dentro, '*');
  return dentro;
}

function hijosEnLinea(e: HTMLElement, ctx: Contexto): string {
  return e.childNodes.map((n) => enLinea(n, ctx)).join('');
}

/** `**x**` sin que los espacios de los bordes rompan el marcado. */
function envolver(s: string, marca: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  if (m === null || (m[2] ?? '') === '') return s;
  return `${m[1]}${marca}${m[2]}${marca}${m[3]}`;
}

function limpiarLinea(s: string): string {
  return s
    .replace(MARCAS, '')
    .replace(/\*\*\s*\*\*/g, ' ')
    .replace(/(?<=\S)\*\*(\s*)\*\*(?=\S)/g, '$1')
    .replace(/[ \t]*<br>[ \t]*/g, '<br>')
    .replace(/ +/g, ' ')
    .replace(/^<br>|<br>$/g, '')
    .trim();
}

/** Escapa lo que Markdown leería como lista numerada al principio de línea (`1.` → `1\.`). */
export function escaparEtiqueta(e: string): string {
  const t = limpiarLinea(e);
  return /^\d+\.$/.test(t) ? t.replace('.', '\\.') : t;
}

const REGEX_ETIQUETA = /^(\(?[0-9ivxlcdm]{1,6}\)|\(?[a-zA-Z]{1,3}\)|\d{1,3}\.|[–—•·\-])$/i;

/** Celdas de una fila sin las vacías de sangría del principio (el DOUE pone una columna vacía antes de la etiqueta). */
function celdasDe(tr: HTMLElement): HTMLElement[] {
  const celdas = tr.childNodes.filter(esElemento).filter((c) => ['td', 'th'].includes(etiqueta(c)));
  while (celdas.length > 2 && textoPlano(celdas[0] as HTMLElement) === '') celdas.shift();
  return celdas;
}

/** Filas de la propia tabla, sin las de tablas anidadas en sus celdas (se tratan al bajar por la celda). */
function filasPropias(tabla: HTMLElement): HTMLElement[] {
  return tabla.querySelectorAll('tr').filter((tr) => {
    let p = tr.parentNode;
    while (p !== null && p !== undefined && !(esElemento(p) && etiqueta(p) === 'table')) p = p.parentNode;
    return p === tabla;
  });
}

function esTablaDeEtiquetas(tabla: HTMLElement): boolean {
  const filas = filasPropias(tabla);
  if (filas.length === 0) return false;
  return filas.every((tr) => {
    const celdas = celdasDe(tr);
    if (celdas.length !== 2) return false;
    const e = textoPlano(celdas[0] as HTMLElement);
    return e === '' || REGEX_ETIQUETA.test(e);
  });
}

function textoDeCelda(celda: HTMLElement, ctx: Contexto): string {
  const partes = bloques(celda, ctx).filter((b) => b !== '');
  return partes.join('<br>').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
}

function tablaMarkdown(tabla: HTMLElement, ctx: Contexto): string[] {
  const filas = filasPropias(tabla).map((tr) => tr.childNodes.filter(esElemento).filter((c) => ['td', 'th'].includes(etiqueta(c))));
  const ancho = Math.max(0, ...filas.map((f) => f.reduce((n, c) => n + Math.max(1, Number(c.getAttribute('colspan') ?? '1')), 0)));
  if (ancho === 0) return [];
  const celdas = filas.map((f) => {
    const salida: string[] = [];
    for (const c of f) {
      salida.push(textoDeCelda(c, ctx));
      for (let i = 1; i < Number(c.getAttribute('colspan') ?? '1'); i++) salida.push('');
    }
    while (salida.length < ancho) salida.push('');
    return salida;
  });
  const [cab, ...resto] = celdas;
  if (cab === undefined) return [];
  const fila = (f: string[]): string => `| ${f.join(' | ')} |`;
  return [[fila(cab), fila(cab.map(() => '---')), ...resto.map(fila)].join('\n')];
}

/** Bloques (párrafos, listas, tablas) de un contenedor, en orden. Cada bloque es un párrafo Markdown. */
function bloques(contenedor: HTMLElement, ctx: Contexto): string[] {
  const salida: string[] = [];
  for (const hijo of contenedor.childNodes) {
    if (hijo.nodeType === NodeType.TEXT_NODE) {
      const t = limpiarLinea(espacios(hijo.text));
      if (t !== '' && !esMarca(t)) salida.push(t);
      continue;
    }
    if (!esElemento(hijo)) continue;
    salida.push(...bloqueDe(hijo, ctx));
  }
  return salida;
}

function bloqueDe(e: HTMLElement, ctx: Contexto): string[] {
  const t = etiqueta(e);
  if (t === 'hr' || t === 'br' || t === 'script' || t === 'style' || t === 'col' || t === 'colgroup') return [];
  if (tiene(e, 'modref') || tiene(e, 'arrow')) return [];
  if (t === 'p') {
    const s = limpiarLinea(hijosEnLinea(e, ctx));
    return s === '' ? [] : [s];
  }
  if (t === 'table') {
    if (esTablaDeEtiquetas(e)) {
      const salida: string[] = [];
      for (const tr of filasPropias(e)) {
        const celdas = celdasDe(tr);
        salida.push(...conEtiqueta(textoPlano(celdas[0] as HTMLElement), bloques(celdas[1] as HTMLElement, ctx)));
      }
      return salida;
    }
    return tablaMarkdown(e, ctx);
  }
  if (tiene(e, 'grid-list') && tiene(e, 'grid-container')) {
    const col1 = e.querySelector('.grid-list-column-1');
    const col2 = e.querySelector('.grid-list-column-2');
    if (col1 !== null && col2 !== null) return conEtiqueta(textoPlano(col1), bloques(col2, ctx));
  }
  if (tiene(e, 'norm') && e.querySelector('span.no-parag') !== null && e.childNodes.filter(esElemento).some((c) => tiene(c, 'no-parag'))) {
    const num = e.childNodes.filter(esElemento).find((c) => tiene(c, 'no-parag')) as HTMLElement;
    const resto = new HTMLElement('div', {}, '');
    for (const c of e.childNodes) if (c !== num) resto.appendChild(c);
    return conEtiqueta(textoPlano(num), bloques(resto, ctx));
  }
  if (t === 'ul' || t === 'ol') {
    return e.childNodes.filter(esElemento).flatMap((li, i) => conEtiqueta(t === 'ol' ? `${i + 1}.` : '–', bloques(li, ctx)));
  }
  // div, span suelto, tbody…: se baja a sus hijos.
  if (e.querySelector('p, table, div') === null) {
    const s = limpiarLinea(hijosEnLinea(e, ctx));
    return s === '' ? [] : [s];
  }
  return bloques(e, ctx);
}

function conEtiqueta(et: string, partes: string[]): string[] {
  const p = partes.filter((x) => x !== '');
  const e = escaparEtiqueta(et);
  if (p.length === 0) return e === '' ? [] : [e];
  if (e === '') return p;
  const [primero, ...resto] = p as [string, ...string[]];
  // Una tabla de datos dentro de un apartado no puede llevar la etiqueta pegada.
  if (primero.startsWith('|')) return [e, primero, ...resto];
  return [`${e} ${primero}`, ...resto];
}

/** Notas al pie del documento: `p.footnote` (consolidado) o `p.oj-note` (DOUE). */
function leerNotas(raiz: HTMLElement): Map<string, string> {
  const notas = new Map<string, string>();
  for (const p of raiz.querySelectorAll('p.footnote, p.oj-note')) {
    const a = p.querySelector('a[id]');
    const id = a?.getAttribute('id');
    if (a === null || id === undefined) continue;
    const ctx: Contexto = { refs: [], notasRef: new Map() };
    const completo = limpiarLinea(hijosEnLinea(p, ctx));
    const n = /^\(?<sup>(\*?\d+)<\/sup>\)?\s*([\s\S]*)$/.exec(completo);
    const texto = n === null ? completo : (n[2] as string);
    const num = n?.[1] ?? textoPlano(a).replace(/[()]/g, '');
    notas.set(id, `<sup>${num}</sup> ${texto}`);
  }
  return notas;
}

/** Cabecera `title-doc-*` del documento: las líneas del título, hasta que se repiten. */
function leerTitulo(raiz: HTMLElement): { lineas: string[]; referencia: string | null } {
  const lineas: string[] = [];
  let referencia: string | null = null;
  const candidatos = raiz.querySelectorAll('p.title-doc-first, p.title-doc-last, p.title-doc-oj-reference, p.oj-doc-ti');
  for (const p of candidatos) {
    const t = textoPlano(p);
    if (tiene(p, 'title-doc-oj-reference')) {
      referencia ??= t;
      continue;
    }
    if (t === '') continue;
    if (lineas.length > 0 && t === lineas[0]) break;
    if (lineas.length >= 4) break;
    lineas.push(t);
  }
  return { lineas, referencia };
}

const CLASES_TITULO_ARTICULO = ['title-article-norm', 'oj-ti-art'];
const CLASES_SUBTITULO_ARTICULO = ['stitle-article-norm', 'oj-sti-art'];
const CLASES_DIV_1 = ['title-division-1', 'oj-ti-section-1'];
const CLASES_DIV_2 = ['title-division-2', 'oj-ti-section-2'];
const CLASES_ANEXO_1 = ['title-annex-1'];
const CLASES_ANEXO_2 = ['title-annex-2'];
const CLASES_GRUPO = ['title-gr-seq-level-1', 'title-gr-seq-level-2', 'title-gr-seq-level-3', 'oj-ti-grseq-1', 'oj-ti-grseq-2', 'oj-ti-grseq-3'];

const alguna = (e: HTMLElement, lista: string[]): boolean => lista.some((c) => tiene(e, c));

function nivelDivision(texto: string): number {
  const t = texto.toLowerCase();
  if (/^(parte|t[ií]tulo)\b/.test(t)) return 2;
  if (/^cap[ií]tulo\b/.test(t)) return 3;
  if (/^secci[oó]n\b/.test(t)) return 4;
  if (/^subsecci[oó]n\b/.test(t)) return 5;
  return 3;
}

/**
 * Recorre el documento en orden y lo reduce a piezas: divisiones, artículos, anexos y bloques de texto. Las notas al pie se
 * recogen aparte; `adjuntarNotas` las coloca detrás de la unidad que las cita.
 */
export function leerDocumento(html: string): Documento {
  const raiz = parse(html, { comment: false, blockTextElements: { script: false, noscript: false, style: false, pre: true } });
  const cuerpo = raiz.querySelector('body') ?? raiz;
  const { lineas, referencia } = leerTitulo(cuerpo);
  const notas = leerNotas(cuerpo);
  const piezas: Pieza[] = [];
  const ctx: Contexto = { refs: [], notasRef: notas };

  const recorrer = (e: HTMLElement): void => {
    for (const hijo of e.childNodes) {
      if (hijo.nodeType === NodeType.TEXT_NODE) {
        // Texto suelto dentro del contenedor (p. ej. art. 68 del CRA): se conserva.
        const suelto = limpiarLinea(espacios(hijo.text));
        if (suelto !== '' && !esMarca(suelto)) piezas.push({ tipo: 'bloque', markdown: suelto });
        continue;
      }
      if (!esElemento(hijo)) continue;
      const t = etiqueta(hijo);
      if (t === 'p' && alguna(hijo, CLASES_TITULO_ARTICULO)) {
        piezas.push({ tipo: 'articulo', etiqueta: textoPlano(hijo), rotulo: '' });
        continue;
      }
      if (t === 'p' && alguna(hijo, CLASES_SUBTITULO_ARTICULO)) {
        const ult = piezas[piezas.length - 1];
        if (ult?.tipo === 'articulo' && ult.rotulo === '') ult.rotulo = textoPlano(hijo);
        else piezas.push({ tipo: 'bloque', markdown: `**${textoPlano(hijo)}**` });
        continue;
      }
      if (t === 'p' && alguna(hijo, CLASES_DIV_1)) {
        const nombre = textoPlano(hijo);
        piezas.push({ tipo: 'division', nivel: nivelDivision(nombre), texto: nombre });
        continue;
      }
      if (t === 'p' && alguna(hijo, CLASES_DIV_2)) {
        const ult = piezas[piezas.length - 1];
        if (ult?.tipo === 'division') ult.texto = `${ult.texto}. ${textoPlano(hijo)}`;
        continue;
      }
      if (t === 'p' && (alguna(hijo, CLASES_ANEXO_1) || (tiene(hijo, 'oj-doc-ti') && /^ANEXO\b/i.test(textoPlano(hijo))))) {
        const nombre = textoPlano(hijo);
        const ult = piezas[piezas.length - 1];
        // En algún anexo el título va también como `title-annex-1`: no abre otro anexo.
        if (ult?.tipo === 'anexo' && ult.rotulo === '' && !/^ANEXO\b/i.test(nombre)) ult.rotulo = nombre;
        else piezas.push({ tipo: 'anexo', etiqueta: nombre, rotulo: '' });
        continue;
      }
      if (t === 'p' && tiene(hijo, 'oj-doc-ti') && piezas[piezas.length - 1]?.tipo === 'anexo') {
        const ult = piezas[piezas.length - 1] as Extract<Pieza, { tipo: 'anexo' }>;
        ult.rotulo = ult.rotulo === '' ? textoPlano(hijo) : `${ult.rotulo}. ${textoPlano(hijo)}`;
        continue;
      }
      if (t === 'p' && alguna(hijo, CLASES_ANEXO_2)) {
        const ult = piezas[piezas.length - 1];
        if (ult?.tipo === 'anexo') ult.rotulo = ult.rotulo === '' ? textoPlano(hijo) : `${ult.rotulo}. ${textoPlano(hijo)}`;
        else piezas.push({ tipo: 'bloque', markdown: `**${textoPlano(hijo)}**` });
        continue;
      }
      if (t === 'p' && alguna(hijo, CLASES_GRUPO)) {
        piezas.push({ tipo: 'bloque', markdown: `**${textoPlano(hijo)}**` });
        continue;
      }
      if (tiene(hijo, 'footnote') || tiene(hijo, 'oj-note')) continue;
      // Contenedor con títulos dentro: se baja. Si no, es un bloque de texto.
      if (['div', 'body', 'tbody', 'section'].includes(t) && hijo.querySelector([...CLASES_TITULO_ARTICULO, ...CLASES_DIV_1, ...CLASES_ANEXO_1, 'oj-doc-ti', ...CLASES_SUBTITULO_ARTICULO].map((c) => `.${c}`).join(', ')) !== null) {
        recorrer(hijo);
        continue;
      }
      const hechos = bloqueDe(hijo, ctx);
      const refs = ctx.refs.splice(0);
      hechos.forEach((b, i) => {
        if (/^El presente Reglamento será obligatorio en todos sus elementos/.test(b)) piezas.push({ tipo: 'final' });
        piezas.push({ tipo: 'bloque', markdown: b, ...(i === hechos.length - 1 && refs.length > 0 ? { refs } : {}) });
      });
    }
  };
  recorrer(cuerpo);
  return { lineasTitulo: lineas, referenciaDO: referencia, piezas, notas };
}

/** Considerandos del original del DOUE: `(1)` + texto, con su nota al pie si la tienen. */
export function leerConsiderandos(html: string): Considerando[] {
  const raiz = parse(html, { comment: false });
  const notas = leerNotas(raiz);
  const salida: Considerando[] = [];
  for (const div of raiz.querySelectorAll('div.eli-subdivision')) {
    const id = div.getAttribute('id') ?? '';
    if (!/^rct_\d+$/.test(id)) continue;
    const ctx: Contexto = { refs: [], notasRef: notas };
    const filas = div.querySelectorAll('tr');
    const tabla = filas[0];
    if (tabla === undefined) continue;
    const celdas = tabla.childNodes.filter(esElemento).filter((c) => ['td', 'th'].includes(etiqueta(c)));
    const numero = textoPlano(celdas[0] as HTMLElement).replace(/[()]/g, '');
    const partes = conEtiqueta(`(${numero})`, bloques(celdas[1] as HTMLElement, ctx));
    const pie = ctx.refs.filter((r, i, a) => a.indexOf(r) === i).map((r) => notas.get(r)).filter((n): n is string => n !== undefined);
    salida.push({ numero, markdown: [...partes, ...pie.map((n) => `> <small>${n}</small>`)].join('\n\n') });
  }
  return salida;
}

const aIso = (d: string): string | null => {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(d);
  return m === null ? null : `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`;
};

/** Fecha de publicación (`yyyy-mm-dd`) y referencia (`L 277/1`) de la cabecera del original del DOUE. */
export function cabeceraDOUE(html: string): { fecha: string | null; pagina: string | null } {
  const raiz = parse(html, { comment: false });
  const fecha = raiz.querySelector('p.oj-hd-date');
  const pagina = raiz.querySelector('p.oj-hd-oj');
  return { fecha: fecha === null ? null : aIso(textoPlano(fecha)), pagina: pagina === null ? null : textoPlano(pagina) };
}

/** Primera fecha `d.m.aaaa` de una referencia como `(DO L 119 de 4.5.2016, p. 1)`. */
export const fechaDeReferencia = (ref: string | null): string | null => (ref === null ? null : aIso(ref));

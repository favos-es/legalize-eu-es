/** Lógica de la actualización: qué redacciones faltan, descarga, conversión, comprobación y commits. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DatosCellar, FuenteCellar, Version } from './cellar.ts';
import type { NormaConfig } from './config.ts';
import { cabeceraDOUE, fechaDeReferencia, leerConsiderandos, leerDocumento } from './convert.ts';
import { confirmar, limpioEn } from './git.ts';
import { comprobar, fechasDelTexto, renderizar, type Metadatos } from './render.ts';

export interface Redaccion {
  /** CELEX consolidado o '' para el texto original. */
  celexConsolidado: string;
  fecha: string;
  markdown: string;
  articulos: number;
  anexos: number;
  considerandos: number;
  avisos: string[];
}

export interface Pendiente {
  norma: NormaConfig;
  ruta: string;
  redacciones: Redaccion[];
}

export interface Estado {
  celexConsolidado: string;
  fecha: string;
  articulos: number;
}

export const rutaDe = (celex: string): string => `eu/${celex}.md`;

function valor(fm: string, clave: string): string | null {
  const m = new RegExp(`^${clave}: (.*)$`, 'm').exec(fm);
  if (m === null) return null;
  try {
    return String(JSON.parse(m[1] as string));
  } catch {
    return (m[1] as string).trim();
  }
}

/** Qué redacción tiene ya el fichero (leyendo su cabecera); `null` si no existe. */
export function estadoActual(repo: string, celex: string): Estado | null {
  const ruta = join(repo, rutaDe(celex));
  if (!existsSync(ruta)) return null;
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(ruta, 'utf8'))?.[1];
  if (fm === undefined) throw new Error(`${ruta}: no tiene cabecera`);
  return { celexConsolidado: valor(fm, 'celex_consolidated') ?? '', fecha: valor(fm, 'last_updated') ?? '', articulos: Number(valor(fm, 'article_count') ?? '0') };
}

/** Versiones que faltan respecto del fichero actual. `null` en una posición = texto original (sin consolidado). */
export function versionesPendientes(versiones: Version[], estado: Estado | null): Version[] {
  if (estado === null) return versiones;
  if (estado.celexConsolidado === '') return versiones;
  const i = versiones.findIndex((v) => v.id === estado.celexConsolidado);
  if (i < 0) throw new Error(`la redacción del fichero (${estado.celexConsolidado}) ya no figura en Cellar`);
  return versiones.slice(i + 1);
}

const aviso = (log: (m: string) => void, m: string): void => log(`  aviso: ${m}`);

export async function preparar(normas: NormaConfig[], repo: string, cellar: FuenteCellar, log: (m: string) => void): Promise<Pendiente[]> {
  const celexes = normas.map((n) => n.celex);
  log('Consultando versiones consolidadas…');
  const todas = await cellar.versiones(celexes);
  const datos = await cellar.datos(celexes);
  const pendientes: Pendiente[] = [];
  for (const norma of normas) {
    const estado = estadoActual(repo, norma.celex);
    const versiones = todas.get(norma.celex) ?? [];
    if (estado !== null && estado.celexConsolidado === '' && versiones.length === 0) {
      log(`${norma.celex}: sin novedades (texto original)`);
      continue;
    }
    const faltan = versionesPendientes(versiones, estado);
    if (estado !== null && faltan.length === 0) {
      log(`${norma.celex}: sin novedades (${estado.celexConsolidado || 'original'}, ${estado.fecha})`);
      continue;
    }
    log(`${norma.celex}: ${faltan.length === 0 ? 'texto original' : `${faltan.length} redacción(es) por añadir`}`);
    const redacciones = await redaccionesDe(norma, faltan, datos.get(norma.celex), estado, cellar, log);
    pendientes.push({ norma, ruta: rutaDe(norma.celex), redacciones });
  }
  return pendientes;
}

async function redaccionesDe(norma: NormaConfig, faltan: Version[], d: DatosCellar | undefined, estado: Estado | null, cellar: FuenteCellar, log: (m: string) => void): Promise<Redaccion[]> {
  const original = await cellar.html(norma.celex);
  if (original === null) throw new Error(`${norma.celex}: Cellar no tiene el texto original en español`);
  const considerandos = leerConsiderandos(original);
  const cab = cabeceraDOUE(original);
  const fuentes: { id: string; fecha: string; html: string }[] = [];
  for (const v of faltan) {
    const html = await cellar.html(v.id);
    if (html === null) {
      aviso(log, `${v.id} no tiene texto en Cellar; se salta`);
      continue;
    }
    fuentes.push({ ...v, html });
  }
  if (fuentes.length === 0) {
    if (estado !== null) return [];
    if (cab.fecha === null) throw new Error(`${norma.celex}: no se pudo leer la fecha de publicación del original`);
    aviso(log, 'sin redacción consolidada: se usa el texto original');
    fuentes.push({ id: '', fecha: cab.fecha, html: original });
  }
  const salida: Redaccion[] = [];
  let previo = estado?.articulos ?? 0;
  for (const f of fuentes) {
    const doc = leerDocumento(f.html);
    const ref = doc.referenciaDO?.replace(/^\(|\)$/g, '') ?? null;
    const publicacion = fechaDeReferencia(ref) ?? cab.fecha;
    // Una fecha anterior a la publicación es un error de los datos de origen y se descarta.
    const validas = (l: string[]): string[] => [...new Set(l)].filter((x) => publicacion === null || x >= publicacion).sort();
    const deCellar = validas(d?.fechasVigor ?? []);
    const deTexto = validas(fechasDelTexto(doc));
    // Entrada en vigor: la primera de Cellar (el texto suele dar solo un plazo). Aplicación: las que dice el texto del
    // último artículo, que es lo que rige en esa redacción; las de Cellar solo si el texto no da ninguna.
    const vigor = deCellar[0] ?? deTexto[0];
    const aplicacion = (deTexto.length > 0 ? deTexto : deCellar).filter((x) => x !== vigor);
    const meta: Metadatos = {
      celex: norma.celex,
      celexConsolidado: f.id,
      fechaRedaccion: f.fecha,
      alias: norma.alias,
      eli: d?.eli ?? null,
      entradaEnVigor: vigor ?? null,
      fechasAplicacion: aplicacion,
      firma: d?.firma ?? null,
      publicacion,
      diarioOficial: diarioOficial(ref, cab, norma.celex, publicacion),
      vigente: d?.vigente ?? true,
    };
    const r = renderizar(doc, considerandos, meta);
    const { errores, avisos } = comprobar(r);
    // Cuenta independiente del recorrido: los títulos de artículo y de anexo que hay en el HTML.
    const enFuente = (f.html.match(/class="(?:title-article-norm|oj-ti-art)"/g) ?? []).length;
    if (enFuente !== r.articulos) errores.push(`el HTML trae ${enFuente} artículos y se han convertido ${r.articulos}`);
    if (previo > 0 && r.articulos < previo * 0.8) errores.push(`de ${previo} artículos a ${r.articulos}: descarga incompleta o cambio de formato`);
    if (errores.length > 0) throw new Error(`${norma.celex} (${f.id || 'original'}): conversión rota: ${errores.join('; ')}`);
    for (const a of avisos) aviso(log, `${f.id || 'original'}: ${a}`);
    previo = r.articulos;
    salida.push({ celexConsolidado: f.id, fecha: f.fecha, markdown: r.markdown, articulos: r.articulos, anexos: r.anexos, considerandos: r.considerandos, avisos });
    log(`  ${f.id || 'original'} (${f.fecha}): ${r.articulos} artículos, ${r.anexos} anexos, ${r.considerandos} considerandos`);
  }
  return salida;
}

/** Escribe y confirma cada redacción, en orden. Solo se llama con todo ya convertido y comprobado. */
export function aplicar(pendientes: Pendiente[], repo: string, log: (m: string) => void, pie = ''): void {
  for (const p of pendientes) {
    if (!limpioEn(repo, p.ruta)) throw new Error(`${p.ruta}: hay cambios sin confirmar; no se toca`);
  }
  for (const p of pendientes) {
    mkdirSync(join(repo, 'eu'), { recursive: true });
    for (const r of p.redacciones) {
      const destino = join(repo, p.ruta);
      const tmp = `${destino}.tmp`;
      writeFileSync(tmp, r.markdown);
      renameSync(tmp, destino);
      const que = r.celexConsolidado === '' ? 'texto original del Diario Oficial' : `redacción consolidada ${r.celexConsolidado}`;
      confirmar(repo, p.ruta, `${p.norma.celex}: ${que} (${r.fecha})${pie === '' ? '' : `\n\n${pie}`}`, r.fecha);
      log(`  commit ${p.norma.celex} ${r.fecha}`);
    }
  }
}

const aPuntos = (iso: string): string => iso.split('-').reverse().map(Number).join('.');

/** Cita del Diario Oficial: desde 2023-10-01 el DOUE numera por acto (`DO L, 2024/1689, 12.7.2024`). */
function diarioOficial(ref: string | null, cab: { fecha: string | null; pagina: string | null }, celex: string, publicacion: string | null): string | null {
  if (publicacion !== null && publicacion >= '2023-10-01') return `DO L, ${celex.slice(1, 5)}/${Number(celex.slice(-4))}, ${aPuntos(publicacion)}`;
  if (ref !== null) return ref;
  const p = /^L (\d+)\/(\d+)$/.exec(cab.pagina ?? '');
  return p === null || cab.fecha === null ? null : `DO L ${p[1]} de ${aPuntos(cab.fecha)}, p. ${p[2]}`;
}

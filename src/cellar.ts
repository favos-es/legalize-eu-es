/** Cliente de Cellar (publications.europa.eu): lista de redacciones consolidadas, metadatos y HTML. Una petición cada 10 s como máximo. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const USER_AGENT = 'legalize-eu-es/1.0';
/** `Crawl-delay: 10` del robots.txt de EUR-Lex; se aplica también a Cellar. */
export const ESPERA_MS = 10_000;

const SPARQL = 'https://publications.europa.eu/webapi/rdf/sparql';
const CELLAR = 'http://publications.europa.eu/resource/celex/';
const XSD_STRING = '<http://www.w3.org/2001/XMLSchema#string>';

export interface Version {
  /** CELEX consolidado (`02016R0679-20160504`). */
  id: string;
  /** `yyyy-mm-dd` */
  fecha: string;
}

export interface DatosCellar {
  eli: string | null;
  firma: string | null;
  fechasVigor: string[];
  vigente: boolean;
}

export interface Opciones {
  /** Carpeta donde guardar lo descargado (para desarrollo: evita repetir peticiones). */
  cache?: string;
  esperaMs?: number;
  log?: (m: string) => void;
}

/** Lo que necesita la actualización de Cellar; los tests ponen una implementación sin red. */
export interface FuenteCellar {
  versiones(celexes: string[]): Promise<Map<string, Version[]>>;
  datos(celexes: string[]): Promise<Map<string, DatosCellar>>;
  html(celex: string): Promise<string | null>;
}

export class Cellar implements FuenteCellar {
  private ultima = 0;
  private readonly opciones: Opciones;
  private readonly esperaMs: number;
  private readonly log: (m: string) => void;

  constructor(opciones: Opciones = {}) {
    this.opciones = opciones;
    this.esperaMs = opciones.esperaMs ?? ESPERA_MS;
    this.log = opciones.log ?? (() => undefined);
  }

  private async pausa(): Promise<void> {
    const falta = this.ultima + this.esperaMs - Date.now();
    if (falta > 0) await new Promise((r) => setTimeout(r, falta));
    this.ultima = Date.now();
  }

  private async pedir(url: string, init: RequestInit, reintentos = 3): Promise<Response> {
    for (let intento = 1; ; intento++) {
      await this.pausa();
      try {
        const r = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init.headers }, redirect: 'follow', signal: AbortSignal.timeout(120_000) });
        if (r.status < 500 && r.status !== 429) return r;
        if (intento >= reintentos) return r;
      } catch (e) {
        if (intento >= reintentos) throw e;
      }
      this.log(`  reintento ${intento} de ${url}`);
    }
  }

  private async sparql(consulta: string): Promise<{ [k: string]: { value: string } }[]> {
    const r = await this.pedir(SPARQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body: new URLSearchParams({ query: consulta }),
    });
    if (!r.ok) throw new Error(`SPARQL de Cellar: HTTP ${r.status}`);
    const j = (await r.json()) as { results: { bindings: { [k: string]: { value: string } }[] } };
    return j.results.bindings;
  }

  /** Redacciones consolidadas de cada acto, de la más antigua a la más reciente. */
  async versiones(celexes: string[]): Promise<Map<string, Version[]>> {
    const filas = await this.sparql(`PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?id ?d WHERE {
  ?c cdm:act_consolidated_date ?d .
  ?c cdm:resource_legal_id_celex ?id .
  FILTER(REGEX(STR(?id), "^(${celexes.map((c) => `0${c.slice(1)}`).join('|')})-[0-9]{8}$"))
} ORDER BY ?d`);
    const salida = new Map<string, Version[]>(celexes.map((c) => [c, []]));
    for (const f of filas) {
      const id = f['id']?.value;
      const fecha = f['d']?.value;
      if (id === undefined || fecha === undefined) continue;
      const base = `3${id.slice(1, id.indexOf('-'))}`;
      salida.get(base)?.push({ id, fecha });
    }
    for (const v of salida.values()) v.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    return salida;
  }

  async datos(celexes: string[]): Promise<Map<string, DatosCellar>> {
    const valores = celexes.map((c) => `"${c}"^^${XSD_STRING}`).join(' ');
    const filas = await this.sparql(`PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?cel ?eli ?firma ?vigor ?vigente WHERE {
  VALUES ?cel { ${valores} }
  ?w cdm:resource_legal_id_celex ?cel .
  OPTIONAL { ?w cdm:resource_legal_eli ?eli }
  OPTIONAL { ?w cdm:work_date_document ?firma }
  OPTIONAL { ?w cdm:resource_legal_date_entry-into-force ?vigor }
  OPTIONAL { ?w cdm:resource_legal_in-force ?vigente }
}`);
    const salida = new Map<string, DatosCellar>();
    for (const f of filas) {
      const cel = f['cel']?.value;
      if (cel === undefined) continue;
      const d = salida.get(cel) ?? { eli: null, firma: null, fechasVigor: [], vigente: true };
      d.eli = f['eli']?.value ?? d.eli;
      d.firma = f['firma']?.value ?? d.firma;
      const vigor = f['vigor']?.value;
      if (vigor !== undefined && !d.fechasVigor.includes(vigor)) d.fechasVigor.push(vigor);
      if (f['vigente']?.value === '0') d.vigente = false;
      salida.set(cel, d);
    }
    for (const d of salida.values()) d.fechasVigor.sort();
    return salida;
  }

  /** HTML en español de un CELEX (acto original `32016R0679` o consolidado `02016R0679-20160504`); `null` si Cellar no lo tiene. */
  async html(celex: string): Promise<string | null> {
    const cache = this.opciones.cache;
    const fichero = cache === undefined ? null : join(cache, `${celex}.html`);
    if (fichero !== null && existsSync(fichero)) return readFileSync(fichero, 'utf8');
    this.log(`  descargando ${celex}`);
    const r = await this.pedir(CELLAR + celex, { headers: { Accept: 'application/xhtml+xml', 'Accept-Language': 'spa' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Cellar ${celex}: HTTP ${r.status}`);
    const texto = await r.text();
    if (!/<html[\s>]/i.test(texto)) throw new Error(`Cellar ${celex}: la respuesta no es HTML`);
    if (fichero !== null) {
      mkdirSync(cache as string, { recursive: true });
      writeFileSync(fichero, texto);
    }
    return texto;
  }
}

export const huella = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 12);

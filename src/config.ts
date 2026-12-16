import { readFileSync } from 'node:fs';

export interface NormaConfig {
  /** CELEX del acto base (`32016R0679`). */
  celex: string;
  /** Nombres con los que se la conoce (RGPD, GDPR…). */
  alias: string[];
}

const RE_CELEX = /^3\d{4}[A-Z]\d{4}$/;

/** `normas.json`: `{ "normas": [ { "celex": "…", "alias": ["…"] }, … ] }`, una norma por línea. */
export function leerConfig(ruta: string): NormaConfig[] {
  const bruto: unknown = JSON.parse(readFileSync(ruta, 'utf8'));
  const lista = (bruto as { normas?: unknown }).normas;
  if (!Array.isArray(lista) || lista.length === 0) throw new Error(`${ruta}: falta la lista "normas"`);
  const vistas = new Set<string>();
  return lista.map((n: unknown, i) => {
    const o = n as { celex?: unknown; alias?: unknown };
    if (typeof o.celex !== 'string' || !RE_CELEX.test(o.celex)) throw new Error(`${ruta}: norma ${i + 1}: CELEX no válido (${String(o.celex)}); se espera el del acto base, como 32016R0679`);
    if (vistas.has(o.celex)) throw new Error(`${ruta}: ${o.celex} repetida`);
    vistas.add(o.celex);
    const alias = o.alias ?? [];
    if (!Array.isArray(alias) || alias.some((a) => typeof a !== 'string')) throw new Error(`${ruta}: ${o.celex}: "alias" debe ser una lista de textos`);
    return { celex: o.celex, alias: alias as string[] };
  });
}

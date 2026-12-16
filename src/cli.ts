import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { aplicar, preparar } from './actualizar.ts';
import { Cellar } from './cellar.ts';
import { leerConfig } from './config.ts';

const { values } = parseArgs({
  options: {
    repo: { type: 'string', default: process.cwd() },
    config: { type: 'string' },
    solo: { type: 'string', multiple: true },
    cache: { type: 'string' },
    pie: { type: 'string' },
    'solo-comprobar': { type: 'boolean', default: false },
  },
});

const repo = resolve(values.repo as string);
const log = (m: string): void => console.log(m);

async function main(): Promise<void> {
  let normas = leerConfig(resolve(values.config ?? `${repo}/normas.json`));
  if (values.solo !== undefined) normas = normas.filter((n) => values.solo?.includes(n.celex));
  if (normas.length === 0) throw new Error('ninguna norma seleccionada');
  const cellar = new Cellar({ log, ...(values.cache === undefined ? {} : { cache: resolve(values.cache) }) });
  const pendientes = await preparar(normas, repo, cellar, log);
  if (pendientes.length === 0) {
    log('Sin novedades: no se cambia nada.');
    return;
  }
  if (values['solo-comprobar']) {
    log('Comprobado; no se escribe nada (--solo-comprobar).');
    return;
  }
  aplicar(pendientes, repo, log, values.pie ?? '');
  log('Hecho.');
}

main().catch((e: unknown) => {
  console.error(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});

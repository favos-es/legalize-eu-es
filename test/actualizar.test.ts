import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { aplicar, estadoActual, preparar, versionesPendientes } from '../src/actualizar.ts';
import type { DatosCellar, FuenteCellar, Version } from '../src/cellar.ts';
import { leerConfig } from '../src/config.ts';
import { fixture } from './ayuda.ts';

class Falsa implements FuenteCellar {
  peticiones: string[] = [];
  versionesPor = new Map<string, Version[]>();
  paginas = new Map<string, string | null>();
  async versiones(celexes: string[]) {
    return new Map(celexes.map((c) => [c, this.versionesPor.get(c) ?? []]));
  }
  async datos(celexes: string[]) {
    return new Map<string, DatosCellar>(celexes.map((c) => [c, { eli: `http://data.europa.eu/eli/reg/${c}/oj`, firma: '2014-07-23', fechasVigor: ['2014-09-17', '2016-07-01'], vigente: true }]));
  }
  async html(celex: string) {
    this.peticiones.push(celex);
    return this.paginas.has(celex) ? (this.paginas.get(celex) ?? null) : fixture(celex);
  }
}

const log = (): void => undefined;
const git = (repo: string, ...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

function repoNuevo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'leu-'));
  git(repo, 'init', '-q', '-b', 'main');
  return repo;
}

const EIDAS = { celex: '32014R0910', alias: ['eIDAS'] };
const DSA = { celex: '32022R2065', alias: ['DSA'] };
const V_EIDAS: Version[] = [
  { id: '02014R0910-20140917', fecha: '2014-09-17' },
  { id: '02014R0910-20240520', fecha: '2024-05-20' },
  { id: '02014R0910-20241018', fecha: '2024-10-18' },
];

test('primera carga: un commit por redacción, en orden y con la fecha de la redacción', async () => {
  const repo = repoNuevo();
  const f = new Falsa();
  f.versionesPor.set(EIDAS.celex, V_EIDAS);
  f.paginas.set('02022R2065-20221027', null);
  f.versionesPor.set(DSA.celex, [{ id: '02022R2065-20221027', fecha: '2022-10-27' }]);
  aplicar(await preparar([EIDAS, DSA], repo, f, log), repo, log);

  const hist = git(repo, 'log', '--reverse', '--format=%ad|%cd|%s', '--date=format:%Y-%m-%d', '--', 'eu/32014R0910.md').trim().split('\n');
  assert.equal(hist.length, 3);
  assert.deepEqual(hist.map((l) => l.split('|').slice(0, 2).join('|')), ['2014-09-17|2014-09-17', '2024-05-20|2024-05-20', '2024-10-18|2024-10-18']);
  assert.match(hist[1] as string, /32014R0910: redacción consolidada 02014R0910-20240520/);
  const e = estadoActual(repo, EIDAS.celex);
  assert.deepEqual(e, { celexConsolidado: '02014R0910-20241018', fecha: '2024-10-18', articulos: 82 });
  const fm = readFileSync(join(repo, 'eu/32014R0910.md'), 'utf8');
  assert.match(fm, /^identifier: "32014R0910"$/m);
  assert.match(fm, /^entry_into_force: "2014-09-17"$/m);
  assert.match(fm, /^application_dates: \["2016-07-01"\]$/m);
  assert.match(fm, /^aliases: \["eIDAS"\]$/m);
  assert.match(fm, /^url_html: "https:\/\/eur-lex\.europa\.eu\/legal-content\/ES\/TXT\/\?uri=CELEX:32014R0910"$/m);
  // Sin consolidado en Cellar: texto original, con la fecha de publicación.
  assert.deepEqual(estadoActual(repo, DSA.celex), { celexConsolidado: '', fecha: '2022-10-27', articulos: 93 });
  assert.equal(git(repo, 'log', '--format=%s', '--', 'eu/32022R2065.md').trim(), '32022R2065: texto original del Diario Oficial (2022-10-27)');
});

test('volver a ejecutar sin novedades no cambia nada y no descarga textos', async () => {
  const repo = repoNuevo();
  const f = new Falsa();
  f.versionesPor.set(EIDAS.celex, V_EIDAS);
  aplicar(await preparar([EIDAS], repo, f, log), repo, log);
  const antes = git(repo, 'rev-parse', 'HEAD');
  const f2 = new Falsa();
  f2.versionesPor.set(EIDAS.celex, V_EIDAS);
  const pendientes = await preparar([EIDAS], repo, f2, log);
  assert.equal(pendientes.length, 0);
  assert.deepEqual(f2.peticiones, []);
  aplicar(pendientes, repo, log);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), antes);
  assert.equal(git(repo, 'status', '--porcelain').trim(), '');
});

test('una redacción nueva se añade como un commit más', async () => {
  const repo = repoNuevo();
  const f = new Falsa();
  f.versionesPor.set(EIDAS.celex, V_EIDAS);
  aplicar(await preparar([EIDAS], repo, f, log), repo, log);
  const f2 = new Falsa();
  f2.versionesPor.set(EIDAS.celex, [...V_EIDAS, { id: '02014R0910-20250601', fecha: '2025-06-01' }]);
  f2.paginas.set('02014R0910-20250601', fixture('02014R0910-20241018').replace('Objeto', 'Objeto y finalidad'));
  const pendientes = await preparar([EIDAS], repo, f2, log);
  assert.equal(pendientes[0]?.redacciones.length, 1);
  aplicar(pendientes, repo, log);
  assert.equal(git(repo, 'rev-list', '--count', 'HEAD').trim(), '4');
  assert.equal(estadoActual(repo, EIDAS.celex)?.fecha, '2025-06-01');
  assert.match(git(repo, 'log', '-1', '--format=%ad', '--date=format:%Y-%m-%d').trim(), /^2025-06-01$/);
});

test('un resultado roto falla y no escribe nada', async () => {
  const repo = repoNuevo();
  const f = new Falsa();
  f.versionesPor.set(EIDAS.celex, V_EIDAS);
  aplicar(await preparar([EIDAS], repo, f, log), repo, log);
  const antes = git(repo, 'rev-parse', 'HEAD');
  const completo = fixture('02014R0910-20241018');
  const roto = new Falsa();
  roto.versionesPor.set(EIDAS.celex, [...V_EIDAS, { id: '02014R0910-20250601', fecha: '2025-06-01' }]);
  roto.paginas.set('02014R0910-20250601', completo.slice(0, Math.floor(completo.length / 2)));
  await assert.rejects(preparar([EIDAS], repo, roto, log), /conversión rota/);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), antes);
  assert.equal(git(repo, 'status', '--porcelain').trim(), '');
});

test('versionesPendientes', () => {
  assert.deepEqual(versionesPendientes(V_EIDAS, null), V_EIDAS);
  assert.deepEqual(versionesPendientes(V_EIDAS, { celexConsolidado: '02014R0910-20240520', fecha: '', articulos: 1 }), [V_EIDAS[2]]);
  assert.deepEqual(versionesPendientes(V_EIDAS, { celexConsolidado: '02014R0910-20241018', fecha: '', articulos: 1 }), []);
  assert.deepEqual(versionesPendientes(V_EIDAS, { celexConsolidado: '', fecha: '', articulos: 1 }), V_EIDAS);
  assert.throws(() => versionesPendientes(V_EIDAS, { celexConsolidado: 'xx', fecha: '', articulos: 1 }), /ya no figura/);
});

test('config: una norma por línea y CELEX validado', () => {
  const normas = leerConfig(new URL('../normas.json', import.meta.url).pathname);
  assert.deepEqual(normas.map((n) => n.celex), ['32016R0679', '32024R1689', '32014R0910', '32023R2854', '32024R2847', '32022R2065']);
  assert.throws(() => leerConfig(new URL('../package.json', import.meta.url).pathname), /falta la lista/);
});

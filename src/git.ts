import { execFileSync } from 'node:child_process';

const AUTOR = { name: 'legalize-eu-es', email: 'noreply@legalize-eu-es.invalid' };

export function git(repo: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } });
}

export function limpioEn(repo: string, ruta: string): boolean {
  return git(repo, ['status', '--porcelain', '--', ruta]).trim() === '' && git(repo, ['diff', '--cached', '--name-only']).trim() === '';
}

/** Commit de un fichero con la fecha de la redacción como fecha de autor y de confirmación (mediodía UTC). */
export function confirmar(repo: string, ruta: string, mensaje: string, fecha: string): void {
  git(repo, ['add', '--', ruta]);
  const f = `${fecha}T12:00:00+00:00`;
  git(repo, ['-c', `user.name=${AUTOR.name}`, '-c', `user.email=${AUTOR.email}`, 'commit', '--quiet', '-m', mensaje], {
    GIT_AUTHOR_DATE: f,
    GIT_COMMITTER_DATE: f,
  });
}

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export const fixture = (celex: string): string => gunzipSync(readFileSync(new URL(`../fixtures/${celex}.html.gz`, import.meta.url))).toString('utf8');

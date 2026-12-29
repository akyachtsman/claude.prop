// Opens a sealed report: node open.mjs <private key file> <sealed file>
import { readFileSync } from 'node:fs';
import { unseal } from './seal.mjs';

const [keyFile, file] = process.argv.slice(2);
process.stdout.write(unseal(readFileSync(keyFile, 'utf8'), readFileSync(file, 'utf8')));

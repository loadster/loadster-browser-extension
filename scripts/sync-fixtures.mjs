#!/usr/bin/env node
// Copies the selector fixtures shared with the Loadster monorepo (Dashboard recording and runtime tests).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const monorepo = path.resolve(process.argv[2] ?? path.join(ROOT, '../loadster'));
const source = path.join(monorepo, 'fixtures/playwright-selectors.json');

fs.copyFileSync(source, path.join(ROOT, 'fixtures/playwright-selectors.json'));
console.log(`Copied ${source}`);

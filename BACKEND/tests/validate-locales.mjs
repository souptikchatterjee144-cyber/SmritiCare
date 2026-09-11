import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const DIR = 'd:\\SmritiCare\\FRONTED\\locales';
const files = readdirSync(DIR).filter(f => f.endsWith('.json'));

console.log('==============================================================');
console.log('  SmritiCare - Locale JSON Validation');
console.log('==============================================================\n');

const baseline = JSON.parse(readFileSync(join(DIR, 'en-IN.json'), 'utf8'));

function collectKeys(obj, prefix = '') {
  let keys = [];
  for (const k of Object.keys(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k])) {
      keys = keys.concat(collectKeys(obj[k], fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys;
}

function getVal(obj, keyPath) {
  const parts = keyPath.split('.');
  let val = obj;
  for (const p of parts) {
    if (val && typeof val === 'object' && p in val) val = val[p];
    else return undefined;
  }
  return val;
}

const baseKeys = collectKeys(baseline);
let totalErrors = 0;
let totalWarnings = 0;

for (const file of files) {
  const path = join(DIR, file);
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    console.log(`X ${file}: INVALID JSON - ${e.message}`);
    totalErrors++;
    continue;
  }
  const errors = [];
  const warnings = [];
  const requiredMeta = ['code', 'bcp47', 'name', 'nativeName', 'script', 'reviewStatus'];
  for (const key of requiredMeta) {
    if (!data.meta || !data.meta[key]) errors.push(`meta.${key} is missing`);
  }
  for (const key of baseKeys) {
    if (key.startsWith('meta.')) continue;
    const val = getVal(data, key);
    if (val === undefined) errors.push(`Missing key: ${key}`);
    else if (typeof val === 'string' && val.trim() === '') warnings.push(`Empty string: ${key}`);
  }
  if (data.game && data.game.memories) {
    if (!Array.isArray(data.game.memories)) errors.push('game.memories is not an array');
    else if (data.game.memories.length !== baseline.game.memories.length) errors.push(`game.memories has ${data.game.memories.length} items, expected ${baseline.game.memories.length}`);
    else {
      for (let i = 0; i < data.game.memories.length; i++) {
        for (const mKey of ['label', 'prompt', 'hint']) {
          if (!data.game.memories[i][mKey]) errors.push(`game.memories[${i}].${mKey} is missing/empty`);
        }
      }
    }
  } else errors.push('game.memories is missing entirely');
  const status = errors.length === 0 ? 'OK' : 'FAIL';
  const reviewStatus = data.meta?.reviewStatus || 'unknown';
  console.log(`${status} ${file} (${data.meta?.nativeName || '?'}) - review: ${reviewStatus}`);
  if (errors.length > 0) { for (const e of errors) { console.log(`   X ${e}`); totalErrors++; } }
  if (warnings.length > 0) { for (const w of warnings) { console.log(`   W ${w}`); totalWarnings++; } }
  if (errors.length === 0 && warnings.length === 0) console.log(`   All ${baseKeys.length} keys present`);
}
console.log('\n--------------------------------------------------------------');
console.log(`  Files: ${files.length} | Errors: ${totalErrors} | Warnings: ${totalWarnings}`);
console.log(totalErrors === 0 ? '  ALL LOCALE FILES VALID!' : '  Fix errors above.');
#!/usr/bin/env node
/**
 * 从 client.template.js + assets 重新生成 client.js。
 * 用法：node scripts/build.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = readFileSync(path.join(root, 'client.template.js'), 'utf8');
const dataUri = (rel) => 'data:image/webp;base64,' + readFileSync(path.join(root, rel)).toString('base64');

for (const placeholder of ['__STANDEE_DATA_URI__', '__AVATAR_DATA_URI__']) {
  if (!template.includes(placeholder)) {
    console.error(`模板缺少占位符 ${placeholder}`);
    process.exit(1);
  }
}

const out = template
  .replaceAll('__STANDEE_DATA_URI__', () => dataUri('assets/standee.webp'))
  .replaceAll('__AVATAR_DATA_URI__', () => dataUri('assets/avatar.webp'));

writeFileSync(path.join(root, 'client.js'), out);
console.log(`client.js 已重新生成：${Buffer.byteLength(out)} 字节`);

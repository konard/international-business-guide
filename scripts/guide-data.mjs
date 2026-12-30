import { readFile, writeFile } from 'node:fs/promises';
import { decode, encode, encodeLine } from 'lino-objects-codec';

export async function readData(name) {
  const notation = await readFile(`site/data/${name}.lino`, 'utf8');
  return decode({ notation });
}

// Keep large directories reviewable with one complete link per record.
// The outer list is itself a single Links Notation document.
export function documentText(obj) {
  if (Array.isArray(obj) && obj.length > 100) {
    const rows = obj.map((item) => encodeLine({ obj: item }));
    return `(\n${rows.join('\n')}\n)\n`;
  }
  return `${encode({ obj })}\n`;
}

export function writeData(name, obj) {
  return writeFile(`site/data/${name}.lino`, documentText(obj));
}

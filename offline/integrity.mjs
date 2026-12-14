import { verificationPrograms } from '../shared/trust-snapshot.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, relative, sep } from 'node:path';
const expected = [
  'data/noir-crs/bn254_g1.dat',
  'data/noir-crs/bn254_g2.dat',
  'data/zk-parameters/ppot0080-16.ptau',
];
export async function runtimeAssets(root) {
  const paths = ['node.exe', 'package.json'];
  for (const name of ['offline', 'shared', 'zk']) {
    for (const entry of await readdir(resolve(root, name), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const path = relative(root, resolve(entry.parentPath, entry.name)).split(sep).join('/');
      if (/\.(?:m?js|html|css)$/.test(path) || path === 'zk/noir/vat-500-v2-vk.json')
        paths.push(path);
    }
  }
  return paths.sort();
}
export async function checkResources(root = resolve('.')) {
  const manifest = JSON.parse(await readFile(resolve(root, 'resources.clair'), 'utf8'));
  const files = [...expected, ...(await runtimeAssets(root))];
  if (
    manifest.format !== 'clair-resources/2' ||
    manifest.resources?.length !== files.length ||
    JSON.stringify(manifest.programs) !== JSON.stringify(verificationPrograms)
  )
    throw Error('Manifeste local invalide.');
  for (const path of files) {
    const r = manifest.resources.find((r) => r.path === path);
    if (!r) throw Error('Paramètre public manquant.');
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of createReadStream(resolve(root, path))) {
      size += chunk.length;
      hash.update(chunk);
    }
    if (size !== r.bytes || hash.digest('hex') !== r.sha256)
      throw Error('Paramètres locaux altérés. Retéléchargez le logiciel.');
  }
}

/** 生成第三方许可清单与轻量 SBOM（当前安装树的直接依赖版本/许可证）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].sort();
const rows = [];
for (const name of names) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8'));
    const license = typeof p.license === 'string' ? p.license : p.license?.type || 'UNKNOWN';
    rows.push({ name, version: p.version || '', license, scope: pkg.dependencies?.[name] ? 'runtime' : 'build' });
  } catch {
    rows.push({ name, version: pkg.dependencies?.[name] || pkg.devDependencies?.[name] || '', license: 'UNKNOWN', scope: 'unknown' });
  }
}
const out = path.join(root, 'release');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(
  path.join(out, 'THIRD_PARTY_NOTICES.md'),
  [
    '# Third-party notices',
    '',
    `Generated for ${pkg.name} ${pkg.version}.`,
    '',
    '| Package | Version | License | Scope |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} | ${r.scope} |`),
    '',
    '## Data sources and attributions',
    '',
    '- `resources/sung-readings.json`: singing-pronunciation readings compiled from UtaTen (https://utaten.com/, operated by IBG Media) furigana lyrics. Only word-reading pairs are stored, not full lyrics. This project claims no ownership of the original lyrics or readings; for personal study only; please respect UtaTen\'s terms.',
    '- Word-level lyric timings are fetched from AMLL TTML DB (https://github.com/amll-dev/amll-ttml-db), a community-maintained library matched by NetEase Cloud Music track ID. Contributed timings are CC0 where applicable; lyric texts remain the property of their respective rights holders. For personal study only.',
    '- Word-level lyric timings may also come from Kugou Music KRC public lyric data (matched by artist, title and duration; public requests carry no account or cookies). Lyric texts and timings remain the property of their respective rights holders. For personal study only.',
    '- Yorushika Player is distributed under GPL-3.0-only. The full license text is in LICENSE; copyright and attribution notices are in NOTICE.md.',
    '- QQ Music QRC decryption in `src/main/modules/server/qq-lyrics.ts` is adapted from JPOP Corpus Tool (`rust/crates/jp-lyric-format/src/crypt.rs`, GPL-3.0-or-later; Copyright (C) 2026 Yisoragoto and JPOP Corpus contributors). JPOP\'s implementation documents LDDC (GPL-3.0-only) as its protocol reference. See NOTICE.md for details.',
    '- Windows CD buffered streaming uses the separate program yoru-cd-stream.exe (GPL-3.0-or-later), built from patched GNU libcdio 2.4.0 (GPL-3.0-or-later) and GNU libiconv 1.19.1 (LGPL-2.1-or-later). Their sources, patches, the MSYS2 libiconv PKGBUILD and license texts are bundled under resources/cd-stream/.',
    '',
  ].join('\n'),
  'utf8',
);
const bundledComponents = [
  { type: 'application', name: 'yoru-cd-stream', version: 'unversioned', licenses: [{ license: { id: 'GPL-3.0-or-later' } }], scope: 'bundled' },
  { type: 'library', name: 'libcdio', version: '2.4.0', licenses: [{ license: { id: 'GPL-3.0-or-later' } }], scope: 'bundled' },
  { type: 'library', name: 'libiconv', version: '1.19.1', licenses: [{ license: { id: 'LGPL-2.1-or-later' } }], scope: 'bundled' },
];
const bom = {
  bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
  metadata: { component: { type: 'application', name: pkg.name, version: pkg.version, licenses: [{ license: { id: pkg.license } }] } },
  components: [
    ...rows.map((r) => ({ type: 'library', name: r.name, version: r.version, licenses: [{ license: { name: r.license } }], scope: r.scope })),
    { type: 'application', name: 'jpop-corpus-tool', version: 'unversioned', licenses: [{ license: { id: 'GPL-3.0-or-later' } }], scope: 'adapted' },
    { type: 'library', name: 'LDDC', version: 'unversioned', licenses: [{ license: { id: 'GPL-3.0-only' } }], scope: 'reference' },
    ...bundledComponents,
  ],
};
fs.writeFileSync(path.join(out, 'sbom.cdx.json'), JSON.stringify(bom, null, 2), 'utf8');
console.log(`notices/sbom: ${rows.length} direct dependencies → release/THIRD_PARTY_NOTICES.md, release/sbom.cdx.json`);

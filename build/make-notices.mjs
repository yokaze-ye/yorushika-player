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
  ['# Third-party notices', '', `Generated for ${pkg.name} ${pkg.version}.`, '', '| Package | Version | License | Scope |', '|---|---|---|---|', ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} | ${r.scope} |`), ''].join('\n'),
  'utf8',
);
const bom = {
  bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
  metadata: { component: { type: 'application', name: pkg.name, version: pkg.version } },
  components: rows.map((r) => ({ type: 'library', name: r.name, version: r.version, licenses: [{ license: { name: r.license } }], scope: r.scope })),
};
fs.writeFileSync(path.join(out, 'sbom.cdx.json'), JSON.stringify(bom, null, 2), 'utf8');
console.log(`notices/sbom: ${rows.length} direct dependencies → release/THIRD_PARTY_NOTICES.md, release/sbom.cdx.json`);

// 主进程 / preload 构建：调用 esbuild CLI（不经过 Node 的 spawn 管道，沙箱里也能跑）
import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const esbuildBin = path.join(
  root,
  'node_modules',
  '@esbuild',
  `${process.platform}-${process.arch === 'x64' ? 'x64' : process.arch}`,
  isWin ? 'esbuild.exe' : 'bin/esbuild',
);

/** Nest 的可选运行时依赖：没有安装，保持 external 避免 esbuild 解析失败 */
const NEST_OPTIONAL = [
  '@nestjs/microservices',
  '@nestjs/websockets',
  '@nestjs/platform-express',
  '@nestjs/platform-fastify',
  '@nestjs/platform-socket.io',
  '@nestjs/sequelize',
  '@nestjs/typeorm',
  'class-transformer',
  'class-validator',
  'cache-manager',
  '@grpc/grpc-js',
  'kafkajs',
  'mqtt',
  'nats',
  'ioredis',
  'amqplib',
  'sequelize',
  'typeorm',
];

/** 用 CLI 跑一次 esbuild；stdio 继承，避免沙箱禁止的子进程管道 */
function run(args) {
  const r = spawnSync(esbuildBin, args, { stdio: 'inherit' });
  if (r.error) {
    console.error('esbuild 启动失败：', r.error.message);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function commonArgs(outfile) {
  return [
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--target=node22',
    '--sourcemap',
    '--log-level=info',
    `--tsconfig=${path.join(root, 'tsconfig.main.json')}`,
    `--outfile=${outfile}`,
    '--define:process.env.NODE_ENV="production"',
  ];
}

await rm(path.join(root, 'dist/main'), { recursive: true, force: true });
await rm(path.join(root, 'dist/preload'), { recursive: true, force: true });

run([
  path.join(root, 'src/main/index.ts'),
  ...commonArgs(path.join(root, 'dist/main/index.js')),
  '--external:electron',
  ...NEST_OPTIONAL.map((p) => `--external:${p}`),
]);

run([
  path.join(root, 'src/preload/index.ts'),
  ...commonArgs(path.join(root, 'dist/preload/index.js')),
  '--external:electron',
]);

console.log('build:main 完成 → dist/main/index.js, dist/preload/index.js');

// 构建信息：版本 + 日期，打包进 resources/version.json，界面和排查都用它区分是哪个构建
import { readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const info = {
  version: pkg.version,
  date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
  time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
};
writeFileSync(path.join(root, 'resources', 'version.json'), JSON.stringify(info, null, 2) + '\n', 'utf8');
console.log(`版本信息 ${info.version} · ${info.date} ${info.time}`);

// 日语分词词典（kuromoji）要在运行时从资源目录读，复制到 resources/kuromoji-dict
import { cpSync, existsSync } from 'node:fs';
const dictSrc = path.join(root, 'node_modules', 'kuromoji', 'dict');
const dictDst = path.join(root, 'resources', 'kuromoji-dict');
if (existsSync(dictSrc)) {
  cpSync(dictSrc, dictDst, { recursive: true });
  console.log('词典已复制 → resources/kuromoji-dict');
} else {
  console.warn('找不到 node_modules/kuromoji/dict，假名注音会不可用');
}

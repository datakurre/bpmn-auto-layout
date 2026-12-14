import { build, context } from 'esbuild';

/**
 * `bpmn-js`'s main entry (`lib/index.js`) uses extensionless bundler-only ESM
 * imports that Node.js cannot load directly (`ERR_MODULE_NOT_FOUND`). Rewrite
 * bare `bpmn-js` imports to its Node-loadable UMD dist bundle and mark it
 * external + side-effect-free so `dist/index.{js,cjs}` don't bundle a
 * duplicate copy of `bpmn-js`/`diagram-js` and `dist/cli.js` tree-shakes it.
 *
 * @type {import('esbuild').Plugin}
 */
const externalizeBpmnJsPlugin = {
  name: 'externalize-bpmn-js',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^bpmn-js$/ }, () => ({
      path: 'bpmn-js/dist/bpmn-viewer.production.min.js',
      external: true,
      sideEffects: false,
    }));
  },
};

const sharedExternal = ['bpmn-moddle', 'bpmn-moddle/*', 'bpmn-js/*'];

/** @type {import('esbuild').BuildOptions} */
const esmConfig = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  outfile: 'dist/index.js',
  sourcemap: true,
  external: sharedExternal,
  plugins: [externalizeBpmnJsPlugin],
};

/** @type {import('esbuild').BuildOptions} */
const cjsConfig = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  outfile: 'dist/index.cjs',
  sourcemap: true,
  external: sharedExternal,
  plugins: [externalizeBpmnJsPlugin],
};

/** @type {import('esbuild').BuildOptions} */
const cliConfig = {
  entryPoints: ['src/cli.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  outfile: 'dist/cli.js',
  sourcemap: true,
  banner: {
    js: '#!/usr/bin/env node\n',
  },
  external: sharedExternal,
  plugins: [externalizeBpmnJsPlugin],
};

const configs = [esmConfig, cjsConfig, cliConfig];

const isWatch = process.argv.includes('--watch');

if (isWatch) {
  const contexts = await Promise.all(configs.map((config) => context(config)));
  await Promise.all(contexts.map((ctx) => ctx.watch()));
  console.log('Watching for changes...');
} else {
  await Promise.all(configs.map((config) => build(config)));
}

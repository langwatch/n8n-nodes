import path from 'path';
import { defineConfig } from 'tsup';

// liquidjs' browser build has no fs/path/stream imports, which n8n Cloud refuses.
const liquidBrowserBuild = path.resolve('node_modules/liquidjs/dist/liquid.browser.mjs');

export default defineConfig({
	entry: ['credentials/**/*.credentials.ts', 'nodes/**/*.node.ts', 'shared/index.ts'],
	outDir: 'dist',
	format: ['cjs'],
	target: 'node18',
	platform: 'node',
	sourcemap: true,
	clean: false,
	dts: false,
	splitting: false,
	treeshake: true,
	minify: false,
	// Bundle templating so the package has no runtime dependencies
	noExternal: ['liquidjs'],
	// Keep n8n-provided packages external
	external: ['n8n-workflow'],
	// Preserve file structure
	shims: false,
	esbuildOptions(options) {
		options.alias = { liquidjs: liquidBrowserBuild };
		// liquidjs reads global.performance for timing and warns through console;
		// n8n Cloud forbids both globals, so compile them out.
		options.define = { ...options.define, global: 'undefined' };
		options.drop = ['console'];
	},
});

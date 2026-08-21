import { defineConfig } from '@vscode/test-cli';
import { fileURLToPath } from 'node:url';

const workspaceFolder = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
	files: 'out/test/**/*.e2e.js',
	workspaceFolder,
	mocha: {
		timeout: 600_000,
	},
});

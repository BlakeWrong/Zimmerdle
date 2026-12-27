import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
	plugins: [sveltekit({ adapter: adapter() })],
	// Music and the database live here; don't reload the page when they change.
	server: { watch: { ignored: ['**/data/**', '**/legacy/**'] } },
	test: { include: ['tests/**/*.test.ts'] }
} as Parameters<typeof defineConfig>[0]);

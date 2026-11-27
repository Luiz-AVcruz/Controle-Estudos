import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(globalIgnores(['dist/', 'src-tauri/target/', 'Docs/', '.agents/skills/']), {
  files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
  extends: [js.configs.recommended, tseslint.configs.recommended],
});

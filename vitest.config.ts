import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '**/tmp/**', '**/temp/**', '**/.cache/**'],
  },
});

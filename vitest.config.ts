import { defineConfig } from 'vitest/config';
export default defineConfig({resolve:{extensions:['.ts','.tsx','.js','.json']},test:{include:['Backend/tests/**/*.test.ts'],fileParallelism:false,testTimeout:15000,hookTimeout:30000,reporters:['default','json'],outputFile:{json:'docs/reports/backend-tests.json'}}});

/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 주소(https://800yearoldteacher.github.io/ClassMoney/)에 맞춘 기본 경로
export default defineConfig({
  base: '/ClassMoney/',
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts'],
  },
});

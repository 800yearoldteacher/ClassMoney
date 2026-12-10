/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 주소(https://800yearoldteacher.github.io/ClassMoney/)에 맞춘 기본 경로
export default defineConfig({
  base: '/ClassMoney/',
  plugins: [react()],
  // Firebase 묶음이 커서 경고 기준을 조금 올립니다(시험판에서는 내려받지 않음).
  build: { chunkSizeWarningLimit: 800 },
  test: {
    include: ['src/**/*.test.ts'],
  },
});

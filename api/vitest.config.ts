import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 20000, env: { UPLOAD_DIR: '/tmp/zemljica-test-uploads', SMS_PER_IP_HOUR: '1000' }, fileParallelism: false } });

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      API_KEY: "test-api-key-123456",
      WEBHOOK_TOKEN: "test-webhook-token-123456",
      PUBLIC_BASE_URL: "http://localhost:3000",
      PAGSMILE_APP_ID: "test-app-id",
      PAGSMILE_SECURITY_KEY: "test-security-key",
    },
  },
});

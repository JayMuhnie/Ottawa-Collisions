import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// No browser needed. Run with: npm test
export default defineConfig({
  plugins: [react()],
  test: { environment: "node", include: ["tests/**/*.test.{js,jsx}"], testTimeout: 60000 },
});

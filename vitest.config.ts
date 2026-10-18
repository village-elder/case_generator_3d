import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Файли по черзі: кожен тримає свою копію WASM-ядра з великою геометрією,
    // і паралельно на машині з малою вільною пам'яттю прогін зависав на
    // свопі (хвилини замість ~15 с).
    fileParallelism: false,
  },
});

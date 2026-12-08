import { defineConfig } from "vitest/config";

// Fork tests change one shared local chain (time, balances), so their files must not run at the same time.
export default defineConfig({ test: { fileParallelism: process.env.ELYSIUM_FORK !== "true" } });

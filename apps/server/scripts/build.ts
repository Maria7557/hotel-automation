import { rm } from "node:fs/promises";
import { resolve } from "node:path";

import { build } from "esbuild";
import { buildBrowserMonitoring } from "./build-browser-monitoring.js";
import { buildWidgetPicker } from "./build-widget-picker.js";

const serverRoot = resolve(import.meta.dirname, "..");
await Promise.all([buildBrowserMonitoring(), buildWidgetPicker()]);

await rm(resolve(serverRoot, "dist"), { recursive: true, force: true });
await build({
  entryPoints: [resolve(serverRoot, "src/index.ts"), resolve(serverRoot, "src/client-worker.ts")],
  outdir: resolve(serverRoot, "dist"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: true,
  packages: "external",
  define: {
    "process.env.OSPIO_DEPLOY_PASSWORD_RESET_ADMIN_USER_ID": JSON.stringify(process.env.OSPIO_DEPLOY_PASSWORD_RESET_ADMIN_USER_ID ?? ""),
  },
  alias: {
    "@hotel/monitoring/adapters": resolve(serverRoot, "../../packages/monitoring/src/integrations/adapters.ts"),
    "@hotel/monitoring": resolve(serverRoot, "../../packages/monitoring/src/index.ts"),
    "@hotel/contracts": resolve(serverRoot, "../../packages/contracts/src/index.ts"),
    "@hotel/design": resolve(serverRoot, "../../packages/design/src/index.ts"),
    "@hotel/domain": resolve(serverRoot, "../../packages/domain/src/index.ts"),
    "@hotel/i18n": resolve(serverRoot, "../../packages/i18n/src/index.ts"),
    "@hotel/templates": resolve(serverRoot, "../../packages/templates/src/index.ts"),
  },
  logLevel: "info",
});

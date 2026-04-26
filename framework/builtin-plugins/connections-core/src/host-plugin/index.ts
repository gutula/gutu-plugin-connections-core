/** Host-plugin contribution for connections-core.
 *
 *  Mounts the connections router at /connections via the shell's plugin loader. */
import type { HostPlugin } from "@gutu-host/plugin-contract";
import { migrate } from "./db/migrate";
import { connectionsRoutes } from "./routes/connections";

export const hostPlugin: HostPlugin = {
  id: "connections-core",
  version: "1.0.0",
  dependsOn: [],
  migrate,
  routes: [
    { mountPath: "/connections", router: connectionsRoutes }
  ],
};

export * from "./lib";

/** connections-core schema (connected_accounts).
 *
 *  Owned by the plugin so it travels with the plugin — drop the plugin
 *  and the tables go with it. CREATE TABLE IF NOT EXISTS + CREATE INDEX
 *  IF NOT EXISTS so it's safe to re-run on every boot. */
import { db } from "@gutu-host";

export function migrate(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS connected_accounts (
      id              TEXT PRIMARY KEY,
      tenant_id       TEXT NOT NULL,
      user_id         TEXT NOT NULL,
      provider        TEXT NOT NULL,
      handle          TEXT NOT NULL,
      access_token    TEXT,
      refresh_token   TEXT,
      expires_at      TEXT,
      settings        TEXT,
      last_synced_at  TEXT,
      sync_state      TEXT,
      enabled         INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL,
      UNIQUE (tenant_id, user_id, provider, handle)
    );
    CREATE INDEX IF NOT EXISTS connected_accounts_user_idx
      ON connected_accounts(user_id);
  `);
}

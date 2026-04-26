/** Record connections — ERPNext-style "linked documents" panel.
 *
 *  GET  /:resource/:id        all linked records, grouped by target resource
 *
 *  Returns counts per resource and (optionally) sample records, derived
 *  from the existing `record_links` table that already powers favourites,
 *  pinned-records, related panels, etc. — no new storage layer.
 *
 *  We also surface inverse links: when other records reference this one,
 *  show them too. The kind column lets callers filter (e.g. only
 *  'related', or 'parent'/'child').
 *
 *  Response shape:
 *    { groups: [
 *        { resource: 'crm.contact', count: 3, kind: 'related',
 *          samples: [{ id, label, url? }],
 *          direction: 'outbound'|'inbound' },
 *        ...
 *      ] }
 */

import { Hono } from "@gutu-host";
import { requireAuth } from "@gutu-host";
import { getTenantContext } from "@gutu-host";
import { db } from "@gutu-host";

export const connectionsRoutes = new Hono();
connectionsRoutes.use("*", requireAuth);

function tenantId(): string {
  return getTenantContext()?.tenantId ?? "default";
}

interface OutboundRow {
  to_resource: string;
  to_id: string;
  kind: string;
  payload: string | null;
  created_at: string;
}

interface InboundRow {
  from_resource: string;
  from_id: string;
  kind: string;
  payload: string | null;
  created_at: string;
}

/** Look up a record's display title from the records table. We try a
 *  few well-known fields (title / name / label / displayName / number)
 *  and fall back to the id. Generic so any resource works. */
function recordLabel(resource: string, id: string): string {
  const r = db
    .prepare(`SELECT data FROM records WHERE resource = ? AND id = ?`)
    .get(resource, id) as { data: string } | undefined;
  if (!r) return id;
  try {
    const data = JSON.parse(r.data) as Record<string, unknown>;
    const candidates = ["title", "name", "label", "displayName", "subject", "number"];
    for (const k of candidates) {
      const v = data[k];
      if (typeof v === "string" && v.length > 0) return v;
    }
  } catch {
    /* tolerate */
  }
  return id;
}

/** Try to derive a hash route for a record. The shell uses
 *  `/<resource-slug>/:id` style routing for most resources (the
 *  resource id without the dot, or `/records/<resource>/<id>` for
 *  unknowns). Returning the full hash lets the UI link directly. */
function recordRoute(resource: string, id: string): string {
  const slug = resource.split(".").join("/");
  return `#/records/${slug}/${id}`;
}

connectionsRoutes.get("/:resource/:id", (c) => {
  const resource = c.req.param("resource");
  const id = c.req.param("id");
  const tid = tenantId();
  const sample = Math.min(Number(c.req.query("sample") ?? 5), 50);

  const outboundCounts = db
    .prepare(
      `SELECT to_resource, kind, COUNT(*) as count
         FROM record_links
        WHERE tenant_id = ? AND from_resource = ? AND from_id = ?
        GROUP BY to_resource, kind
        ORDER BY count DESC`,
    )
    .all(tid, resource, id) as Array<{ to_resource: string; kind: string; count: number }>;

  const inboundCounts = db
    .prepare(
      `SELECT from_resource, kind, COUNT(*) as count
         FROM record_links
        WHERE tenant_id = ? AND to_resource = ? AND to_id = ?
        GROUP BY from_resource, kind
        ORDER BY count DESC`,
    )
    .all(tid, resource, id) as Array<{ from_resource: string; kind: string; count: number }>;

  const groups: Array<{
    resource: string;
    count: number;
    kind: string;
    direction: "outbound" | "inbound";
    samples: Array<{ id: string; label: string; url: string }>;
  }> = [];

  for (const oc of outboundCounts) {
    const outboundSamples = (
      db
        .prepare(
          `SELECT to_resource, to_id, kind, payload, created_at
             FROM record_links
            WHERE tenant_id = ? AND from_resource = ? AND from_id = ?
              AND to_resource = ? AND kind = ?
            ORDER BY created_at DESC
            LIMIT ?`,
        )
        .all(tid, resource, id, oc.to_resource, oc.kind, sample) as OutboundRow[]
    ).map((r) => ({
      id: r.to_id,
      label: recordLabel(r.to_resource, r.to_id),
      url: recordRoute(r.to_resource, r.to_id),
    }));
    groups.push({
      resource: oc.to_resource,
      count: oc.count,
      kind: oc.kind,
      direction: "outbound",
      samples: outboundSamples,
    });
  }

  for (const ic of inboundCounts) {
    const inboundSamples = (
      db
        .prepare(
          `SELECT from_resource, from_id, kind, payload, created_at
             FROM record_links
            WHERE tenant_id = ? AND to_resource = ? AND to_id = ?
              AND from_resource = ? AND kind = ?
            ORDER BY created_at DESC
            LIMIT ?`,
        )
        .all(tid, resource, id, ic.from_resource, ic.kind, sample) as InboundRow[]
    ).map((r) => ({
      id: r.from_id,
      label: recordLabel(r.from_resource, r.from_id),
      url: recordRoute(r.from_resource, r.from_id),
    }));
    groups.push({
      resource: ic.from_resource,
      count: ic.count,
      kind: ic.kind,
      direction: "inbound",
      samples: inboundSamples,
    });
  }

  // Also include GL-derived connections: any GL journal that references
  // this record as its source. (Common ERP UX: "Show me the journals
  // posted from this invoice".) We check the gl_journals.source_resource
  // / source_record_id — small targeted query.
  const journals = db
    .prepare(
      `SELECT id, number, posting_date, total_debit_minor, total_credit_minor, currency
         FROM gl_journals
        WHERE tenant_id = ? AND source_resource = ? AND source_record_id = ?
        ORDER BY posting_date DESC
        LIMIT ?`,
    )
    .all(tid, resource, id, sample) as Array<{
      id: string;
      number: string;
      posting_date: string;
      total_debit_minor: number;
      total_credit_minor: number;
      currency: string;
    }>;

  if (journals.length > 0) {
    groups.push({
      resource: "gl.journal",
      count: journals.length,
      kind: "posted-from",
      direction: "outbound",
      samples: journals.map((j) => ({
        id: j.id,
        label: `${j.number} — ${(j.total_debit_minor / 100).toFixed(2)} ${j.currency}`,
        url: `#/accounting/journals/${j.id}`,
      })),
    });
  }

  return c.json({ groups });
});

import { store } from '../core/store.ts';
import type { DataCatalogEntry } from '../schemas/types.ts';

export function listCatalogEntries(): DataCatalogEntry[] {
  const entries: DataCatalogEntry[] = [];
  for (const conn of store.connections.values()) {
    const tblMap = store.connectionTables.get(conn.id);
    if (!tblMap) continue;
    for (const tbl of tblMap.values()) {
      const id = `${conn.id}:${tbl.schema}.${tbl.name}`;
      const ov = store.catalogOverrides.get(id);
      const hasPiiCol = tbl.columns.some((c) => /email|first_name|last_name|phone/i.test(c.name));
      entries.push({
        id,
        connectionId: conn.id,
        connectionName: conn.name,
        schema: tbl.schema,
        tableName: tbl.name,
        classification: ov?.classification || (hasPiiCol ? 'Restricted (PII)' : 'Internal'),
        owner: ov?.owner || 'Data Engineering',
        domain: ov?.domain || (tbl.schema === 'ERP' ? 'Finance & ERP' : 'Core Operations'),
        glossaryTerm: ov?.glossaryTerm || (hasPiiCol ? 'Customer PII' : 'Operational Ledger'),
        description: ov?.description || tbl.description || `${tbl.schema}.${tbl.name} dataset`,
        rowCount: tbl.rows.length,
        columnCount: tbl.columns.length,
      });
    }
  }
  return entries;
}

import type { MirahPushLog, MirahTargetConfig, SQLResultColumn } from '../../frontend/shared/types.ts';

export interface StoredMirahTarget extends MirahTargetConfig {
  authToken?: string;
}

export async function pushDatasetToMirah(
  target: StoredMirahTarget,
  payload: {
    connectionName: string;
    sourceQuery?: string;
    tableName?: string;
    columns: SQLResultColumn[];
    rows: unknown[][];
  },
): Promise<MirahPushLog> {
  const start = performance.now();
  const rowObjects = payload.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    payload.columns.forEach((col, idx) => {
      obj[col.name || col.label || `col_${idx}`] = row[idx] ?? null;
    });
    return obj;
  });

  const bodyData =
    target.payloadFormat === 'rows'
      ? rowObjects
      : {
          source: target.sourceKey,
          platform: 'ForgeBox-Enterprise-Oracle-Bridge',
          connection: payload.connectionName,
          table: payload.tableName || null,
          query: payload.sourceQuery || null,
          timestamp: new Date().toISOString(),
          rowCount: rowObjects.length,
          columns: payload.columns.map((c) => ({
            name: c.name,
            type: c.typeName,
            dataKind: c.dataKind,
          })),
          rows: rowObjects,
        };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
  };
  if (target.authToken) {
    const headerName = target.authHeaderName?.trim() || 'Authorization';
    headers[headerName] =
      headerName.toLowerCase() === 'authorization' && !target.authToken.startsWith('Bearer ')
        ? `Bearer ${target.authToken}`
        : target.authToken;
  }

  try {
    const res = await fetch(target.endpointUrl, {
      method: target.method,
      headers,
      body: JSON.stringify(bodyData),
      signal: AbortSignal.timeout(15000),
    });

    const text = await res.text().catch(() => '');
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    return {
      id: `push-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      targetName: target.name,
      endpointUrl: target.endpointUrl,
      rowCount: rowObjects.length,
      httpStatus: res.status,
      ok: res.ok,
      durationMs,
      responsePreview: text.slice(0, 400) || res.statusText || `HTTP ${res.status}`,
    };
  } catch (err) {
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    return {
      id: `push-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      targetName: target.name,
      endpointUrl: target.endpointUrl,
      rowCount: rowObjects.length,
      httpStatus: 0,
      ok: false,
      durationMs,
      responsePreview: err instanceof Error ? err.message : 'Network error sending to MIRAH-BI',
    };
  }
}

import { store } from '../core/store.ts';
import type { ConnectionConfig, EtlPipeline, SavedScript } from '../schemas/types.ts';

export class WorkspaceRepository {
  listConnections(): ConnectionConfig[] {
    return Array.from(store.connections.values());
  }

  getConnection(id: string): ConnectionConfig | undefined {
    return store.connections.get(id);
  }

  listScripts(): SavedScript[] {
    return Array.from(store.scripts.values());
  }

  listPipelines(): EtlPipeline[] {
    return Array.from(store.etlPipelines.values());
  }
}

export const workspaceRepository = new WorkspaceRepository();

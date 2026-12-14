import type { ConnectionConfig, EtlPipeline, SavedScript, UserProfile } from '../schemas/types.ts';

export interface WorkspaceEntityGraph {
  connections: ConnectionConfig[];
  scripts: SavedScript[];
  pipelines: EtlPipeline[];
  users: UserProfile[];
}

export const ENTERPRISE_PLATFORM_METADATA = {
  productName: 'ForgeBox Enterprise Platform',
  edition: 'Enterprise Multi-Cloud',
  version: '26.3.0',
};

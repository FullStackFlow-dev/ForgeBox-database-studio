export type ForgeBoxRouteId =
  | 'workspace'
  | 'connections'
  | 'modeling'
  | 'query_builder'
  | 'preparation'
  | 'import'
  | 'export'
  | 'etl'
  | 'catalog'
  | 'lineage'
  | 'governance'
  | 'quality'
  | 'ai'
  | 'monitoring'
  | 'marketplace'
  | 'admin';

export interface ForgeBoxRouteDefinition {
  id: ForgeBoxRouteId;
  section: 'core' | 'design' | 'enterprise';
  path: string;
}

export const STUDIO_ROUTES: ForgeBoxRouteDefinition[] = [
  { id: 'workspace', section: 'core', path: '/workspace' },
  { id: 'connections', section: 'core', path: '/connections' },
  { id: 'modeling', section: 'design', path: '/modeling' },
  { id: 'query_builder', section: 'design', path: '/query-builder' },
  { id: 'preparation', section: 'design', path: '/preparation' },
  { id: 'import', section: 'design', path: '/import' },
  { id: 'export', section: 'design', path: '/export' },
  { id: 'etl', section: 'design', path: '/etl' },
  { id: 'catalog', section: 'enterprise', path: '/catalog' },
  { id: 'lineage', section: 'enterprise', path: '/lineage' },
  { id: 'governance', section: 'enterprise', path: '/governance' },
  { id: 'quality', section: 'enterprise', path: '/quality' },
  { id: 'ai', section: 'enterprise', path: '/ai-assistant' },
  { id: 'monitoring', section: 'enterprise', path: '/monitoring' },
  { id: 'marketplace', section: 'enterprise', path: '/marketplace' },
  { id: 'admin', section: 'enterprise', path: '/administration' },
];

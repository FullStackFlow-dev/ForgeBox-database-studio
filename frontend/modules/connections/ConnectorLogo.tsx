import React from 'react';
import {
  siApacheairflow,
  siApachecassandra,
  siApacheflink,
  siApachehadoop,
  siApachekafka,
  siApachenifi,
  siApacheparquet,
  siApachespark,
  siApachesuperset,
  siCouchbase,
  siDatabricks,
  siElasticsearch,
  siGooglebigquery,
  siGooglecloud,
  siGooglecloudstorage,
  siGrafana,
  siJson,
  siJira,
  siLooker,
  siMariadb,
  siMetabase,
  siMinio,
  siMongodb,
  siMysql,
  siNeo4j,
  siOdoo,
  siPostgresql,
  siQlik,
  siRedis,
  siSap,
  siSnowflake,
  siSqlite,
  siTeradata,
  type SimpleIcon,
} from 'simple-icons';
import {
  getConnectorById,
  resolveConnectorForDriver,
  type ConnectorSpec,
} from '../../shared/connectorRegistry';

interface ConnectorLogoProps {
  connectorId?: string;
  driverId?: string;
  nameHint?: string;
  darkMode?: boolean;
  size?: number;
  className?: string;
}

const SIMPLE_ICON_MAP: Record<string, { icon: SimpleIcon; darkHex?: string }> = {
  postgresql: { icon: siPostgresql, darkHex: '60A5FA' },
  azure_postgres: { icon: siPostgresql, darkHex: '60A5FA' },
  sqlite: { icon: siSqlite, darkHex: '38BDF8' },
  mysql: { icon: siMysql, darkHex: '38BDF8' },
  mariadb: { icon: siMariadb, darkHex: 'F59E0B' },
  mongodb: { icon: siMongodb, darkHex: '4ADE80' },
  snowflake: { icon: siSnowflake, darkHex: '38BDF8' },
  databricks: { icon: siDatabricks },
  cassandra: { icon: siApachecassandra, darkHex: '38BDF8' },
  redis: { icon: siRedis },
  elasticsearch: { icon: siElasticsearch, darkHex: '2DD4BF' },
  neo4j: { icon: siNeo4j, darkHex: '60A5FA' },
  couchbase: { icon: siCouchbase },
  bigquery: { icon: siGooglebigquery, darkHex: '60A5FA' },
  spark: { icon: siApachespark },
  airflow: { icon: siApacheairflow },
  kafka: { icon: siApachekafka, darkHex: 'F8FAFC' },
  hadoop: { icon: siApachehadoop },
  nifi: { icon: siApachenifi, darkHex: '7DD3FC' },
  flink: { icon: siApacheflink },
  grafana: { icon: siGrafana },
  superset: { icon: siApachesuperset },
  metabase: { icon: siMetabase },
  gcp: { icon: siGooglecloud },
  gcs: { icon: siGooglecloudstorage },
  sap: { icon: siSap },
  sap_hana: { icon: siSap },
  odoo: { icon: siOdoo, darkHex: 'C084FC' },
  jira: { icon: siJira, darkHex: '60A5FA' },
  minio: { icon: siMinio, darkHex: 'FB7185' },
  looker: { icon: siLooker, darkHex: '818CF8' },
  qlik: { icon: siQlik },
  teradata: { icon: siTeradata },
  parquet: { icon: siApacheparquet, darkHex: '60A5FA' },
  json: { icon: siJson, darkHex: 'FACC15' },
};

export const ConnectorLogo: React.FC<ConnectorLogoProps> = ({
  connectorId,
  driverId,
  nameHint,
  darkMode = false,
  size = 24,
  className = '',
}) => {
  const spec: ConnectorSpec =
    (connectorId ? getConnectorById(connectorId) : undefined) ||
    resolveConnectorForDriver(driverId, nameHint);

  const id = spec.id;
  const siEntry = SIMPLE_ICON_MAP[id];
  const ink = darkMode ? '#F8FAFC' : '#0F172A';

  const renderFallbackBrandMark = () => {
    switch (id) {
      case 'oracle':
        return (
          <>
            {/* Official Oracle Red Capsule Wordmark Ring */}
            <rect
              x="2"
              y="6.8"
              width="20"
              height="10.4"
              rx="5.2"
              fill="none"
              stroke="#F80000"
              strokeWidth="3.3"
            />
          </>
        );

      case 'oci':
        return (
          <>
            <path
              d="M7.2 17.6H16.8C19.2 17.6 21 15.8 21 13.5C21 11.4 19.5 9.8 17.4 9.5C16.8 6.8 14.4 5 11.6 5C8.5 5 6 7.3 5.8 10.4C4 10.9 3 12.4 3 14.2C3 16.1 4.6 17.6 6.5 17.6H7.2Z"
              fill="#F80000"
              fillOpacity={darkMode ? 0.22 : 0.12}
              stroke="#F80000"
              strokeWidth="1.7"
            />
            <rect
              x="7.6"
              y="10.9"
              width="8.8"
              height="4.2"
              rx="2.1"
              fill="none"
              stroke="#F80000"
              strokeWidth="1.8"
            />
          </>
        );

      case 'sqlserver':
        return (
          <>
            {/* Microsoft SQL Server Database + Red Emblem */}
            <ellipse cx="10.5" cy="5.8" rx="6.5" ry="2.4" fill="#CC2927" />
            <path
              d="M4 5.8V11C4 12.3 6.9 13.4 10.5 13.4C14.1 13.4 17 12.3 17 11V5.8"
              fill="none"
              stroke="#CC2927"
              strokeWidth="1.9"
            />
            <path
              d="M4 11V16.8C4 18.1 6.9 19.2 10.5 19.2C14.1 19.2 17 18.1 17 16.8V11"
              fill="none"
              stroke="#EF4444"
              strokeWidth="1.9"
            />
            <rect x="13" y="13.2" width="8.5" height="6.8" rx="1.3" fill="#B91C1C" />
            <text
              x="17.25"
              y="18.1"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="4.6"
              fontWeight="800"
              fontFamily="sans-serif"
            >
              SQL
            </text>
          </>
        );

      case 'db2':
        return (
          <>
            {/* IBM 8-Bar Style Db2 Mark */}
            <rect x="3" y="4.5" width="18" height="2.4" rx="0.8" fill="#0F62FE" />
            <rect x="3" y="8.4" width="18" height="2.4" rx="0.8" fill="#0F62FE" />
            <rect x="3" y="12.3" width="18" height="2.4" rx="0.8" fill={darkMode ? '#60A5FA' : '#1D4ED8'} />
            <rect x="3" y="16.2" width="18" height="2.4" rx="0.8" fill="#0F62FE" />
          </>
        );

      case 'aws':
        return (
          <>
            <text
              x="12"
              y="12.2"
              textAnchor="middle"
              fill={ink}
              fontSize="7.5"
              fontWeight="800"
              fontFamily="sans-serif"
            >
              aws
            </text>
            <path
              d="M4.5 15.2C8.8 18.6 14.8 18.6 19.2 15"
              fill="none"
              stroke="#FF9900"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M17.2 14.1L19.7 14.8L18.7 17.2"
              fill="none"
              stroke="#FF9900"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </>
        );

      case 'azure':
      case 'azure_blob':
        return (
          <>
            <path
              d="M10.4 4.2L4 18.8H8.8L12.3 10.4L15.4 16.3H10.5L9.2 18.8H20L13.6 4.2H10.4Z"
              fill="#0078D4"
            />
            {id === 'azure_blob' && (
              <rect x="13.5" y="13.2" width="7" height="6" rx="1.2" fill="#38BDF8" />
            )}
          </>
        );

      case 'synapse':
        return (
          <>
            <polygon
              points="12,2.8 20.2,7.5 20.2,16.5 12,21.2 3.8,16.5 3.8,7.5"
              fill="none"
              stroke="#0078D4"
              strokeWidth="2.1"
            />
            <polygon points="12,7 16.5,9.6 16.5,14.4 12,17 7.5,14.4 7.5,9.6" fill="#38BDF8" />
          </>
        );

      case 'redshift':
        return (
          <>
            <polygon points="12,3.2 15.6,5.2 15.6,18.8 12,20.8 8.4,18.8 8.4,5.2" fill="#8C4FFF" />
            <polygon points="4.2,7 7.4,5.4 7.4,18.6 4.2,17" fill="#6D28D9" />
            <polygon points="19.8,7 16.6,5.4 16.6,18.6 19.8,17" fill="#A78BFA" />
          </>
        );

      case 'dynamodb':
        return (
          <>
            <ellipse cx="12" cy="6" rx="6.8" ry="2.4" fill="#4053D6" />
            <path
              d="M5.2 6V17.4C5.2 18.7 8.2 19.8 12 19.8C15.8 19.8 18.8 18.7 18.8 17.4V6"
              fill="none"
              stroke="#4053D6"
              strokeWidth="1.9"
            />
            <path d="M13 8.4L9.5 13.5H12.4L11 18L15 12.5H12L13 8.4Z" fill="#FACC15" />
          </>
        );

      case 's3':
        return (
          <>
            <path
              d="M5.2 6.5L7.4 18.8H16.6L18.8 6.5H5.2Z"
              fill="#569A31"
              fillOpacity="0.22"
              stroke="#569A31"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <ellipse cx="12" cy="6.5" rx="6.8" ry="2.2" fill="#569A31" />
          </>
        );

      case 'powerbi':
        return (
          <>
            <rect x="4.5" y="12.5" width="3.8" height="7" rx="1" fill="#EAB308" />
            <rect x="10.1" y="8.8" width="3.8" height="10.7" rx="1" fill="#FACC15" />
            <rect x="15.7" y="4.5" width="3.8" height="15" rx="1" fill="#FDE047" stroke="#CA8A04" strokeWidth="0.6" />
          </>
        );

      case 'tableau':
        return (
          <>
            <path d="M12 4V9M9.5 6.5H14.5" stroke="#E97627" strokeWidth="2" strokeLinecap="round" />
            <path d="M12 15V20M9.5 17.5H14.5" stroke="#2563EB" strokeWidth="2" strokeLinecap="round" />
            <path d="M6.5 9.5V14.5M4 12H9" stroke="#E11D48" strokeWidth="2" strokeLinecap="round" />
            <path d="M17.5 9.5V14.5M15 12H20" stroke="#0EA5E9" strokeWidth="2" strokeLinecap="round" />
          </>
        );

      case 'salesforce':
        return (
          <>
            <path
              d="M7.5 17H16.8C19 17 20.6 15.4 20.6 13.3C20.6 11.4 19.2 9.9 17.3 9.7C16.7 7.1 14.4 5.5 11.8 5.5C9.2 5.5 7 7.3 6.5 9.7C4.5 10 3.2 11.6 3.2 13.5C3.2 15.5 4.8 17 6.8 17H7.5Z"
              fill="#00A1E0"
            />
          </>
        );

      case 'dynamics365':
        return (
          <>
            <path d="M6.5 4.5L17.5 10L11 13.5L6.5 11V4.5Z" fill={darkMode ? '#60A5FA' : '#002050'} />
            <path d="M6.5 12.2L15 15.5L6.5 19.5V12.2Z" fill="#3B82F6" />
          </>
        );

      case 'vertica':
        return <path d="M4.5 5.5L12 19L19.5 5.5H15.8L12 13L8.2 5.5H4.5Z" fill="#0073E7" />;

      case 'servicenow':
        return (
          <>
            <path
              d="M6.5 17.5C4.5 15.8 3.5 13.3 4.2 10.6C5 7.4 8.2 5 12 5C15.8 5 19 7.4 19.8 10.6C20.5 13.3 19.5 15.8 17.5 17.5"
              fill="none"
              stroke="#62D84E"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <circle cx="12" cy="13.2" r="2.2" fill="#62D84E" />
          </>
        );

      default:
        return (
          <>
            <rect
              x="3.5"
              y="3.5"
              width="17"
              height="17"
              rx="4"
              fill={spec.primaryColor}
              fillOpacity={darkMode ? 0.25 : 0.14}
              stroke={spec.primaryColor}
              strokeWidth="1.8"
            />
            <text
              x="12"
              y="14.5"
              textAnchor="middle"
              fill={darkMode ? '#F8FAFC' : spec.primaryColor}
              fontSize="6.8"
              fontWeight="700"
              fontFamily="monospace"
            >
              {spec.shortName.slice(0, 4)}
            </text>
          </>
        );
    }
  };

  const iconColor = siEntry
    ? `#${darkMode && siEntry.darkHex ? siEntry.darkHex : siEntry.icon.hex}`
    : undefined;

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-md ${
        darkMode ? 'bg-slate-800/85 ring-1 ring-slate-700/80' : 'bg-white ring-1 ring-slate-200/90'
      } ${className}`}
      style={{ width: size, height: size }}
      title={`${spec.name} · ${spec.typeLabel}`}
      data-logo-theme={darkMode ? spec.logo_dark : spec.logo_light}
    >
      {siEntry ? (
        <svg
          width={Math.round(size * 0.72)}
          height={Math.round(size * 0.72)}
          viewBox="0 0 24 24"
          fill={iconColor}
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label={siEntry.icon.title}
        >
          <path d={siEntry.icon.path} />
        </svg>
      ) : (
        <svg
          width={Math.round(size * 0.78)}
          height={Math.round(size * 0.78)}
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {renderFallbackBrandMark()}
        </svg>
      )}
    </span>
  );
};

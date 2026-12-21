import type {
  AuditLogEntry,
  ComputeWarehouse,
  ConnectionConfig,
  DataCatalogEntry,
  DataQualityRule,
  DatabasePrincipal,
  DatabaseRoutineObject,
  DriverInfo,
  EtlPipeline,
  GlossaryTerm,
  LakehouseSnapshot,
  MarketplaceExtension,
  MirahPushLog,
  MirahSyncJob,
  NotebookDocument,
  NotebookKernelSession,
  QualityRunHistoryItem,
  RbacPolicy,
  SavedScript,
  ServerConfiguration,
  SqlHistoryEntry,
  TableData,
  TeamInfo,
  UserProfile,
} from '../../frontend/shared/types.ts';
import type { StoredMirahTarget } from '../connectors/mirahConnector.ts';
import { evaluateQualityRule, recordLakehouseSnapshot } from '../services/lakehouseEngine.ts';

export const DRIVERS: DriverInfo[] = [
  // Core Databases
  {
    id: 'postgresql:postgres-jdbc',
    name: 'PostgreSQL',
    driverClassName: 'org.postgresql.Driver',
    defaultPort: '5432',
    defaultDatabase: 'postgres',
    defaultUser: 'postgres',
    category: 'Database',
    supportsSsl: true,
    description: 'PostgreSQL relational database',
    badgeColor: '#336791',
  },
  {
    id: 'sqlserver:microsoft',
    name: 'SQL Server',
    driverClassName: 'com.microsoft.sqlserver.jdbc.SQLServerDriver',
    defaultPort: '1433',
    defaultDatabase: 'master',
    defaultUser: 'sa',
    category: 'Database',
    supportsSsl: true,
    description: 'Microsoft SQL Server',
    badgeColor: '#B91C1C',
  },
  {
    id: 'oracle:oracle_thin',
    name: 'Oracle',
    driverClassName: 'oracle.jdbc.OracleDriver',
    defaultPort: '1521',
    defaultDatabase: 'ORCL',
    defaultUser: 'system',
    category: 'Database',
    supportsSsl: true,
    description: 'Oracle Thin Mode direct TCP connector (agentless)',
    badgeColor: '#DC2626',
  },
  {
    id: 'mysql:mysql8',
    name: 'MySQL',
    driverClassName: 'com.mysql.cj.jdbc.Driver',
    defaultPort: '3306',
    defaultDatabase: 'mysql',
    defaultUser: 'root',
    category: 'Database',
    supportsSsl: true,
    description: 'MySQL 8+ relational engine',
    badgeColor: '#00758F',
  },
  {
    id: 'mysql:mariaDB',
    name: 'MariaDB',
    driverClassName: 'org.mariadb.jdbc.Driver',
    defaultPort: '3306',
    defaultDatabase: 'mariadb',
    defaultUser: 'root',
    category: 'Database',
    supportsSsl: true,
    description: 'MariaDB enterprise server',
    badgeColor: '#C0765A',
  },
  {
    id: 'sqlite:sqlite_jdbc',
    name: 'SQLite',
    driverClassName: 'org.sqlite.JDBC',
    defaultDatabase: 'local.db',
    category: 'Database',
    embedded: true,
    description: 'Embedded SQLite database file',
    badgeColor: '#0F766E',
  },
  {
    id: 'snowflake:snowflake_jdbc',
    name: 'Snowflake',
    driverClassName: 'net.snowflake.client.jdbc.SnowflakeDriver',
    defaultPort: '443',
    defaultDatabase: 'ANALYTICS_DB',
    defaultUser: 'DATA_ENG',
    category: 'Database',
    supportsSsl: true,
    description: 'Snowflake Cloud Data Cloud',
    badgeColor: '#0284C7',
  },
  {
    id: 'mongodb:mongo_jdbc',
    name: 'MongoDB',
    driverClassName: 'com.mongodb.jdbc.MongoDriver',
    defaultPort: '27017',
    defaultDatabase: 'app_docs',
    defaultUser: 'admin',
    category: 'Database',
    supportsSsl: true,
    description: 'MongoDB document store (SQL / Aggregation view)',
    badgeColor: '#15803D',
  },
  // Cloud Managed Databases
  {
    id: 'cloud:aws_rds',
    name: 'AWS RDS',
    driverClassName: 'software.aws.rds.jdbc.Driver',
    defaultPort: '5432',
    defaultDatabase: 'rds_prod',
    defaultUser: 'rdsadmin',
    category: 'Cloud',
    supportsSsl: true,
    description: 'Amazon RDS (PostgreSQL / MySQL / Oracle)',
    badgeColor: '#EA580C',
  },
  {
    id: 'cloud:azure_sql',
    name: 'Azure SQL',
    driverClassName: 'com.microsoft.sqlserver.jdbc.SQLServerDriver',
    defaultPort: '1433',
    defaultDatabase: 'azuredb',
    defaultUser: 'sqladmin',
    category: 'Cloud',
    supportsSsl: true,
    description: 'Microsoft Azure SQL Database',
    badgeColor: '#2563EB',
  },
  {
    id: 'cloud:azure_postgres',
    name: 'Azure PostgreSQL',
    driverClassName: 'org.postgresql.Driver',
    defaultPort: '5432',
    defaultDatabase: 'postgres',
    defaultUser: 'pgadmin',
    category: 'Cloud',
    supportsSsl: true,
    description: 'Azure Database for PostgreSQL Flexible Server',
    badgeColor: '#1D4ED8',
  },
  {
    id: 'cloud:gcp_sql',
    name: 'Google Cloud SQL',
    driverClassName: 'com.google.cloud.sql.postgres.SocketFactory',
    defaultPort: '5432',
    defaultDatabase: 'cloudsql',
    defaultUser: 'postgres',
    category: 'Cloud',
    supportsSsl: true,
    description: 'Google Cloud SQL managed instance',
    badgeColor: '#0284C7',
  },
  // Data Platforms
  {
    id: 'platform:databricks',
    name: 'Databricks',
    driverClassName: 'com.databricks.client.jdbc.Driver',
    defaultPort: '443',
    defaultDatabase: 'hive_metastore',
    defaultUser: 'token',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Databricks Lakehouse SQL Warehouse',
    badgeColor: '#DC2626',
  },
  {
    id: 'platform:bigquery',
    name: 'BigQuery',
    driverClassName: 'com.simba.googlebigquery.jdbc.Driver',
    defaultPort: '443',
    defaultDatabase: 'analytics_dataset',
    defaultUser: 'service_account',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Google BigQuery analytical SQL platform',
    badgeColor: '#2563EB',
  },
  {
    id: 'platform:redshift',
    name: 'Redshift',
    driverClassName: 'com.amazon.redshift.jdbc.Driver',
    defaultPort: '5439',
    defaultDatabase: 'dev',
    defaultUser: 'awsuser',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Amazon Redshift analytical cluster',
    badgeColor: '#7C3AED',
  },
  {
    id: 'platform:synapse',
    name: 'Synapse',
    driverClassName: 'com.microsoft.sqlserver.jdbc.SQLServerDriver',
    defaultPort: '1433',
    defaultDatabase: 'synapse_pool',
    defaultUser: 'sqladminuser',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Azure Synapse Analytics dedicated SQL pool',
    badgeColor: '#0369A1',
  },
  // File Connectors
  {
    id: 'file:csv',
    name: 'CSV',
    driverClassName: 'io.forgebox.files.CsvDriver',
    defaultDatabase: 'datasets_csv',
    category: 'File',
    embedded: true,
    description: 'Delimited CSV / TSV flat dataset',
    badgeColor: '#0D9488',
  },
  {
    id: 'file:excel',
    name: 'Excel',
    driverClassName: 'io.forgebox.files.ExcelDriver',
    defaultDatabase: 'workbooks',
    category: 'File',
    embedded: true,
    description: 'Microsoft Excel (.xlsx / .xls) workbook',
    badgeColor: '#16A34A',
  },
  {
    id: 'file:json',
    name: 'JSON',
    driverClassName: 'io.forgebox.files.JsonDriver',
    defaultDatabase: 'json_docs',
    category: 'File',
    embedded: true,
    description: 'JSON / NDJSON structured records',
    badgeColor: '#CA8A04',
  },
  {
    id: 'file:xml',
    name: 'XML',
    driverClassName: 'io.forgebox.files.XmlDriver',
    defaultDatabase: 'xml_feeds',
    category: 'File',
    embedded: true,
    description: 'XML hierarchical feed',
    badgeColor: '#D97706',
  },
  {
    id: 'file:parquet',
    name: 'Parquet',
    driverClassName: 'io.forgebox.files.ParquetDriver',
    defaultDatabase: 'lake_parquet',
    category: 'File',
    embedded: true,
    description: 'Apache Parquet columnar dataset',
    badgeColor: '#4F46E5',
  },
  {
    id: 'ibm:db2_jdbc',
    name: 'IBM Db2',
    driverClassName: 'com.ibm.db2.jcc.DB2Driver',
    defaultPort: '50000',
    defaultDatabase: 'BLUDB',
    defaultUser: 'db2inst1',
    category: 'Database',
    supportsSsl: true,
    description: 'IBM Db2 enterprise transactional & analytical DBMS',
    badgeColor: '#0F62FE',
  },
  {
    id: 'sap:hana_jdbc',
    name: 'SAP HANA',
    driverClassName: 'com.sap.db.jdbc.Driver',
    defaultPort: '30015',
    defaultDatabase: 'HXE',
    defaultUser: 'SYSTEM',
    category: 'Database',
    supportsSsl: true,
    description: 'SAP HANA in-memory columnar database',
    badgeColor: '#0FAAFF',
  },
  {
    id: 'nosql:cassandra',
    name: 'Apache Cassandra',
    driverClassName: 'com.datastax.oss.driver.api.core.CqlSession',
    defaultPort: '9042',
    defaultDatabase: 'analytics_ks',
    defaultUser: 'cassandra',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Distributed wide-column CQL store',
    badgeColor: '#1287B1',
  },
  {
    id: 'nosql:redis',
    name: 'Redis',
    driverClassName: 'io.lettuce.core.RedisClient',
    defaultPort: '6379',
    defaultDatabase: '0',
    defaultUser: 'default',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'In-memory key-value, streams & vector store',
    badgeColor: '#DC382D',
  },
  {
    id: 'nosql:elasticsearch',
    name: 'Elasticsearch',
    driverClassName: 'org.elasticsearch.xpack.sql.jdbc.EsDriver',
    defaultPort: '9200',
    defaultDatabase: 'logs-prod',
    defaultUser: 'elastic',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Distributed search & ESQL analytics engine',
    badgeColor: '#005571',
  },
  {
    id: 'nosql:neo4j',
    name: 'Neo4j',
    driverClassName: 'org.neo4j.jdbc.Driver',
    defaultPort: '7687',
    defaultDatabase: 'neo4j',
    defaultUser: 'neo4j',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Native property graph database (Cypher)',
    badgeColor: '#018BFF',
  },
  {
    id: 'nosql:couchbase',
    name: 'Couchbase',
    driverClassName: 'com.couchbase.client.java.Cluster',
    defaultPort: '8093',
    defaultDatabase: 'travel-sample',
    defaultUser: 'Administrator',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Multi-model JSON document & SQL++ database',
    badgeColor: '#EA2328',
  },
  {
    id: 'cloud:aws_dynamodb',
    name: 'Amazon DynamoDB',
    driverClassName: 'software.amazon.awssdk.services.dynamodb',
    defaultPort: '443',
    defaultDatabase: 'us-east-1',
    defaultUser: 'iam-role',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'AWS serverless key-value & document store',
    badgeColor: '#4053D6',
  },
  {
    id: 'cloud:oci_autonomous',
    name: 'OCI Autonomous DB',
    driverClassName: 'oracle.jdbc.OracleDriver',
    defaultPort: '1522',
    defaultDatabase: 'ATP_PROD_HIGH',
    defaultUser: 'ADMIN',
    category: 'Cloud',
    supportsSsl: true,
    description: 'Oracle Cloud Infrastructure Autonomous & Object Storage',
    badgeColor: '#F80000',
  },
  {
    id: 'platform:vertica',
    name: 'Vertica',
    driverClassName: 'com.vertica.jdbc.Driver',
    defaultPort: '5433',
    defaultDatabase: 'VMart',
    defaultUser: 'dbadmin',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Massively parallel columnar analytics warehouse',
    badgeColor: '#0073E7',
  },
  {
    id: 'platform:teradata',
    name: 'Teradata',
    driverClassName: 'com.teradata.jdbc.TeraDriver',
    defaultPort: '1025',
    defaultDatabase: 'DBC',
    defaultUser: 'dbc',
    category: 'Data Platform',
    supportsSsl: true,
    description: 'Teradata Vantage enterprise data warehouse',
    badgeColor: '#F37440',
  },
  {
    id: 'platform:spark',
    name: 'Apache Spark',
    driverClassName: 'org.apache.hive.jdbc.HiveDriver',
    defaultPort: '10000',
    defaultDatabase: 'default',
    defaultUser: 'spark',
    category: 'Big Data',
    supportsSsl: true,
    description: 'Distributed Spark SQL Thrift Server',
    badgeColor: '#E25A1C',
  },
  {
    id: 'file:avro',
    name: 'Avro',
    driverClassName: 'io.forgebox.files.AvroDriver',
    defaultDatabase: 'kafka_avro',
    category: 'File',
    embedded: true,
    description: 'Apache Avro event stream files',
    badgeColor: '#7C3AED',
  },
  {
    id: 'clickhouse:clickhouse_jdbc',
    name: 'ClickHouse',
    driverClassName: 'com.clickhouse.jdbc.ClickHouseDriver',
    defaultPort: '8123',
    defaultDatabase: 'default',
    defaultUser: 'default',
    category: 'Analytical',
    supportsSsl: true,
    description: 'High-performance columnar OLAP database',
    badgeColor: '#F59E0B',
  },
  {
    id: 'duckdb:duckdb_jdbc',
    name: 'DuckDB',
    driverClassName: 'org.duckdb.DuckDBDriver',
    defaultDatabase: ':memory:',
    category: 'Embedded',
    embedded: true,
    description: 'In-process analytical SQL database',
    badgeColor: '#EAB308',
  },
  {
    id: 'nosql:opensearch',
    name: 'OpenSearch',
    driverClassName: 'org.opensearch.jdbc.OpenSearchDriver',
    defaultPort: '9200',
    defaultDatabase: 'logs-prod',
    defaultUser: 'admin',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Open-source distributed search & analytics engine',
    badgeColor: '#005EB8',
  },
  {
    id: 'nosql:scylladb',
    name: 'ScyllaDB',
    driverClassName: 'com.scylladb.driver.ScyllaSession',
    defaultPort: '9042',
    defaultDatabase: 'analytics_ks',
    defaultUser: 'cassandra',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Low-latency CQL-compatible wide-column NoSQL store',
    badgeColor: '#0EA5E9',
  },
  {
    id: 'nosql:valkey',
    name: 'Valkey',
    driverClassName: 'io.valkey.client.ValkeyClient',
    defaultPort: '6379',
    defaultDatabase: '0',
    defaultUser: 'default',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Open-source Redis-compatible in-memory key-value store',
    badgeColor: '#7C3AED',
  },
  {
    id: 'nosql:cosmosdb',
    name: 'Azure Cosmos DB',
    driverClassName: 'com.azure.cosmos.CosmosClient',
    defaultPort: '443',
    defaultDatabase: 'app_db',
    defaultUser: 'account',
    category: 'NoSQL',
    supportsSsl: true,
    description: 'Microsoft globally distributed multi-model NoSQL database',
    badgeColor: '#0078D4',
  },
];

function createChinookTables(): Map<string, TableData> {
  const map = new Map<string, TableData>();

  map.set('public.artist', {
    name: 'ARTIST',
    schema: 'PUBLIC',
    type: 'TABLE',
    description: 'Recording artists catalog',
    columns: [
      { name: 'ARTIST_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'NAME', typeName: 'VARCHAR(120)', dataKind: 'STRING', maxLength: 120, required: true },
      { name: 'COUNTRY', typeName: 'VARCHAR(60)', dataKind: 'STRING', maxLength: 60, required: false },
      { name: 'FORMED_YEAR', typeName: 'INTEGER', dataKind: 'NUMERIC', required: false },
    ],
    rows: [
      { ARTIST_ID: 1, NAME: 'AC/DC', COUNTRY: 'Australia', FORMED_YEAR: 1973 },
      { ARTIST_ID: 2, NAME: 'Youssou N\'Dour', COUNTRY: 'Senegal', FORMED_YEAR: 1979 },
      { ARTIST_ID: 3, NAME: 'Aerosmith', COUNTRY: 'USA', FORMED_YEAR: 1970 },
      { ARTIST_ID: 4, NAME: 'Salif Keita', COUNTRY: 'Mali', FORMED_YEAR: 1970 },
      { ARTIST_ID: 5, NAME: 'Alice In Chains', COUNTRY: 'USA', FORMED_YEAR: 1987 },
      { ARTIST_ID: 6, NAME: 'Miles Davis', COUNTRY: 'USA', FORMED_YEAR: 1944 },
      { ARTIST_ID: 7, NAME: 'Queen', COUNTRY: 'UK', FORMED_YEAR: 1970 },
      { ARTIST_ID: 8, NAME: 'Baaba Maal', COUNTRY: 'Senegal', FORMED_YEAR: 1985 },
    ],
  });

  map.set('public.album', {
    name: 'ALBUM',
    schema: 'PUBLIC',
    type: 'TABLE',
    description: 'Music albums linked to artists',
    columns: [
      { name: 'ALBUM_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'TITLE', typeName: 'VARCHAR(160)', dataKind: 'STRING', maxLength: 160, required: true },
      { name: 'ARTIST_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'ARTIST', column: 'ARTIST_ID' } },
      { name: 'RELEASE_YEAR', typeName: 'INTEGER', dataKind: 'NUMERIC', required: false },
    ],
    rows: [
      { ALBUM_ID: 1, TITLE: 'Back in Black', ARTIST_ID: 1, RELEASE_YEAR: 1980 },
      { ALBUM_ID: 2, TITLE: 'Egypt', ARTIST_ID: 2, RELEASE_YEAR: 2004 },
      { ALBUM_ID: 3, TITLE: 'Big Ones', ARTIST_ID: 3, RELEASE_YEAR: 1994 },
      { ALBUM_ID: 4, TITLE: 'Moffou', ARTIST_ID: 4, RELEASE_YEAR: 2002 },
      { ALBUM_ID: 5, TITLE: 'Facelift', ARTIST_ID: 5, RELEASE_YEAR: 1990 },
      { ALBUM_ID: 6, TITLE: 'Kind of Blue', ARTIST_ID: 6, RELEASE_YEAR: 1959 },
      { ALBUM_ID: 7, TITLE: 'A Night at the Opera', ARTIST_ID: 7, RELEASE_YEAR: 1975 },
      { ALBUM_ID: 8, TITLE: 'Missing You (Mi Yeewnii)', ARTIST_ID: 8, RELEASE_YEAR: 2001 },
    ],
  });

  map.set('public.track', {
    name: 'TRACK',
    schema: 'PUBLIC',
    type: 'TABLE',
    description: 'Audio tracks with duration and unit price',
    columns: [
      { name: 'TRACK_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'NAME', typeName: 'VARCHAR(200)', dataKind: 'STRING', maxLength: 200, required: true },
      { name: 'ALBUM_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'ALBUM', column: 'ALBUM_ID' } },
      { name: 'GENRE', typeName: 'VARCHAR(60)', dataKind: 'STRING', maxLength: 60, required: false },
      { name: 'SECONDS', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true },
      { name: 'UNIT_PRICE', typeName: 'DECIMAL(10,2)', dataKind: 'NUMERIC', required: true },
    ],
    rows: [
      { TRACK_ID: 1, NAME: 'Hells Bells', ALBUM_ID: 1, GENRE: 'Rock', SECONDS: 312, UNIT_PRICE: 0.99 },
      { TRACK_ID: 2, NAME: 'Allah', ALBUM_ID: 2, GENRE: 'Mbalax', SECONDS: 268, UNIT_PRICE: 1.29 },
      { TRACK_ID: 3, NAME: 'Walk On Water', ALBUM_ID: 3, GENRE: 'Rock', SECONDS: 295, UNIT_PRICE: 0.99 },
      { TRACK_ID: 4, NAME: 'Yiri', ALBUM_ID: 4, GENRE: 'Afropop', SECONDS: 280, UNIT_PRICE: 1.29 },
      { TRACK_ID: 5, NAME: 'Man In The Box', ALBUM_ID: 5, GENRE: 'Grunge', SECONDS: 286, UNIT_PRICE: 0.99 },
      { TRACK_ID: 6, NAME: 'So What', ALBUM_ID: 6, GENRE: 'Jazz', SECONDS: 562, UNIT_PRICE: 1.29 },
      { TRACK_ID: 7, NAME: 'Bohemian Rhapsody', ALBUM_ID: 7, GENRE: 'Rock', SECONDS: 354, UNIT_PRICE: 1.49 },
      { TRACK_ID: 8, NAME: 'Faab', ALBUM_ID: 8, GENRE: 'Afro-Folk', SECONDS: 318, UNIT_PRICE: 1.29 },
    ],
  });

  map.set('public.customer', {
    name: 'CUSTOMER',
    schema: 'PUBLIC',
    type: 'TABLE',
    description: 'Store customers',
    columns: [
      { name: 'CUSTOMER_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'FIRST_NAME', typeName: 'VARCHAR(60)', dataKind: 'STRING', required: true },
      { name: 'LAST_NAME', typeName: 'VARCHAR(60)', dataKind: 'STRING', required: true },
      { name: 'COMPANY', typeName: 'VARCHAR(100)', dataKind: 'STRING', required: false },
      { name: 'CITY', typeName: 'VARCHAR(60)', dataKind: 'STRING', required: false },
      { name: 'COUNTRY', typeName: 'VARCHAR(60)', dataKind: 'STRING', required: true },
      { name: 'EMAIL', typeName: 'VARCHAR(120)', dataKind: 'STRING', required: true },
    ],
    rows: [
      { CUSTOMER_ID: 1, FIRST_NAME: 'Awa', LAST_NAME: 'Diop', COMPANY: 'Dakar Cloud SARL', CITY: 'Dakar', COUNTRY: 'Senegal', EMAIL: 'awa.diop@dakarcloud.sn' },
      { CUSTOMER_ID: 2, FIRST_NAME: 'Moussa', LAST_NAME: 'Ndiaye', COMPANY: 'Teranga FinTech', CITY: 'Saint-Louis', COUNTRY: 'Senegal', EMAIL: 'm.ndiaye@teranga.sn' },
      { CUSTOMER_ID: 3, FIRST_NAME: 'Aminata', LAST_NAME: 'Koné', COMPANY: 'Lagune Data', CITY: 'Abidjan', COUNTRY: 'Ivory Coast', EMAIL: 'akone@lagunedata.ci' },
      { CUSTOMER_ID: 4, FIRST_NAME: 'Jean-Paul', LAST_NAME: 'Mbarga', COMPANY: null, CITY: 'Douala', COUNTRY: 'Cameroon', EMAIL: 'jpmbarga@camtel.cm' },
      { CUSTOMER_ID: 5, FIRST_NAME: 'Leonie', LAST_NAME: 'Köhler', COMPANY: null, CITY: 'Stuttgart', COUNTRY: 'Germany', EMAIL: 'leonekohler@surfeu.de' },
      { CUSTOMER_ID: 6, FIRST_NAME: 'François', LAST_NAME: 'Tremblay', COMPANY: null, CITY: 'Montréal', COUNTRY: 'Canada', EMAIL: 'ftremblay@gmail.com' },
    ],
  });

  map.set('public.invoice', {
    name: 'INVOICE',
    schema: 'PUBLIC',
    type: 'TABLE',
    description: 'Customer purchase invoices',
    columns: [
      { name: 'INVOICE_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'CUSTOMER_ID', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'CUSTOMER', column: 'CUSTOMER_ID' } },
      { name: 'INVOICE_DATE', typeName: 'DATE', dataKind: 'DATETIME', required: true },
      { name: 'BILLING_COUNTRY', typeName: 'VARCHAR(60)', dataKind: 'STRING', required: true },
      { name: 'TOTAL', typeName: 'DECIMAL(10,2)', dataKind: 'NUMERIC', required: true },
    ],
    rows: [
      { INVOICE_ID: 101, CUSTOMER_ID: 1, INVOICE_DATE: '2026-01-14', BILLING_COUNTRY: 'Senegal', TOTAL: 45.80 },
      { INVOICE_ID: 102, CUSTOMER_ID: 2, INVOICE_DATE: '2026-01-19', BILLING_COUNTRY: 'Senegal', TOTAL: 28.90 },
      { INVOICE_ID: 103, CUSTOMER_ID: 3, INVOICE_DATE: '2026-02-02', BILLING_COUNTRY: 'Ivory Coast', TOTAL: 33.76 },
      { INVOICE_ID: 104, CUSTOMER_ID: 4, INVOICE_DATE: '2026-02-11', BILLING_COUNTRY: 'Cameroon', TOTAL: 21.88 },
      { INVOICE_ID: 105, CUSTOMER_ID: 1, INVOICE_DATE: '2026-03-04', BILLING_COUNTRY: 'Senegal', TOTAL: 19.80 },
      { INVOICE_ID: 106, CUSTOMER_ID: 5, INVOICE_DATE: '2026-03-17', BILLING_COUNTRY: 'Germany', TOTAL: 15.94 },
    ],
  });

  return map;
}

function createAnalyticsTables(): Map<string, TableData> {
  const map = new Map<string, TableData>();

  map.set('public.users', {
    name: 'users',
    schema: 'public',
    type: 'TABLE',
    description: 'Registered platform engineers & analysts',
    columns: [
      { name: 'id', typeName: 'SERIAL', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'email', typeName: 'VARCHAR(160)', dataKind: 'STRING', required: true },
      { name: 'plan', typeName: 'VARCHAR(32)', dataKind: 'STRING', required: true },
      { name: 'is_active', typeName: 'BOOLEAN', dataKind: 'BOOLEAN', required: true },
      { name: 'signup_date', typeName: 'DATE', dataKind: 'DATETIME', required: true },
    ],
    rows: [
      { id: 1, email: 'cheikh@forgebox.io', plan: 'enterprise', is_active: true, signup_date: '2026-01-10' },
      { id: 2, email: 'fatou@cbaobank.sn', plan: 'enterprise', is_active: true, signup_date: '2026-02-14' },
      { id: 3, email: 'priya@dataflow.ai', plan: 'pro', is_active: true, signup_date: '2026-02-22' },
      { id: 4, email: 'jonas@nordic.se', plan: 'free', is_active: false, signup_date: '2026-03-05' },
      { id: 5, email: 'sara@fintech.co', plan: 'pro', is_active: true, signup_date: '2026-03-18' },
    ],
  });

  map.set('public.orders', {
    name: 'orders',
    schema: 'public',
    type: 'TABLE',
    description: 'Subscription billing orders',
    columns: [
      { name: 'order_id', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'user_id', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'users', column: 'id' } },
      { name: 'amount_usd', typeName: 'NUMERIC(10,2)', dataKind: 'NUMERIC', required: true },
      { name: 'status', typeName: 'VARCHAR(32)', dataKind: 'STRING', required: true },
      { name: 'created_at', typeName: 'TIMESTAMP', dataKind: 'DATETIME', required: true },
    ],
    rows: [
      { order_id: 5001, user_id: 1, amount_usd: 499.0, status: 'paid', created_at: '2026-03-01 09:15:00' },
      { order_id: 5002, user_id: 2, amount_usd: 499.0, status: 'paid', created_at: '2026-03-03 14:22:10' },
      { order_id: 5003, user_id: 3, amount_usd: 49.0, status: 'paid', created_at: '2026-03-07 11:04:45' },
      { order_id: 5004, user_id: 5, amount_usd: 49.0, status: 'pending', created_at: '2026-04-01 16:40:00' },
      { order_id: 5005, user_id: 1, amount_usd: 499.0, status: 'paid', created_at: '2026-04-02 09:15:00' },
    ],
  });

  map.set('public.events', {
    name: 'events',
    schema: 'public',
    type: 'TABLE',
    description: 'Telemetry & platform execution events',
    columns: [
      { name: 'event_id', typeName: 'BIGINT', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'user_id', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'users', column: 'id' } },
      { name: 'event_name', typeName: 'VARCHAR(80)', dataKind: 'STRING', required: true },
      { name: 'duration_ms', typeName: 'INTEGER', dataKind: 'NUMERIC', required: false },
    ],
    rows: [
      { event_id: 9001, user_id: 1, event_name: 'sql_query_executed', duration_ms: 18 },
      { event_id: 9002, user_id: 2, event_name: 'connection_opened', duration_ms: 42 },
      { event_id: 9003, user_id: 3, event_name: 'parquet_exported', duration_ms: 115 },
      { event_id: 9004, user_id: 1, event_name: 'etl_pipeline_run', duration_ms: 64 },
      { event_id: 9005, user_id: 5, event_name: 'sql_query_executed', duration_ms: 29 },
    ],
  });

  return map;
}

function createOracleDemoTables(): Map<string, TableData> {
  const map = new Map<string, TableData>();

  map.set('erp.erp_clients', {
    name: 'ERP_CLIENTS',
    schema: 'ERP',
    type: 'TABLE',
    description: 'Oracle ERP active enterprise accounts',
    columns: [
      { name: 'CLIENT_ID', typeName: 'NUMBER(10)', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'CLIENT_NAME', typeName: 'VARCHAR2(120)', dataKind: 'STRING', required: true },
      { name: 'SECTOR', typeName: 'VARCHAR2(80)', dataKind: 'STRING', required: true },
      { name: 'STATUS', typeName: 'VARCHAR2(20)', dataKind: 'STRING', required: true },
    ],
    rows: [
      { CLIENT_ID: 1, CLIENT_NAME: 'Sonatel Telecom', SECTOR: 'Telecommunications', STATUS: 'ACTIVE' },
      { CLIENT_ID: 2, CLIENT_NAME: 'Atlantique Banque WAEMU', SECTOR: 'Banking', STATUS: 'ACTIVE' },
      { CLIENT_ID: 3, CLIENT_NAME: 'Port Autonome Dakar', SECTOR: 'Logistics', STATUS: 'ACTIVE' },
    ],
  });

  map.set('erp.erp_sales', {
    name: 'ERP_SALES',
    schema: 'ERP',
    type: 'TABLE',
    description: 'Oracle ERP sales ledger',
    columns: [
      { name: 'SALE_ID', typeName: 'NUMBER(10)', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
      { name: 'CLIENT_ID', typeName: 'NUMBER(10)', dataKind: 'NUMERIC', required: true, foreignKey: { table: 'ERP_CLIENTS', column: 'CLIENT_ID' } },
      { name: 'REGION', typeName: 'VARCHAR2(60)', dataKind: 'STRING', required: true },
      { name: 'PRODUCT_CODE', typeName: 'VARCHAR2(40)', dataKind: 'STRING', required: true },
      { name: 'REVENUE_EUR', typeName: 'NUMBER(12,2)', dataKind: 'NUMERIC', required: true },
      { name: 'SALE_DATE', typeName: 'DATE', dataKind: 'DATETIME', required: true },
    ],
    rows: [
      { SALE_ID: 1001, CLIENT_ID: 1, REGION: 'WA-SN', PRODUCT_CODE: 'FORGEBOX-ENT', REVENUE_EUR: 14500.0, SALE_DATE: '2026-12-01' },
      { SALE_ID: 1002, CLIENT_ID: 2, REGION: 'WA-CI', PRODUCT_CODE: 'ORACLE-THIN', REVENUE_EUR: 4200.5, SALE_DATE: '2026-12-03' },
      { SALE_ID: 1003, CLIENT_ID: 3, REGION: 'WA-SN', PRODUCT_CODE: 'ETL-CLUSTER', REVENUE_EUR: 8900.0, SALE_DATE: '2026-12-06' },
      { SALE_ID: 1004, CLIENT_ID: 1, REGION: 'EU-FR', PRODUCT_CODE: 'FORGEBOX-ENT', REVENUE_EUR: 14500.0, SALE_DATE: '2026-12-09' },
      { SALE_ID: 1005, CLIENT_ID: 2, REGION: 'CA-CM', PRODUCT_CODE: 'GOV-SUITE', REVENUE_EUR: 6750.25, SALE_DATE: '2026-12-12' },
    ],
  });

  return map;
}

export type StoredUser = UserProfile;

class ForgeBoxStore {
  startedAt = Date.now();
  connections = new Map<string, ConnectionConfig>();
  connectionPasswords = new Map<string, string>();
  encryptedPasswords = new Map<string, string>();
  encryptedConnectionStrings = new Map<string, string>();
  connectionTables = new Map<string, Map<string, TableData>>();
  connectionRoutines = new Map<string, DatabaseRoutineObject[]>();
  connectionPrincipals = new Map<string, DatabasePrincipal[]>();
  scripts = new Map<string, SavedScript>();
  sqlHistory: SqlHistoryEntry[] = [];
  etlPipelines = new Map<string, EtlPipeline>();
  catalogOverrides = new Map<string, Partial<DataCatalogEntry>>();
  glossaryTerms = new Map<string, GlossaryTerm>();
  auditLogs: AuditLogEntry[] = [];
  marketplaceExtensions = new Map<string, MarketplaceExtension>();

  // Compute Warehouses & Active Execution Registry (Snowflake-style Compute Isolation)
  warehouses = new Map<string, ComputeWarehouse>();
  activeExecutions = new Map<string, { cancelled: boolean; warehouseId: string; startedAt: number }>();

  // Lakehouse Delta/Iceberg Snapshots (Time Travel & Zero-Copy Clone)
  lakehouseSnapshots = new Map<string, LakehouseSnapshot[]>();

  // Data Quality Rules & Compliance History
  qualityRules = new Map<string, DataQualityRule>();
  qualityHistory: QualityRunHistoryItem[] = [];

  // Notebooks (nbformat 4.x) & Kernel Sessions (starts empty: zero pre-filled code)
  notebooks = new Map<string, NotebookDocument>();
  notebookKernels = new Map<string, NotebookKernelSession>();
  notebookCancelledCells = new Set<string>();

  // RBAC Policies & Role Switcher Sessions
  rbacPolicies: RbacPolicy[] = [
    {
      role: 'admin',
      allowedConnections: ['*'],
      allowedSchemas: ['*'],
      canUnmaskPii: true,
      canExecuteWrite: true,
      canManageAdmin: true,
    },
    {
      role: 'data-engineer',
      allowedConnections: ['*'],
      allowedSchemas: ['*'],
      canUnmaskPii: true,
      canExecuteWrite: true,
      canManageAdmin: false,
    },
    {
      role: 'analyst',
      allowedConnections: ['cb-h2-chinook', 'cb-pg-analytics', 'cb-oracle-demo'],
      allowedSchemas: ['PUBLIC', 'public', 'ERP'],
      canUnmaskPii: false,
      canExecuteWrite: false,
      canManageAdmin: false,
    },
    {
      role: 'viewer',
      allowedConnections: ['cb-h2-chinook', 'cb-pg-analytics'],
      allowedSchemas: ['PUBLIC', 'public'],
      canUnmaskPii: false,
      canExecuteWrite: false,
      canManageAdmin: false,
    },
  ];
  sessions = new Map<string, UserProfile>();

  // REST destination configs & streaming jobs (used by ETL Studio REST API destination)
  mirahTargets = new Map<string, StoredMirahTarget>();
  mirahSyncJobs = new Map<string, MirahSyncJob>();
  mirahSyncTimers = new Map<string, ReturnType<typeof setInterval>>();
  mirahPushLogs: MirahPushLog[] = [];

  teams: TeamInfo[] = [
    {
      teamId: 'admin',
      teamName: 'Platform Administrators',
      description: 'Full RBAC control, security providers, connections, and audit trails.',
      permissions: ['admin', 'governance', 'etl', 'sql-execution'],
    },
    {
      teamId: 'data-engineer',
      teamName: 'Data Engineers',
      description: 'Manage ETL pipelines, data preparation, DDL modeling, and SQL execution.',
      permissions: ['etl', 'modeling', 'sql-execution', 'data-view'],
    },
    {
      teamId: 'user',
      teamName: 'Analysts & Developers',
      description: 'SQL workspace, query builder, explorer read/write, and data export.',
      permissions: ['sql-execution', 'data-view'],
    },
  ];
  users = new Map<string, StoredUser>();
  serverConfig: ServerConfiguration = {
    serverName: 'ForgeBox Database Studio Server',
    version: '26.3.0',
    anonymousAccessEnabled: true,
    supportsCustomConnections: true,
    resourceManagerEnabled: true,
    publicCredentialsSaveEnabled: true,
    sqlResultSetRowsLimit: 100000,
    sqlMaxRunningQueries: 100,
    theme: (process.env.CLOUDBEAVER_CORE_THEMING_THEME as 'light' | 'dark' | 'system') || 'light',
    language: process.env.CLOUDBEAVER_CORE_LOCALIZATION || 'fr',
    authProviders: {
      rbac: true,
      ldap: false,
      oauth2: true,
      azureAd: true,
      googleWorkspace: true,
    },
  };

  constructor() {
    this.seed();
  }

  recordAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) {
    this.auditLogs.unshift({
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (this.auditLogs.length > 150) this.auditLogs.length = 150;
  }

  private seed() {
    this.users.set('forgebox-admin', {
      userId: 'forgebox-admin',
      displayName: 'ForgeBox Workspace (Admin)',
      isAnonymous: false,
      teams: ['admin', 'data-engineer', 'user'],
      enabled: true,
      lastLogin: new Date().toISOString(),
    });
    this.users.set('developer', {
      userId: 'developer',
      displayName: 'Data Engineer',
      isAnonymous: false,
      teams: ['data-engineer', 'user'],
      enabled: true,
    });
    this.users.set('analyst', {
      userId: 'analyst',
      displayName: 'BI Analyst (PII Masked)',
      isAnonymous: false,
      teams: ['analyst', 'user'],
      enabled: true,
    });
    this.users.set('viewer', {
      userId: 'viewer',
      displayName: 'Governance Viewer',
      isAnonymous: false,
      teams: ['viewer'],
      enabled: true,
    });

    // Seed Compute Warehouses (Snowflake-style XS -> XL compute isolation)
    const warehousesSeed: ComputeWarehouse[] = [
      {
        id: 'wh-analytics-xs',
        name: 'WH_ANALYTICS_XS',
        size: 'XS',
        maxConcurrency: 4,
        statementTimeoutMs: 5000,
        maxRows: 500,
        runningQueries: 0,
        queueCount: 0,
        creditsPerHour: 1,
        autoSuspendMinutes: 5,
        status: 'RUNNING',
      },
      {
        id: 'wh-bi-s',
        name: 'WH_BI_SERVING_S',
        size: 'S',
        maxConcurrency: 8,
        statementTimeoutMs: 10000,
        maxRows: 2000,
        runningQueries: 0,
        queueCount: 0,
        creditsPerHour: 2,
        autoSuspendMinutes: 10,
        status: 'RUNNING',
      },
      {
        id: 'wh-etl-m',
        name: 'WH_ETL_LAKEHOUSE_M',
        size: 'M',
        maxConcurrency: 12,
        statementTimeoutMs: 20000,
        maxRows: 10000,
        runningQueries: 0,
        queueCount: 0,
        creditsPerHour: 4,
        autoSuspendMinutes: 15,
        status: 'RUNNING',
      },
      {
        id: 'wh-ml-xl',
        name: 'WH_ENTERPRISE_XL',
        size: 'XL',
        maxConcurrency: 24,
        statementTimeoutMs: 30000,
        maxRows: 50000,
        runningQueries: 0,
        queueCount: 0,
        creditsPerHour: 16,
        autoSuspendMinutes: 30,
        status: 'SUSPENDED',
      },
    ];
    for (const wh of warehousesSeed) {
      this.warehouses.set(wh.id, wh);
    }

    const h2Conn: ConnectionConfig = {
      id: 'cb-h2-chinook',
      name: 'Core Commerce (SQLite/H2)',
      driverId: 'sqlite:sqlite_jdbc',
      host: 'localhost',
      port: '',
      instanceName: 'forgebox-local-01',
      databaseName: 'chinook',
      user: 'sa',
      connected: true,
      readOnly: false,
      sslMode: 'disable',
      tlsEnabled: false,
      profile: 'Development',
      favorite: true,
      groupName: 'Core Databases',
      folder: 'Core Databases',
      description: 'Relational music & billing dataset for SQL, Modeling & Quality',
      defaultSchema: 'PUBLIC',
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const pgConn: ConnectionConfig = {
      id: 'cb-pg-analytics',
      name: 'Cloud Analytics (PostgreSQL)',
      driverId: 'postgresql:postgres-jdbc',
      host: 'pg-prod.eu-west.rds.internal',
      port: '5432',
      instanceName: 'rds-postgres-prod',
      databaseName: 'app_analytics',
      user: 'analyst',
      connected: true,
      readOnly: false,
      sslMode: 'verify-full',
      tlsEnabled: true,
      profile: 'Production',
      favorite: true,
      groupName: 'Cloud & Platforms',
      folder: 'Cloud & Platforms',
      description: 'Production PostgreSQL telemetry and billing schema',
      defaultSchema: 'public',
      createdAt: '2026-01-15T00:00:00.000Z',
    };

    const oracleConn: ConnectionConfig = {
      id: 'cb-oracle-demo',
      name: 'Oracle ERP Core (Thin SQL)',
      driverId: 'oracle:oracle_thin',
      mode: 'in-memory',
      host: 'ora-erp.internal',
      port: '1521',
      instanceName: 'ORCLCDB',
      databaseName: 'ORCL',
      serviceName: 'ORCL',
      user: 'ERP',
      connected: true,
      readOnly: false,
      sslMode: 'require',
      tlsEnabled: true,
      profile: 'Production',
      favorite: false,
      groupName: 'Enterprise ERP',
      folder: 'Enterprise ERP',
      description: 'Oracle ERP dataset with direct Thin Mode & ETL support',
      defaultSchema: 'ERP',
      createdAt: '2026-01-20T00:00:00.000Z',
    };

    this.connections.set(h2Conn.id, h2Conn);
    this.connections.set(pgConn.id, pgConn);
    this.connections.set(oracleConn.id, oracleConn);
    this.connectionTables.set(h2Conn.id, createChinookTables());
    this.connectionTables.set(pgConn.id, createAnalyticsTables());
    this.connectionTables.set(oracleConn.id, createOracleDemoTables());

    // Seed Explorer routines (Functions, Procedures, Packages, Triggers, Indexes, Sequences, Views)
    this.connectionRoutines.set(h2Conn.id, [
      {
        name: 'V_ARTIST_CATALOG',
        schema: 'PUBLIC',
        kind: 'SEQUENCE',
        detail: 'START 100 INCREMENT 1',
        definition: 'CREATE SEQUENCE PUBLIC.SEQ_INVOICE_ID START WITH 107 INCREMENT BY 1;',
      },
      {
        name: 'IDX_ALBUM_ARTIST',
        schema: 'PUBLIC',
        kind: 'INDEX',
        detail: 'BTREE ON ALBUM(ARTIST_ID)',
        definition: 'CREATE INDEX IDX_ALBUM_ARTIST ON PUBLIC.ALBUM (ARTIST_ID);',
      },
      {
        name: 'FN_INVOICE_TAX',
        schema: 'PUBLIC',
        kind: 'FUNCTION',
        detail: '(AMOUNT DECIMAL) → DECIMAL',
        definition: 'CREATE FUNCTION PUBLIC.FN_INVOICE_TAX(AMOUNT DECIMAL) RETURNS DECIMAL RETURN AMOUNT * 0.18;',
      },
      {
        name: 'TRG_INVOICE_AUDIT',
        schema: 'PUBLIC',
        kind: 'TRIGGER',
        detail: 'AFTER INSERT ON INVOICE',
        definition: 'CREATE TRIGGER TRG_INVOICE_AUDIT AFTER INSERT ON PUBLIC.INVOICE FOR EACH ROW CALL "io.forgebox.AuditHook";',
      },
    ]);

    this.connectionRoutines.set(pgConn.id, [
      {
        name: 'idx_orders_user_id',
        schema: 'public',
        kind: 'INDEX',
        detail: 'BTREE ON orders(user_id)',
        definition: 'CREATE INDEX idx_orders_user_id ON public.orders USING btree (user_id);',
      },
      {
        name: 'sp_refresh_mrr_metrics',
        schema: 'public',
        kind: 'PROCEDURE',
        detail: '() LANGUAGE plpgsql',
        definition: 'CREATE OR REPLACE PROCEDURE public.sp_refresh_mrr_metrics() LANGUAGE plpgsql AS $$ BEGIN REFRESH MATERIALIZED VIEW public.mv_monthly_mrr; END; $$;',
      },
      {
        name: 'seq_order_id',
        schema: 'public',
        kind: 'SEQUENCE',
        detail: 'BIGINT INCREMENT 1',
        definition: 'CREATE SEQUENCE public.seq_order_id START 5006 INCREMENT 1;',
      },
    ]);

    this.connectionRoutines.set(oracleConn.id, [
      {
        name: 'PKG_ERP_BILLING',
        schema: 'ERP',
        kind: 'PACKAGE',
        detail: 'SPEC + BODY (3 procs)',
        definition: 'CREATE OR REPLACE PACKAGE ERP.PKG_ERP_BILLING AS\n  PROCEDURE SYNC_DAILY_LEDGER(p_region IN VARCHAR2);\n  FUNCTION GET_CLIENT_TOTAL(p_client_id IN NUMBER) RETURN NUMBER;\nEND PKG_ERP_BILLING;',
      },
      {
        name: 'SEQ_ERP_SALE_ID',
        schema: 'ERP',
        kind: 'SEQUENCE',
        detail: 'NOCACHE ORDER',
        definition: 'CREATE SEQUENCE ERP.SEQ_ERP_SALE_ID START WITH 1006 INCREMENT BY 1 NOCACHE;',
      },
      {
        name: 'IDX_ERP_SALES_REGION',
        schema: 'ERP',
        kind: 'INDEX',
        detail: 'BITMAP ON ERP_SALES(REGION)',
        definition: 'CREATE INDEX ERP.IDX_ERP_SALES_REGION ON ERP.ERP_SALES (REGION);',
      },
    ]);

    const defaultPrincipals: DatabasePrincipal[] = [
      { name: 'dba_admin', kind: 'ROLE', privileges: ['ALL PRIVILEGES', 'CREATE USER', 'ALTER SYSTEM'] },
      { name: 'data_engineer', kind: 'ROLE', privileges: ['SELECT', 'INSERT', 'UPDATE', 'CREATE TABLE', 'EXECUTE'] },
      { name: 'readonly_analyst', kind: 'ROLE', privileges: ['SELECT'] },
      { name: 'forgebox_etl', kind: 'USER', privileges: ['data_engineer'] },
    ];
    this.connectionPrincipals.set(h2Conn.id, defaultPrincipals);
    this.connectionPrincipals.set(pgConn.id, defaultPrincipals);
    this.connectionPrincipals.set(oracleConn.id, defaultPrincipals);

    // Seed REST endpoint target
    this.mirahTargets.set('mirah-default', {
      id: 'mirah-default',
      name: 'External REST Source (miratics.app)',
      endpointUrl: 'https://miratics.app/sources',
      method: 'POST',
      sourceKey: 'oracle_erp_live',
      authHeaderName: 'Authorization',
      payloadFormat: 'wrapped',
      createdAt: '2026-12-14T00:00:00.000Z',
    });

    // Seed saved scripts
    const initialScripts: SavedScript[] = [
      {
        id: 'script-1',
        name: 'Top Artists & Albums.sql',
        connectionId: 'cb-h2-chinook',
        content: `-- Query albums joined with recording artists\nSELECT a.ALBUM_ID, a.TITLE, ar.NAME AS ARTIST, a.RELEASE_YEAR\nFROM PUBLIC.ALBUM a\nJOIN PUBLIC.ARTIST ar ON a.ARTIST_ID = ar.ARTIST_ID\nORDER BY a.RELEASE_YEAR DESC;`,
        updatedAt: '2026-11-30T10:15:00.000Z',
      },
      {
        id: 'script-2',
        name: 'Customer Revenue Summary.sql',
        connectionId: 'cb-h2-chinook',
        content: `-- Aggregate customer invoice revenue by country\nSELECT BILLING_COUNTRY, COUNT(*) AS INVOICE_COUNT, SUM(TOTAL) AS TOTAL_REVENUE\nFROM PUBLIC.INVOICE\nGROUP BY BILLING_COUNTRY\nORDER BY TOTAL_REVENUE DESC;`,
        updatedAt: '2026-11-30T11:30:00.000Z',
      },
      {
        id: 'script-3',
        name: 'Enterprise Users & Orders.sql',
        connectionId: 'cb-pg-analytics',
        content: `-- Inspect active users and subscription orders\nSELECT u.email, u.plan, o.amount_usd, o.status\nFROM public.users u\nJOIN public.orders o ON u.id = o.user_id\nWHERE u.is_active = true\nORDER BY o.amount_usd DESC;`,
        updatedAt: '2026-11-30T14:00:00.000Z',
      },
    ];
    for (const sc of initialScripts) {
      this.scripts.set(sc.id, sc);
    }

    // Seed ETL Pipelines (Multi-Task DAG Workflows + Lakehouse formats)
    this.etlPipelines.set('etl-1', {
      id: 'etl-1',
      name: 'Oracle ERP Sales → Delta Lake Gold',
      sourceConnectionId: 'cb-oracle-demo',
      sourceSql: 'SELECT SALE_ID, REGION, PRODUCT_CODE, REVENUE_EUR, SALE_DATE FROM ERP.ERP_SALES;',
      transforms: [
        { id: 't1', kind: 'trim', label: 'Trim whitespace across all text columns' },
        { id: 't2', kind: 'deduplicate', label: 'Remove duplicate records' },
        { id: 't3', kind: 'add_timestamp', label: 'Append PROCESSED_AT audit column' },
      ],
      destinationType: 'DELTA_LAKE',
      destinationConnectionId: 'cb-pg-analytics',
      destinationTarget: 'public.erp_sales_curated',
      triggerType: 'cron',
      scheduleCron: '0 */6 * * *',
      maxRetries: 2,
      tasks: [
        {
          id: 'task-extract-clients',
          name: 'Validate ERP_CLIENTS Dimensions',
          sql: 'SELECT CLIENT_ID, CLIENT_NAME, SECTOR FROM ERP.ERP_CLIENTS;',
          dependsOn: [],
          params: { region: 'WA-SN' },
          retries: 1,
          timeoutSec: 30,
          status: 'SUCCESS',
          lastDurationMs: 4,
        },
        {
          id: 'task-extract-sales',
          name: 'Extract & Enrich ERP_SALES Ledger',
          sql: 'SELECT SALE_ID, REGION, PRODUCT_CODE, REVENUE_EUR, SALE_DATE FROM ERP.ERP_SALES;',
          dependsOn: ['task-extract-clients'],
          retries: 2,
          timeoutSec: 60,
          status: 'SUCCESS',
          lastDurationMs: 6,
        },
      ],
      lastRunAt: '2026-12-14T06:00:00.000Z',
      lastStatus: 'SUCCESS',
      lastRowsProcessed: 5,
      lastMessage: 'Loaded 5 row(s) into public.erp_sales_curated (DELTA_LAKE v1)',
    });

    this.etlPipelines.set('etl-2', {
      id: 'etl-2',
      name: 'PostgreSQL Active Accounts → Apache Iceberg Lakehouse',
      sourceConnectionId: 'cb-pg-analytics',
      sourceSql: 'SELECT id, email, plan, signup_date FROM public.users WHERE is_active = true;',
      transforms: [
        { id: 't4', kind: 'drop_nulls', label: 'Drop incomplete records' },
      ],
      destinationType: 'APACHE_ICEBERG',
      destinationConnectionId: 'cb-pg-analytics',
      destinationTarget: 'public.active_users_iceberg',
      triggerType: 'manual',
      scheduleCron: '0 2 * * *',
      maxRetries: 1,
      tasks: [
        {
          id: 'task-filter-active',
          name: 'Filter Active Users Snapshot',
          sql: 'SELECT id, email, plan, signup_date FROM public.users WHERE is_active = true;',
          dependsOn: [],
          retries: 1,
          timeoutSec: 30,
        },
      ],
    });

    // Seed Lakehouse formats & Time Travel versions on demo tables
    const pgTables = this.connectionTables.get('cb-pg-analytics');
    const usersTbl = pgTables?.get('public.users');
    if (usersTbl) {
      usersTbl.format = 'DELTA_LAKE';
      recordLakehouseSnapshot(
        this.lakehouseSnapshots,
        'cb-pg-analytics',
        usersTbl,
        'WRITE',
        'Initial Delta Lake v1 ingestion (4 base accounts)',
      );
      recordLakehouseSnapshot(
        this.lakehouseSnapshots,
        'cb-pg-analytics',
        usersTbl,
        'MERGE',
        'Upserted enterprise seat & plan updates (v2)',
      );
    }
    const ordersTbl = pgTables?.get('public.orders');
    if (ordersTbl) {
      ordersTbl.format = 'APACHE_ICEBERG';
      recordLakehouseSnapshot(
        this.lakehouseSnapshots,
        'cb-pg-analytics',
        ordersTbl,
        'WRITE',
        'Apache Iceberg v1 snapshot committed',
      );
    }

    // Seed Executable Data Quality Rules
    const rulesSeed: DataQualityRule[] = [
      {
        id: 'dq-rule-1',
        name: 'Users Email Not Null',
        connectionId: 'cb-pg-analytics',
        schema: 'public',
        tableName: 'users',
        columnName: 'email',
        ruleKind: 'NOT_NULL',
        config: {},
        severity: 'CRITICAL',
        enabled: true,
      },
      {
        id: 'dq-rule-2',
        name: 'Users Email Format (Regex)',
        connectionId: 'cb-pg-analytics',
        schema: 'public',
        tableName: 'users',
        columnName: 'email',
        ruleKind: 'REGEX',
        config: { pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
        severity: 'CRITICAL',
        enabled: true,
      },
      {
        id: 'dq-rule-3',
        name: 'Orders Amount Range (1 - 10000 USD)',
        connectionId: 'cb-pg-analytics',
        schema: 'public',
        tableName: 'orders',
        columnName: 'amount_usd',
        ruleKind: 'RANGE',
        config: { min: 1, max: 10000 },
        severity: 'WARNING',
        enabled: true,
      },
      {
        id: 'dq-rule-4',
        name: 'Users Primary Key Uniqueness',
        connectionId: 'cb-pg-analytics',
        schema: 'public',
        tableName: 'users',
        columnName: 'id',
        ruleKind: 'UNIQUE',
        config: {},
        severity: 'CRITICAL',
        enabled: true,
      },
      {
        id: 'dq-rule-5',
        name: 'ERP Sales Freshness (< 24h)',
        connectionId: 'cb-oracle-demo',
        schema: 'ERP',
        tableName: 'ERP_SALES',
        ruleKind: 'FRESHNESS',
        config: { maxAgeHours: 24 },
        severity: 'WARNING',
        enabled: true,
      },
    ];
    for (const rule of rulesSeed) {
      this.qualityRules.set(rule.id, rule);
      const tblMap = this.connectionTables.get(rule.connectionId);
      const tbl = tblMap?.get(`${rule.schema}.${rule.tableName}`.toLowerCase());
      const runItem = evaluateQualityRule(rule, tbl);
      this.qualityHistory.unshift(runItem);
    }

    // Seed Governance Glossary
    const glossary: GlossaryTerm[] = [
      {
        id: 'gl-1',
        term: 'Customer PII',
        domain: 'Identity & Compliance',
        definition: 'Directly identifiable customer attributes including email, full name, and billing location.',
        steward: 'DPO Office',
        sensitivity: 'Restricted (PII)',
      },
      {
        id: 'gl-2',
        term: 'Recognized Revenue (EUR)',
        domain: 'Finance & ERP',
        definition: 'Net invoiced amount recorded in ERP_SALES after discount normalization.',
        steward: 'Finance Controller',
        sensitivity: 'Confidential',
      },
      {
        id: 'gl-3',
        term: 'Platform Subscription Plan',
        domain: 'Product Operations',
        definition: 'Commercial tier assigned to active ForgeBox workspaces (free, pro, enterprise).',
        steward: 'Product Analytics',
        sensitivity: 'Internal',
      },
    ];
    for (const g of glossary) this.glossaryTerms.set(g.id, g);

    // Seed Marketplace Extensions & Connector Gallery
    const extensions: MarketplaceExtension[] = [
      { id: 'ext-pg', name: 'PostgreSQL Enterprise Pack', category: 'Connector', domainCategory: 'Databases', connectorId: 'postgresql', documentationUrl: 'https://www.postgresql.org/docs/', vendor: 'ForgeBox Official', version: '17.2', description: 'Open Source Relational Database with logical replication & pgvector telemetry.', installed: true },
      { id: 'ext-orcl', name: 'Oracle Thin TCP Connector', category: 'Connector', domainCategory: 'Databases', connectorId: 'oracle', documentationUrl: 'https://docs.oracle.com/en/database/', vendor: 'ForgeBox Official', version: '23ai', description: 'Enterprise Relational Database agentless Thin TCP connector.', installed: true },
      { id: 'ext-snow', name: 'Snowflake Data Cloud', category: 'Connector', domainCategory: 'Databases', connectorId: 'snowflake', documentationUrl: 'https://docs.snowflake.com/', vendor: 'ForgeBox Official', version: '8.40', description: 'Cloud Data Platform warehouse, Snowpipe & dynamic tables connector.', installed: true },
      { id: 'ext-mongo', name: 'MongoDB Atlas Connector', category: 'Connector', domainCategory: 'Databases', connectorId: 'mongodb', documentationUrl: 'https://www.mongodb.com/docs/', vendor: 'ForgeBox Official', version: '8.0', description: 'Document NoSQL & SQL aggregation connector for MongoDB.', installed: false },
      { id: 'ext-aws', name: 'Amazon Web Services Suite', category: 'Connector', domainCategory: 'Cloud', connectorId: 'aws', documentationUrl: 'https://docs.aws.amazon.com/', vendor: 'AWS Partner', version: '2.28', description: 'RDS, Aurora, Redshift, DynamoDB, S3, Glue & Athena cloud connector.', installed: true },
      { id: 'ext-azure', name: 'Microsoft Azure Cloud Suite', category: 'Connector', domainCategory: 'Cloud', connectorId: 'azure', documentationUrl: 'https://learn.microsoft.com/en-us/azure/', vendor: 'Microsoft Partner', version: '2025.1', description: 'Azure SQL, Azure PostgreSQL, Synapse, Data Factory & Blob Storage.', installed: true },
      { id: 'ext-gcp', name: 'Google Cloud Platform Suite', category: 'Connector', domainCategory: 'Cloud', connectorId: 'gcp', documentationUrl: 'https://cloud.google.com/docs', vendor: 'Google Cloud', version: '2.1', description: 'Cloud SQL, BigQuery, Dataflow, Dataproc & Cloud Storage.', installed: false },
      { id: 'ext-oci', name: 'Oracle Cloud Infrastructure', category: 'Connector', domainCategory: 'Cloud', connectorId: 'oci', documentationUrl: 'https://docs.oracle.com/en-us/iaas/', vendor: 'Oracle Cloud', version: '23ai', description: 'OCI Oracle Database, Autonomous DB & Object Storage integration.', installed: false },
      { id: 'ext-dbrx', name: 'Databricks Lakehouse', category: 'Connector', domainCategory: 'Big Data', connectorId: 'databricks', documentationUrl: 'https://docs.databricks.com/', vendor: 'Databricks', version: '2.6', description: 'Unity Catalog, Delta Lake & Databricks SQL Warehouse driver.', installed: true },
      { id: 'ext-spark', name: 'Apache Spark SQL', category: 'Connector', domainCategory: 'Big Data', connectorId: 'spark', documentationUrl: 'https://spark.apache.org/docs/latest/', vendor: 'Apache Foundation', version: '3.5', description: 'Distributed compute engine for Spark SQL & Hive metastores.', installed: false },
      { id: 'ext-airflow', name: 'Apache Airflow DAG Bridge', category: 'Connector', domainCategory: 'Big Data', connectorId: 'airflow', documentationUrl: 'https://airflow.apache.org/docs/', vendor: 'ForgeBox Engineering', version: '2.10', description: 'Trigger and monitor Apache Airflow DAGs directly from ETL Studio.', installed: false },
      { id: 'ext-kafka', name: 'Apache Kafka Streaming', category: 'Connector', domainCategory: 'Big Data', connectorId: 'kafka', documentationUrl: 'https://kafka.apache.org/documentation/', vendor: 'Confluent / Apache', version: '3.8', description: 'Topic inspection, Avro schema registry & streaming CDC sink.', installed: false },
      { id: 'ext-flink', name: 'Apache Flink SQL', category: 'Connector', domainCategory: 'Big Data', connectorId: 'flink', documentationUrl: 'https://nightlies.apache.org/flink/flink-docs-stable/', vendor: 'Apache Foundation', version: '1.20', description: 'Stateful stream processing over bounded & unbounded Flink SQL.', installed: false },
      { id: 'ext-pbi', name: 'Microsoft Power BI', category: 'Connector', domainCategory: 'Analytics', connectorId: 'powerbi', documentationUrl: 'https://learn.microsoft.com/en-us/power-bi/', vendor: 'Microsoft', version: '2.13', description: 'Push curated ForgeBox tables into Power BI datasets & DirectQuery.', installed: true },
      { id: 'ext-tableau', name: 'Tableau Hyper & Bridge', category: 'Connector', domainCategory: 'Analytics', connectorId: 'tableau', documentationUrl: 'https://help.tableau.com/', vendor: 'Salesforce Tableau', version: '2024.3', description: 'Generate .hyper extracts and live JDBC feeds for Tableau.', installed: false },
      { id: 'ext-looker', name: 'Google Looker LookML', category: 'Connector', domainCategory: 'Analytics', connectorId: 'looker', documentationUrl: 'https://cloud.google.com/looker/docs', vendor: 'Google Cloud', version: '24.18', description: 'Synchronize semantic LookML views with ForgeBox models.', installed: false },
      { id: 'ext-grafana', name: 'Grafana Telemetry Connector', category: 'Connector', domainCategory: 'Analytics', connectorId: 'grafana', documentationUrl: 'https://grafana.com/docs/grafana/latest/', vendor: 'Grafana Labs', version: '11.2', description: 'Stream SQL metrics and query latency into Grafana panels.', installed: false },
      { id: 'ext-superset', name: 'Apache Superset & Metabase', category: 'Connector', domainCategory: 'Analytics', connectorId: 'superset', documentationUrl: 'https://superset.apache.org/docs/intro', vendor: 'ForgeBox Open BI', version: '4.1', description: 'One-click dataset sync for Apache Superset and Metabase.', installed: false },
      { id: 'ext-s3', name: 'Amazon S3 Object Lake', category: 'Connector', domainCategory: 'Storage', connectorId: 's3', documentationUrl: 'https://docs.aws.amazon.com/s3/', vendor: 'AWS Storage', version: '4.0', description: 'Read & write Parquet, CSV, JSON & Iceberg directly in S3 buckets.', installed: true },
      { id: 'ext-blob', name: 'Azure Blob & ADLS Gen2', category: 'Connector', domainCategory: 'Storage', connectorId: 'azure_blob', documentationUrl: 'https://learn.microsoft.com/en-us/azure/storage/blobs/', vendor: 'Microsoft Azure', version: '12.27', description: 'Cloud object & Data Lake Gen2 container bridge.', installed: false },
      { id: 'ext-gcs', name: 'Google Cloud Storage', category: 'Connector', domainCategory: 'Storage', connectorId: 'gcs', documentationUrl: 'https://cloud.google.com/storage/docs', vendor: 'Google Cloud', version: '2.43', description: 'High-throughput GCS bucket connector for lakehouse pipelines.', installed: false },
      { id: 'ext-minio', name: 'MinIO S3 Storage', category: 'Connector', domainCategory: 'Storage', connectorId: 'minio', documentationUrl: 'https://min.io/docs/minio/linux/index.html', vendor: 'MinIO Inc.', version: '8.5', description: 'Private & hybrid Kubernetes-native S3 object storage.', installed: false },
      { id: 'ext-sap', name: 'SAP ERP / HANA Connector', category: 'Connector', domainCategory: 'ERP', connectorId: 'sap', documentationUrl: 'https://help.sap.com/docs/', vendor: 'ForgeBox Official', version: '2.4.0', description: 'Direct RFC & OData extraction from SAP S/4HANA and ECC.', installed: true },
      { id: 'ext-odoo', name: 'Odoo ERP Connector', category: 'Connector', domainCategory: 'ERP', connectorId: 'odoo', documentationUrl: 'https://www.odoo.com/documentation/18.0/', vendor: 'West Africa Data Guild', version: '1.8.0', description: 'JSON-RPC & PostgreSQL bridge for Odoo Accounting, Sales & Stock.', installed: true },
      { id: 'ext-servicenow', name: 'ServiceNow ITSM', category: 'Connector', domainCategory: 'ERP', connectorId: 'servicenow', documentationUrl: 'https://docs.servicenow.com/', vendor: 'ForgeBox Official', version: '1.9.0', description: 'Sync incidents, CMDB assets, and SLA metrics via REST.', installed: false },
      { id: 'ext-sf', name: 'Salesforce CRM Connector', category: 'Connector', domainCategory: 'CRM', connectorId: 'salesforce', documentationUrl: 'https://developer.salesforce.com/docs', vendor: 'ForgeBox Official', version: '3.1.2', description: 'SOQL & Bulk API 2.0 ingestion for Salesforce CRM objects.', installed: false },
      { id: 'ext-dyn', name: 'Microsoft Dynamics 365', category: 'Connector', domainCategory: 'CRM', connectorId: 'dynamics365', documentationUrl: 'https://learn.microsoft.com/en-us/dynamics365/', vendor: 'ForgeBox Official', version: '2.0.5', description: 'Dataverse & OData v4 connector for Dynamics Finance & Ops.', installed: false },
      { id: 'ext-jira', name: 'Atlassian Jira Connector', category: 'Connector', domainCategory: 'CRM', connectorId: 'jira', documentationUrl: 'https://developer.atlassian.com/cloud/jira/platform/', vendor: 'ForgeBox Community', version: '1.4.1', description: 'Extract Jira issues, sprints, and velocity telemetry into SQL.', installed: false },
      { id: 'ext-ai', name: 'ForgeBox AI SQL Copilot', category: 'Plugin', domainCategory: 'Plugin', vendor: 'ForgeBox AI Lab', version: '4.0.0', description: 'AI-assisted SQL generation, optimization, explanation & DDL synthesis.', installed: true },
      { id: 'ext-mon', name: 'Enterprise Observability Suite', category: 'Plugin', domainCategory: 'Plugin', vendor: 'ForgeBox Core', version: '2.2.0', description: 'Real-time query latency histograms, session tracing & alert hooks.', installed: true },
      { id: 'ext-dq', name: 'Automated Data Quality Profiler', category: 'Plugin', domainCategory: 'Plugin', vendor: 'ForgeBox Governance', version: '2.1.0', description: 'Continuous completeness, uniqueness, freshness & schema drift scoring.', installed: true },
      { id: 'ext-rev', name: 'Multi-Dialect Reverse Engineer', category: 'Plugin', domainCategory: 'Plugin', vendor: 'ForgeBox Modeling', version: '1.7.4', description: 'Extract ERD, Star & Snowflake schemas directly from live catalogs.', installed: true },
    ];
    for (const ext of extensions) this.marketplaceExtensions.set(ext.id, ext);

    // Seed initial audit log
    this.recordAudit({
      actor: 'forgebox-admin',
      category: 'ADMIN',
      action: 'Platform initialized with 3 active data sources',
      target: 'ForgeBox Database Studio',
      status: 'SUCCESS',
      durationMs: 12,
    });
  }
}

export const store = new ForgeBoxStore();

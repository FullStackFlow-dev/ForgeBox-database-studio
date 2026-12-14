declare module 'oracledb' {
  export interface ConnectionAttributes {
    user?: string;
    password?: string;
    connectString?: string;
    connectionString?: string;
    connectTimeout?: number;
  }

  export interface ExecuteOptions {
    outFormat?: number;
    maxRows?: number;
    autoCommit?: boolean;
  }

  export interface Metadata {
    name: string;
    dbTypeName?: string;
    nullable?: boolean;
  }

  export interface Result<T = unknown> {
    rows?: T[];
    metaData?: Metadata[];
    rowsAffected?: number;
  }

  export interface Connection {
    oracleServerVersionString?: string;
    execute<T = unknown>(
      sql: string,
      bindParams?: unknown[] | Record<string, unknown>,
      options?: ExecuteOptions,
    ): Promise<Result<T>>;
    close(): Promise<void>;
  }

  export const OUT_FORMAT_ARRAY: number;
  export const OUT_FORMAT_OBJECT: number;
  export function getConnection(connAttrs: ConnectionAttributes): Promise<Connection>;
}

import { PGlite, type Transaction } from '@electric-sql/pglite';

const migrations = import.meta.glob<string>('../migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Supabase が用意するロール・権限・auth スキーマのうち、マイグレーションが使うものだけを作る。 */
const SUPABASE_BASE_SQL = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt() ->> 'sub')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

/** 全マイグレーションを適用した、空のデータベースを作る。 */
export async function createDatabase(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_BASE_SQL);
  for (const path of Object.keys(migrations).sort()) {
    await db.exec(migrations[path]);
  }
  return db;
}

export interface Claims {
  sub: string;
  /** 連携アプリ（OAuth クライアント）に発行されたトークンにだけ付く */
  client_id?: string;
}

/** PostgREST と同じく、トークンの内容を設定した `authenticated` ロールで実行する。 */
export function runAs<T>(
  db: PGlite,
  claims: Claims,
  callback: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: 'authenticated', ...claims }),
    ]);
    await tx.exec('set local role authenticated');
    return callback(tx);
  });
}

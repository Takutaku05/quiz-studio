import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  requireBearerAuth,
} from '@modelcontextprotocol/server';
import { createClient } from '@supabase/supabase-js';
import { SupabaseQuizRepository } from '../../src/repositories/supabaseQuizRepository';
import { getUserId, supabaseIssuer, verifySupabaseToken } from './auth';
import { createQuizStudioServer } from './server';

export interface Env {
  /** 保存した問題集を開く、本アプリの URL */
  APP_URL: string;
  VITE_SUPABASE_URL: string;
  VITE_SUPABASE_PUBLISHABLE_KEY: string;
}

const MAX_REQUEST_BYTES = 1024 * 1024;
const METADATA_PATH = '/.well-known/oauth-protected-resource';

/** ログイン先の案内（RFC 9728）。401 を受け取った ChatGPT が、ログインを始めるために読む。 */
function protectedResourceMetadata(resource: URL, env: Env): Response {
  return Response.json(
    {
      resource: resource.href,
      authorization_servers: [supabaseIssuer(env.VITE_SUPABASE_URL)],
      scopes_supported: ['email'],
      bearer_methods_supported: ['header'],
      resource_name: 'Quiz Studio',
    },
    { headers: { 'access-control-allow-origin': '*' } },
  );
}

async function handleMcp(request: Request, resource: URL, env: Env): Promise<Response> {
  const authenticate = requireBearerAuth({
    verifier: { verifyAccessToken: (token) => verifySupabaseToken(token, env.VITE_SUPABASE_URL) },
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
  });
  const authInfo = await authenticate(request);
  if (authInfo instanceof Response) return authInfo;

  // 本人のトークンのまま読み書きするため、できることは DB が連携アプリに許可した操作に限られる
  const repository = new SupabaseQuizRepository(
    createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      accessToken: async () => authInfo.token,
    }),
  );
  const userId = getUserId(authInfo);
  const handler = createMcpHandler(
    () =>
      createQuizStudioServer({
        store: {
          insert: (quiz) => repository.insert(quiz),
          list: () => repository.listSummariesByUser(userId),
          get: (quizId) => repository.getById(quizId, userId),
          update: (quizId, update) => repository.update(quizId, userId, update),
        },
        appUrl: env.APP_URL,
      }),
    {
      maxRequestBodySize: MAX_REQUEST_BYTES,
      // ツールの一覧は変わらないので、変更通知のために接続を開いたままにしない
      maxSubscriptions: 0,
    },
  );
  return handler.fetch(request, { authInfo });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const resource = new URL('/mcp', request.url);
    if (pathname === METADATA_PATH || pathname === `${METADATA_PATH}/mcp`) {
      return protectedResourceMetadata(resource, env);
    }
    if (pathname !== '/mcp') return new Response('Not Found', { status: 404 });
    return handleMcp(request, resource, env);
  },
};

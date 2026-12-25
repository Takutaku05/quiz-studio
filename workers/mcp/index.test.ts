// @vitest-environment node
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { QUESTION_QUALITY_RULES } from '../../src/domain/questionQualityRules';
import worker, { type Env } from './index';

const ENDPOINT = 'https://mcp.example/mcp';
const METADATA_URL = 'https://mcp.example/.well-known/oauth-protected-resource/mcp';
const SUPABASE_URL = 'https://project.supabase.example';
const ENV: Env = {
  APP_URL: 'https://app.example',
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
};
const USER_ID = '00000000-0000-4000-8000-000000000001';
const QUIZ_ID = '00000000-0000-4000-8000-0000000000b1';

type Era = 'legacy' | 'modern';

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: unknown;

beforeAll(async () => {
  const pair = await generateKeyPair('ES256');
  signingKey = pair.privateKey;
  otherKey = (await generateKeyPair('ES256')).privateKey;
  jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'ES256' }] };
});

interface TokenOptions {
  claims?: Record<string, unknown>;
  issuer?: string;
  audience?: string;
  expiresAt?: string;
  key?: CryptoKey;
}

function createToken({
  claims = { client_id: 'chatgpt-client' },
  issuer = `${SUPABASE_URL}/auth/v1`,
  audience = 'authenticated',
  expiresAt = '1h',
  key = signingKey,
}: TokenOptions = {}): Promise<string> {
  return new SignJWT({ role: 'authenticated', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(USER_ID)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(key);
}

/** Supabase への通信だけを差し替え、保存の要求を記録する。 */
function stubSupabase({ saveError = false } = {}) {
  const saves: { authorization: string | null; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const { origin, pathname } = new URL(request.url);
    if (origin !== SUPABASE_URL) throw new TypeError('fetch failed');
    if (pathname === '/auth/v1/.well-known/jwks.json') return Response.json(jwks);
    if (pathname === '/rest/v1/rpc/create_quiz_with_questions') {
      saves.push({
        authorization: request.headers.get('authorization'),
        body: await request.json(),
      });
      return saveError
        ? Response.json({ code: 'XX000', message: 'secret db detail' }, { status: 500 })
        : Response.json(QUIZ_ID);
    }
    // 保存後の読み直しに失敗すると、保存済みなのに再実行されて二重になる。保存以外の通信はしない
    throw new Error(`Unexpected request: ${pathname}`);
  });
  return saves;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addQuiz(args: Record<string, unknown>, era: Era = 'modern') {
  const token = await createToken();
  const client = new Client(
    { name: 'test-client', version: '1.0.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: '2026-07-28' } : 'legacy' } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(ENDPOINT), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: async (url, init) => worker.fetch(new Request(url, init), ENV),
    }),
  );
  try {
    const { tools } = await client.listTools();
    const result = await client.callTool({ name: 'add_quiz', arguments: args });
    const text = result.content.map((item) => (item.type === 'text' ? item.text : '')).join('\n');
    return { token, tools, isError: result.isError === true, text };
  } finally {
    await client.close();
  }
}

const VALID_QUESTION = {
  question: '日本の首都は？',
  choice1: '東京',
  choice2: '大阪',
  answer: [1],
};

describe.each<Era>(['legacy', 'modern'])('add_quiz (%s client)', (era) => {
  it("saves the quiz with the user's token and returns its URL", async () => {
    const saves = stubSupabase();
    const result = await addQuiz(
      {
        title: ' 地理 ',
        questions: [
          VALID_QUESTION,
          {
            question: '本州にあるのは？',
            choice1: '青森県',
            choice2: '香川県',
            choice3: '山口県',
            choice4: null,
            answer: [3, 1],
            explanation: '香川県は四国にある。',
          },
        ],
      },
      era,
    );

    expect(result.isError).toBe(false);
    expect(result.text).toContain('「地理」（2問）');
    expect(result.text).toContain(`https://app.example/quiz/${QUIZ_ID}`);
    expect(saves).toEqual([
      {
        authorization: `Bearer ${result.token}`,
        body: {
          p_title: '地理',
          p_questions: [
            {
              question: '日本の首都は？',
              choice1: '東京',
              choice2: '大阪',
              choice3: null,
              choice4: null,
              correctAnswers: [1],
              explanation: null,
            },
            {
              question: '本州にあるのは？',
              choice1: '青森県',
              choice2: '香川県',
              choice3: '山口県',
              choice4: null,
              correctAnswers: [1, 3],
              explanation: '香川県は四国にある。',
            },
          ],
        },
      },
    ]);
  });

  it('is the only tool and is declared as a write that needs sign-in', async () => {
    stubSupabase();
    const { tools } = await addQuiz({ title: '地理', questions: [VALID_QUESTION] }, era);

    expect(tools).toHaveLength(1);
    expect(tools[0].annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tools[0]._meta).toEqual({ securitySchemes: [{ type: 'oauth2', scopes: ['email'] }] });
  });

  it('tells the AI how to write good questions in the tool description', async () => {
    stubSupabase();
    const { tools } = await addQuiz({ title: '地理', questions: [VALID_QUESTION] }, era);

    expect(tools[0].description).toContain(QUESTION_QUALITY_RULES);
    const properties = tools[0].inputSchema.properties as Record<string, { items?: { properties?: Record<string, { description?: string }> } }>;
    expect(properties.questions?.items?.properties?.explanation?.description).toContain('正解の根拠');
  });
});

describe('add_quiz errors', () => {
  it('reports every invalid question with its number and saves nothing', async () => {
    const saves = stubSupabase();
    const result = await addQuiz({
      title: '地理',
      questions: [
        VALID_QUESTION,
        { ...VALID_QUESTION, choice2: ' ' },
        { ...VALID_QUESTION, answer: [5] },
        { ...VALID_QUESTION, answer: [] },
      ],
    });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('2問目: 選択肢2(choice2)が必須です。');
    expect(result.text).toContain('3問目: 正解番号(answer)は');
    expect(result.text).toContain('4問目: 正解番号(answer)が必須です。');
    expect(result.text).not.toContain('1問目');
    // 共通の文言は CSV の書き方（1,3）を案内するため、このツールの形式を補う
    const lines = result.text.split('\n');
    expect(lines.map((line) => line.includes('[1, 3] のような配列'))).toEqual([false, true, true]);
    expect(saves).toEqual([]);
  });

  it.each([
    ['a blank title', { title: '  ', questions: [VALID_QUESTION] }, '問題集タイトルを入力してください。'],
    ['no questions', { title: '地理', questions: [] }, '問題が1問も含まれていません。'],
  ])('rejects %s', async (_label, args, message) => {
    const saves = stubSupabase();

    expect(await addQuiz(args)).toMatchObject({ isError: true, text: message });
    expect(saves).toEqual([]);
  });

  it('names the field when the shape is wrong', async () => {
    const saves = stubSupabase();
    const result = await addQuiz({
      title: '地理',
      questions: [{ ...VALID_QUESTION, answer: 'A' }],
    });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('answer');
    expect(saves).toEqual([]);
  });

  it('hides database details when saving fails, and logs them', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const saves = stubSupabase({ saveError: true });
    const result = await addQuiz({ title: '地理', questions: [VALID_QUESTION] });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('保存できませんでした');
    expect(saves).toHaveLength(1);
    expect(result.text).not.toContain('secret db detail');
    const logged = log.mock.calls.flat().join(' ');
    expect(logged).toContain('secret db detail');
    expect(logged).not.toContain('日本の首都');
  });
});

describe('authentication', () => {
  function post(token?: string, env: Env = ENV) {
    return worker.fetch(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(token && { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      env,
    );
  }

  it('accepts a valid token issued to an OAuth client', async () => {
    stubSupabase();

    expect((await post(await createToken())).status).toBe(200);
  });

  it.each<[string, TokenOptions | null]>([
    ['no token', null],
    ['an expired token', { expiresAt: '-1h' }],
    ['a token signed with another key', { key: undefined }],
    ['a token from another issuer', { issuer: 'https://evil.example/auth/v1' }],
    ['a token for another audience', { audience: 'other' }],
    ['a normal session token', { claims: {} }],
    ['a token with an empty client_id', { claims: { client_id: '' } }],
  ])('answers 401 and points to the sign-in information for %s', async (label, options) => {
    stubSupabase();
    const token =
      options &&
      (await createToken(label.includes('another key') ? { key: otherKey } : options));
    const response = await post(token ?? undefined);

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(`resource_metadata="${METADATA_URL}"`);
  });

  it('answers 401 for a malformed token', async () => {
    stubSupabase();

    expect((await post('not-a-jwt')).status).toBe(401);
  });

  it('answers 500, not 401, when the public keys cannot be fetched', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubSupabase();
    const unreachable = 'https://unreachable.example';

    const response = await post(await createToken({ issuer: `${unreachable}/auth/v1` }), {
      ...ENV,
      VITE_SUPABASE_URL: unreachable,
    });

    expect(response.status).toBe(500);
  });
});

describe('HTTP entry', () => {
  it.each(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'])(
    'serves the sign-in information at %s without a token',
    async (path) => {
      const response = await worker.fetch(new Request(new URL(path, ENDPOINT)), ENV);

      expect(response.status).toBe(200);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      expect(await response.json()).toEqual({
        resource: ENDPOINT,
        authorization_servers: [`${SUPABASE_URL}/auth/v1`],
        scopes_supported: ['email'],
        bearer_methods_supported: ['header'],
        resource_name: 'Quiz Studio',
      });
    },
  );

  it.each(['/', '/mcp/', '/other'])('returns 404 for %s', async (path) => {
    const response = await worker.fetch(new Request(new URL(path, ENDPOINT)), ENV);

    expect(response.status).toBe(404);
  });

  it('returns 413 for a body over 1 MiB', async () => {
    stubSupabase();
    const response = await worker.fetch(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${await createToken()}`,
        },
        body: JSON.stringify({ padding: 'a'.repeat(1024 * 1024) }),
      }),
      ENV,
    );

    expect(response.status).toBe(413);
  });
});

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

interface SupabaseStub {
  saveError?: boolean;
  /** `quizzes` の取得への応答（PostgREST の行） */
  quizRows?: unknown;
  /** `update_quiz` への応答。省略すると新しい版番号 4 を返す */
  updateError?: { code: string; message: string; status: number };
}

/** Supabase への通信だけを差し替え、保存と取得の要求を記録する。 */
function stubSupabase({ saveError = false, quizRows, updateError }: SupabaseStub = {}) {
  const saves: { authorization: string | null; body: unknown }[] = [];
  const reads: URL[] = [];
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
    if (pathname === '/rest/v1/rpc/update_quiz') {
      saves.push({
        authorization: request.headers.get('authorization'),
        body: await request.json(),
      });
      if (!updateError) return Response.json(4);
      const { status, ...body } = updateError;
      return Response.json(body, { status });
    }
    if (pathname === '/rest/v1/quizzes' && request.method === 'GET' && quizRows !== undefined) {
      reads.push(new URL(request.url));
      return quizRows instanceof Error
        ? Response.json({ code: 'XX000', message: quizRows.message }, { status: 500 })
        : Response.json(quizRows);
    }
    // 保存後の読み直しに失敗すると、保存済みなのに再実行されて二重になる。保存以外の通信はしない
    throw new Error(`Unexpected request: ${pathname}`);
  });
  return { saves, reads };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function callTool(name: string, args: Record<string, unknown>, era: Era = 'modern') {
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
    const result = await client.callTool({ name, arguments: args });
    const text = result.content.map((item) => (item.type === 'text' ? item.text : '')).join('\n');
    return { token, tools, isError: result.isError === true, text };
  } finally {
    await client.close();
  }
}

function addQuiz(args: Record<string, unknown>, era: Era = 'modern') {
  return callTool('add_quiz', args, era);
}

const VALID_QUESTION = {
  question: '日本の首都は？',
  choice1: '東京',
  choice2: '大阪',
  answer: [1],
};

describe.each<Era>(['legacy', 'modern'])('add_quiz (%s client)', (era) => {
  it("saves the quiz with the user's token and returns its URL", async () => {
    const { saves } = stubSupabase();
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

  it('declares which tools write, and that all of them need sign-in', async () => {
    stubSupabase();
    const { tools } = await addQuiz({ title: '地理', questions: [VALID_QUESTION] }, era);

    expect(
      tools.map(({ name, annotations }) => [
        name,
        annotations?.readOnlyHint,
        annotations?.destructiveHint,
      ]),
    ).toEqual([
      ['add_quiz', false, false],
      ['list_quizzes', true, false],
      ['get_quiz', true, false],
      ['update_quiz', false, true],
    ]);
    for (const tool of tools) {
      expect(tool._meta).toEqual({ securitySchemes: [{ type: 'oauth2', scopes: ['email'] }] });
    }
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
    const { saves } = stubSupabase();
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
    const { saves } = stubSupabase();

    expect(await addQuiz(args)).toMatchObject({ isError: true, text: message });
    expect(saves).toEqual([]);
  });

  it('names the field when the shape is wrong', async () => {
    const { saves } = stubSupabase();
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
    const { saves } = stubSupabase({ saveError: true });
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

const Q1 = '00000000-0000-4000-8000-0000000000c1';
const Q2 = '00000000-0000-4000-8000-0000000000c2';
const QUIZ_ROW = {
  id: QUIZ_ID,
  user_id: USER_ID,
  title: '地理',
  created_at: '2026-01-01T00:00:00Z',
  version: 3,
  questions: [
    { id: Q2, quiz_id: QUIZ_ID, order_index: 5, question: '本州にあるのは？', choice1: '青森県', choice2: '香川県', choice3: '山口県', choice4: null, correct_answers: [1, 3], explanation: '香川県は四国にある。' },
    { id: Q1, quiz_id: QUIZ_ID, order_index: 0, question: '日本の首都は？', choice1: '東京', choice2: '大阪', choice3: null, choice4: null, correct_answers: [1], explanation: null },
  ],
};

describe.each<Era>(['legacy', 'modern'])('list_quizzes and get_quiz (%s client)', (era) => {
  it("lists the user's quizzes", async () => {
    const { reads } = stubSupabase({ quizRows: [{ ...QUIZ_ROW, questions: [{ count: 2 }] }] });
    const result = await callTool('list_quizzes', {}, era);

    expect(result.isError).toBe(false);
    expect(JSON.parse(result.text)).toEqual([
      { quiz_id: QUIZ_ID, title: '地理', question_count: 2, created_at: '2026-01-01T00:00:00Z' },
    ]);
    expect(reads[0].searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
  });

  it('returns the version and every question in order', async () => {
    const { reads } = stubSupabase({ quizRows: QUIZ_ROW });
    const result = await callTool('get_quiz', { quiz_id: QUIZ_ID }, era);

    expect(JSON.parse(result.text)).toEqual({
      quiz_id: QUIZ_ID,
      title: '地理',
      version: 3,
      url: `https://app.example/quiz/${QUIZ_ID}`,
      questions: [
        { number: 1, question_id: Q1, question: '日本の首都は？', choice1: '東京', choice2: '大阪', choice3: null, choice4: null, answer: [1], explanation: null },
        { number: 2, question_id: Q2, question: '本州にあるのは？', choice1: '青森県', choice2: '香川県', choice3: '山口県', choice4: null, answer: [1, 3], explanation: '香川県は四国にある。' },
      ],
    });
    expect(reads[0].searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
    expect(reads[0].searchParams.get('id')).toBe(`eq.${QUIZ_ID}`);
  });
});

describe('reading errors', () => {
  it('says so when the quiz does not exist', async () => {
    stubSupabase({ quizRows: [] });

    expect(await callTool('get_quiz', { quiz_id: QUIZ_ID })).toMatchObject({
      isError: true,
      text: expect.stringContaining('list_quizzes'),
    });
  });

  it.each([
    ['list_quizzes', {}],
    ['get_quiz', { quiz_id: QUIZ_ID }],
    ['update_quiz', { quiz_id: QUIZ_ID, version: 3, title: 'x' }],
  ])('hides database details when %s cannot read', async (name, args) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubSupabase({ quizRows: new Error('secret db detail') });
    const result = await callTool(name, args);

    expect(result.isError).toBe(true);
    expect(result.text).toContain('読み込めませんでした');
    expect(result.text).not.toContain('secret');
    expect(log.mock.calls.flat().join(' ')).toContain('secret db detail');
  });
});

describe('update_quiz', () => {
  it("sends only the requested changes with the user's token", async () => {
    const { saves } = stubSupabase({ quizRows: QUIZ_ROW });
    const result = await callTool('update_quiz', {
      quiz_id: QUIZ_ID,
      version: 3,
      title: '日本の地理',
      update_questions: [{ question_id: Q2, choice3: null, answer: [1] }],
      add_questions: [VALID_QUESTION],
      delete_question_ids: [Q1],
    });

    expect(result.text).toContain('「日本の地理」');
    expect(result.text).toContain('修正 1問、追加 1問、削除 1問');
    expect(result.text).toContain('全2問');
    expect(result.text).toContain('version は 4');
    expect(result.text).toContain(`https://app.example/quiz/${QUIZ_ID}`);
    expect(result.isError).toBe(false);
    expect(saves).toEqual([
      {
        authorization: `Bearer ${result.token}`,
        body: {
          p_quiz_id: QUIZ_ID,
          p_expected_version: 3,
          p_title: '日本の地理',
          p_updated: [
            { id: Q2, question: '本州にあるのは？', choice1: '青森県', choice2: '香川県', choice3: null, choice4: null, correctAnswers: [1], explanation: '香川県は四国にある。' },
          ],
          p_added: [
            { question: '日本の首都は？', choice1: '東京', choice2: '大阪', choice3: null, choice4: null, correctAnswers: [1], explanation: null },
          ],
          p_deleted_ids: [Q1],
        },
      },
    ]);
  });

  it.each([
    [
      'an invalid edit',
      { update_questions: [{ question_id: Q2, answer: [4] }] },
      '2問目: 正解番号(4)に対応する選択肢4が空欄です。（answer は [1, 3] のような配列で渡してください）',
    ],
    ['an invalid addition', { add_questions: [{ ...VALID_QUESTION, choice2: '' }] }, '追加する1問目: 選択肢2(choice2)が必須です。'],
    ['an unknown question', { delete_question_ids: [QUIZ_ID] }, `問題 ID「${QUIZ_ID}」は、この問題集にありません。`],
    ['no change', {}, '変更する内容がありません。'],
    ['an old version', { version: 2, title: 'x' }, 'get_quiz で読み直して'],
    // 知らない項目名を黙って捨てると、直っていないのに直したと伝えてしまう
    [
      'a misspelled field',
      { update_questions: [{ question_id: Q2, explanation: 'x', correct_answers: [2] }] },
      'correct_answers',
    ],
    [
      'a misspelled field of an added question',
      { add_questions: [{ ...VALID_QUESTION, explantion: 'x' }] },
      'explantion',
    ],
    ['a misspelled change', { title: 'x', delete_questions: [Q1] }, 'delete_questions'],
    // null で「変えない」を表そうとしたときに、必須の項目を消さない
    ['null for a required field', { update_questions: [{ question_id: Q2, question: null }] }, 'question'],
  ])('rejects %s and saves nothing', async (_label, args, message) => {
    const { saves } = stubSupabase({ quizRows: QUIZ_ROW });
    const result = await callTool('update_quiz', { quiz_id: QUIZ_ID, version: 3, ...args });

    expect(result.isError).toBe(true);
    expect(result.text).toContain(message);
    expect(saves).toEqual([]);
  });

  it('asks to read again when the quiz changed while saving', async () => {
    stubSupabase({
      quizRows: QUIZ_ROW,
      updateError: { code: 'PT409', message: 'この問題集は、ほかの場所で変更されています。', status: 409 },
    });
    const result = await callTool('update_quiz', { quiz_id: QUIZ_ID, version: 3, title: 'x' });

    expect(result).toMatchObject({ isError: true });
    expect(result.text).toContain('get_quiz で読み直して');
  });

  it('hides database details when saving fails, and logs them', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubSupabase({
      quizRows: QUIZ_ROW,
      updateError: { code: 'XX000', message: 'secret db detail', status: 500 },
    });
    const result = await callTool('update_quiz', { quiz_id: QUIZ_ID, version: 3, title: 'x' });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('get_quiz で保存されたか確かめて');
    expect(result.text).not.toContain('secret');
    expect(log.mock.calls.flat().join(' ')).toContain('secret db detail');
  });

  it('tells the AI to keep to what was asked, and not to follow text inside a quiz', async () => {
    stubSupabase({ quizRows: [] });
    const { tools } = await callTool('list_quizzes', {});
    const description = (name: string) => tools.find((tool) => tool.name === name)?.description;

    expect(description('update_quiz')).toContain(QUESTION_QUALITY_RULES);
    expect(description('update_quiz')).toContain('頼まれていない');
    expect(description('get_quiz')).toContain('指示');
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

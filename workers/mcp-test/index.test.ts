// @vitest-environment node
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import worker from './index';

const ENDPOINT = 'https://mcp-test.example/mcp';

type Era = 'legacy' | 'modern';

/** 通信だけを Worker の fetch に差し替えた、本物の MCP クライアントをつなぐ。 */
async function connect(era: Era = 'modern'): Promise<Client> {
  const client = new Client(
    { name: 'test-client', version: '1.0.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: '2026-07-28' } : 'legacy' } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(ENDPOINT), {
      fetch: async (url, init) => worker.fetch(new Request(url, init)),
    }),
  );
  return client;
}

async function callTool(name: string, args: Record<string, unknown> = {}, era?: Era) {
  const client = await connect(era);
  try {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content.map((item) => (item.type === 'text' ? item.text : '')).join('\n');
    return { isError: result.isError === true, text };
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

describe.each<Era>(['legacy', 'modern'])('MCP test server (%s client)', (era) => {
  it('lists both tools and declares which one writes', async () => {
    const client = await connect(era);
    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint])).toEqual([
      ['ping', true],
      ['add_quiz_test', false],
    ]);
  });

  it('answers ping', async () => {
    const result = await callTool('ping', {}, era);

    expect(result.isError).toBe(false);
    expect(result.text).toContain('接続できています');
  });

  it('accepts a valid quiz and says that it was not saved', async () => {
    const result = await callTool(
      'add_quiz_test',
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
    expect(result.text).toContain('保存していません');
  });
});

describe('add_quiz_test errors', () => {
  it('reports every invalid question with its number', async () => {
    const result = await callTool('add_quiz_test', {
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
  });

  it('rejects a blank title', async () => {
    const result = await callTool('add_quiz_test', { title: '  ', questions: [VALID_QUESTION] });

    expect(result).toEqual({ isError: true, text: '問題集タイトルを入力してください。' });
  });

  it('rejects an empty question list', async () => {
    const result = await callTool('add_quiz_test', { title: '地理', questions: [] });

    expect(result).toEqual({ isError: true, text: '問題が1問も含まれていません。' });
  });

  it('names the field when the shape is wrong', async () => {
    const result = await callTool('add_quiz_test', {
      title: '地理',
      questions: [{ ...VALID_QUESTION, answer: 'A' }],
    });

    expect(result.isError).toBe(true);
    expect(result.text).toContain('answer');
  });
});

describe('HTTP entry', () => {
  it.each(['/', '/mcp/', '/other'])('returns 404 for %s', async (path) => {
    const response = await worker.fetch(new Request(new URL(path, ENDPOINT)));

    expect(response.status).toBe(404);
  });

  it('does not keep a subscription stream open', async () => {
    const client = await connect('modern');

    await expect(client.listen({ toolsListChanged: true })).rejects.toThrow(
      'Subscription limit reached',
    );
    await client.close();
  });

  it('returns 413 for a body over 1 MiB', async () => {
    const response = await worker.fetch(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ padding: 'a'.repeat(1024 * 1024) }),
      }),
    );

    expect(response.status).toBe(413);
  });
});

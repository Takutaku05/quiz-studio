import { createMcpHandler } from '@modelcontextprotocol/server';
import { createTestMcpServer } from './server';

// 認証が無く誰でも呼び出せるため、受け取る大きさを抑える
const MAX_REQUEST_BYTES = 1024 * 1024;

const mcpHandler = createMcpHandler(createTestMcpServer, {
  maxRequestBodySize: MAX_REQUEST_BYTES,
  // ツールの一覧は変わらないので、変更通知のために接続を開いたままにしない
  maxSubscriptions: 0,
});

export default {
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== '/mcp') {
      return new Response('Not Found', { status: 404 });
    }
    return mcpHandler.fetch(request);
  },
};

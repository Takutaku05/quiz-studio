export type OAuthClientName = 'ChatGPT' | 'Claude';

const CHATGPT_ORIGIN = 'https://chatgpt.com';
const CHATGPT_CALLBACK_PATH = /^\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]+)$/;
const CLAUDE_ORIGIN = 'https://claude.ai';
const CLAUDE_CALLBACK_PATH = '/api/mcp/auth_callback';

/**
 * 連携を許可できるアプリ（ChatGPT / Claude）の戻り先 URL ならその名前を、それ以外は null を返す。
 * アプリの登録は誰でもでき、名前も自由に付けられるため、連携先が本物かは戻り先で判断する。
 */
export function identifyOAuthClient(url: string): OAuthClientName | null {
  try {
    const { origin, pathname } = new URL(url);
    if (origin === CHATGPT_ORIGIN && CHATGPT_CALLBACK_PATH.test(pathname)) {
      return 'ChatGPT';
    }
    if (origin === CLAUDE_ORIGIN && pathname === CLAUDE_CALLBACK_PATH) {
      return 'Claude';
    }
    return null;
  } catch {
    return null;
  }
}

/** SDK が ID を URL のパスにそのまま埋め込むため、パスを変えられる文字を含まないことを確かめる。 */
export function isAuthorizationId(id: string): boolean {
  return /^[\w-]+$/.test(id);
}

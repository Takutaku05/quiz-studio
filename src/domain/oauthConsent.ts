const CHATGPT_ORIGIN = 'https://chatgpt.com';
const CHATGPT_CALLBACK_PATH = /^\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]+)$/;

/**
 * ChatGPT が連携の結果を受け取る URL か。
 * アプリの登録は誰でもでき、名前も自由に付けられるため、連携先が本物かは戻り先で判断する。
 */
export function isChatGptRedirectUrl(url: string): boolean {
  try {
    const { origin, pathname } = new URL(url);
    return origin === CHATGPT_ORIGIN && CHATGPT_CALLBACK_PATH.test(pathname);
  } catch {
    return false;
  }
}

/** SDK が ID を URL のパスにそのまま埋め込むため、パスを変えられる文字を含まないことを確かめる。 */
export function isAuthorizationId(id: string): boolean {
  return /^[\w-]+$/.test(id);
}

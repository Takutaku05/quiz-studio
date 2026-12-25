/** アプリの外の URL へ移動する。URL が安全かは、呼び出す側で確かめておく。 */
export function redirectToExternal(url: string): void {
  window.location.assign(url);
}

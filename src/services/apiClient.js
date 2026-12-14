/**
 * Axios config for a signed-in request.
 * The token is the one saved at sign-in. A missing token is still sent as
 * "Bearer null", matching the screens this replaces, so the server rejects it
 * the same way. This does not throw.
 * Extra axios options (responseType and the rest) stay on the config.
 * Extra headers are kept. Authorization always comes from the token.
 * Pass a token to use that value as given, including an empty string, without
 * reading storage again.
 */
export function authConfig(extra = {}, token = localStorage.getItem('token')) {
  const { headers: extraHeaders, ...rest } = extra;
  return {
    ...rest,
    headers: {
      ...extraHeaders,
      Authorization: `Bearer ${token}`,
    },
  };
}

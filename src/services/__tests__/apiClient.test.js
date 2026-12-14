/**
 * Signed-in axios calls share one config.
 * The token is the one saved at sign-in. A missing token is still sent as
 * "Bearer null", the same string the screens send today, so the server rejects
 * it the same way. The helper does not throw.
 * Extra axios options stay on the config. Extra headers stay too.
 * Authorization always comes from the token, so a caller cannot drop it.
 * An explicit token is used as given, including an empty string, and storage
 * is not read again. That keeps the bid PDF load, which sends "Bearer " when
 * signed out, on the same helper.
 */
import { authConfig } from '../apiClient';

describe('authConfig', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('sends the saved token as a Bearer header and nothing else', () => {
    localStorage.setItem('token', 'saved-token');

    expect(authConfig()).toEqual({
      headers: { Authorization: 'Bearer saved-token' },
    });
  });

  test('reads the token at call time', () => {
    localStorage.setItem('token', 'first');
    expect(authConfig()).toEqual({
      headers: { Authorization: 'Bearer first' },
    });

    localStorage.setItem('token', 'second');
    expect(authConfig()).toEqual({
      headers: { Authorization: 'Bearer second' },
    });
  });

  test('sends Bearer null when no token is saved', () => {
    expect(authConfig()).toEqual({
      headers: { Authorization: 'Bearer null' },
    });
  });

  test('keeps extra axios options beside the header', () => {
    localStorage.setItem('token', 'saved-token');

    expect(authConfig({ responseType: 'blob' })).toEqual({
      responseType: 'blob',
      headers: { Authorization: 'Bearer saved-token' },
    });
  });

  test('keeps extra headers and still sets Authorization from the saved token', () => {
    localStorage.setItem('token', 'saved-token');

    expect(authConfig({
      headers: {
        Accept: 'text/csv',
        Authorization: 'Bearer someone-else',
      },
    })).toEqual({
      headers: {
        Accept: 'text/csv',
        Authorization: 'Bearer saved-token',
      },
    });
  });

  test('uses an explicit token, including an empty one, without reading storage', () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage should not be read');
    });

    expect(authConfig({}, 'explicit-token')).toEqual({
      headers: { Authorization: 'Bearer explicit-token' },
    });
    expect(authConfig({ responseType: 'blob' }, '')).toEqual({
      responseType: 'blob',
      headers: { Authorization: 'Bearer ' },
    });

    getItem.mockRestore();
  });
});

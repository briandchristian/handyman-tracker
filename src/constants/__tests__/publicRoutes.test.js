import { isPrivateAppPath, isPublicPath, PUBLIC_PATHS } from '../publicRoutes';

describe('publicRoutes', () => {
  test('marks marketing, bid, and login as public', () => {
    expect(PUBLIC_PATHS).toEqual(['/', '/bid', '/build-a-bid', '/login', '/service-area', '/privacy-policy']);
    expect(isPublicPath('/')).toBe(true);
    expect(isPublicPath('/bid')).toBe(true);
    expect(isPublicPath('/build-a-bid')).toBe(true);
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/privacy-policy')).toBe(true);
    expect(isPublicPath('/dashboard')).toBe(false);
  });

  test('treats signed-in app routes as private and leaves unknown URLs public', () => {
    expect(isPrivateAppPath('/dashboard')).toBe(true);
    expect(isPrivateAppPath('/customers/abc/jobs/1')).toBe(true);
    expect(isPrivateAppPath('/old-handyman-page')).toBe(false);
    expect(isPrivateAppPath('/services/burglar-alarms')).toBe(false);
  });
});

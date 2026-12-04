type Keychain = typeof import('../../../src/index');
type Credential = { username: string; password: string };

let keychain: Keychain;
let credentials: Map<string, Credential>;
let failReset: string | null;
let failGet: string | null;

function service(options: { service?: string } | null | undefined) {
  return options?.service ?? '';
}

const native = {
  setGenericPasswordForOptions: jest.fn(
    async (
      options: { service?: string },
      username: string,
      password: string
    ) => {
      credentials.set(service(options), { username, password });
      return { service: service(options), storage: 'KeystoreAESGCM_NoAuth' };
    }
  ),
  getGenericPasswordForOptions: jest.fn(
    async (options: { service?: string }) => {
      const id = service(options);
      if (failGet === id && credentials.has(id)) {
        failGet = null;
        throw new Error('simulated verification failure');
      }
      const value = credentials.get(id);
      return value
        ? {
            service: service(options),
            storage: 'KeystoreAESGCM_NoAuth',
            ...value,
          }
        : false;
    }
  ),
  hasGenericPasswordForOptions: jest.fn(async (options: { service?: string }) =>
    credentials.has(service(options))
  ),
  resetGenericPasswordForOptions: jest.fn(
    async (options: { service?: string }) => {
      const id = service(options);
      if (failReset === id) {
        failReset = null;
        throw new Error('simulated delete failure');
      }
      credentials.delete(id);
      return true;
    }
  ),
};

function seed(serviceName: string, username: string) {
  credentials.set(serviceName, { username, password: 'password' });
}

beforeEach(() => {
  credentials = new Map();
  failReset = null;
  failGet = null;
  jest.resetModules();
  jest.doMock('../../../src/NativeKeychainManager', () => ({
    __esModule: true,
    default: native,
  }));
  jest.doMock('react-native', () => ({
    AppState: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'android' },
  }));
  keychain = require('../../../src/index') as Keychain;
});

describe('generic password migration', () => {
  it('resumes when the target was committed but sources remain', async () => {
    seed('legacy-a', 'session');
    seed('legacy-b', 'session');
    seed('session', 'session');

    const result = await keychain.migrateGenericPassword({
      from: ['legacy-a', 'legacy-b'],
      to: 'session',
    });

    expect(result && result.migrated).toBe(true);
    expect(result && result.migratedFrom).toEqual(['legacy-a', 'legacy-b']);
    expect(credentials.get('session')).toEqual({
      username: 'session',
      password: 'password',
    });
    expect(credentials.has('legacy-a')).toBe(false);
    expect(credentials.has('legacy-b')).toBe(false);
  });

  it('rejects conflicting sources before changing storage', async () => {
    seed('legacy-a', 'first');
    seed('legacy-b', 'second');

    await expect(
      keychain.migrateGenericPassword({
        from: ['legacy-a', 'legacy-b'],
        to: 'session',
      })
    ).rejects.toMatchObject({ code: keychain.ERROR_CODE.MIGRATION_CONFLICT });

    expect(credentials.has('legacy-a')).toBe(true);
    expect(credentials.has('legacy-b')).toBe(true);
    expect(credentials.has('session')).toBe(false);
  });

  it('rolls back a failed source deletion to the original services', async () => {
    seed('legacy-a', 'session');
    seed('legacy-b', 'session');
    failReset = 'legacy-b';

    await expect(
      keychain.migrateGenericPassword({
        from: ['legacy-a', 'legacy-b'],
        to: 'session',
      })
    ).rejects.toThrow('simulated delete failure');

    expect(credentials.get('legacy-a')).toEqual({
      username: 'session',
      password: 'password',
    });
    expect(credentials.get('legacy-b')).toEqual({
      username: 'session',
      password: 'password',
    });
    expect(credentials.has('session')).toBe(false);
  });

  it('rolls back the target when verification fails after writing', async () => {
    seed('legacy-a', 'session');
    failGet = 'session';

    await expect(
      keychain.migrateGenericPassword({
        from: ['legacy-a'],
        to: 'session',
      })
    ).rejects.toThrow('simulated verification failure');

    expect(credentials.get('legacy-a')).toEqual({
      username: 'session',
      password: 'password',
    });
    expect(credentials.has('session')).toBe(false);
  });
});

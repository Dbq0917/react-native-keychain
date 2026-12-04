type Coordinator = typeof import('../../../src/coordinator');

let coordinator: Coordinator;

beforeAll(() => {
  jest.resetModules();
  jest.doMock('react-native', () => ({
    AppState: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'ios' },
  }));
  coordinator = require('../../../src/coordinator') as Coordinator;
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('credential operation coordination', () => {
  it('shares one native read between concurrent consumers', async () => {
    const operation = jest.fn(() => {
      const result = deferred<{ username: string }>();
      setTimeout(() => result.resolve({ username: 'session' }), 0);
      return result.promise;
    });
    const scope = coordinator.getGenericScopeKey({
      service: 'com.example.session',
    });

    const first = coordinator.enqueueCredentialRead(
      scope,
      'value',
      undefined,
      operation
    );
    const second = coordinator.enqueueCredentialRead(
      scope,
      'value',
      undefined,
      operation
    );

    expect(first).toBe(second);
    await expect(first).resolves.toEqual({ username: 'session' });
    await expect(second).resolves.toEqual({ username: 'session' });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('runs mutations in invocation order', async () => {
    const scope = coordinator.getGenericScopeKey({
      service: 'com.example.session',
    });
    const firstResult = deferred<string>();
    const secondResult = deferred<string>();
    const order: string[] = [];

    const first = coordinator.enqueueCredentialMutation(scope, async () => {
      order.push('first');
      return firstResult.promise;
    });
    const second = coordinator.enqueueCredentialMutation(scope, async () => {
      order.push('second');
      return secondResult.promise;
    });

    await flush();
    expect(order).toEqual(['first']);

    firstResult.resolve('first');
    await expect(first).resolves.toBe('first');
    await flush();
    expect(order).toEqual(['first', 'second']);

    secondResult.resolve('second');
    await expect(second).resolves.toBe('second');
  });

  it('does not share value reads with existence checks', async () => {
    const scope = coordinator.getGenericScopeKey({
      service: 'com.example.session',
    });
    const seen: string[] = [];

    const value = coordinator.enqueueCredentialRead(
      scope,
      'value',
      undefined,
      async () => {
        seen.push('value');
        return { username: 'session' };
      }
    );
    const exists = coordinator.enqueueCredentialRead(
      scope,
      'exists',
      undefined,
      async () => {
        seen.push('exists');
        return true;
      }
    );

    await expect(value).resolves.toEqual({ username: 'session' });
    await expect(exists).resolves.toBe(true);
    expect(seen).toEqual(['value', 'exists']);
  });
});

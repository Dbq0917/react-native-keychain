import { AppState } from 'react-native';
import type { BaseOptions, KeychainChangeEvent } from './types';

type Scope = {
  kind: 'generic' | 'internet';
  id: string;
  cloudSync: boolean;
  accessGroup?: string;
};

type InFlightRead = {
  version: string;
  promise: Promise<unknown>;
};

const queues = new Map<string, Promise<unknown>>();
const versions = new Map<string, number>();
const inFlightReads = new Map<string, InFlightRead>();
const listeners = new Set<(event: KeychainChangeEvent) => void>();

const CREDENTIAL_QUEUE_KEY = '\u001fcredentials';
const GLOBAL_QUEUE_KEY = '\u001fmigration';

let readEpoch = 0;
let appStateSubscription: { remove(): void } | null = null;

function scopeId(options?: BaseOptions): string {
  return options?.service ?? '';
}

function scopeFromOptions(
  kind: Scope['kind'],
  options?: BaseOptions,
  id = scopeId(options)
): Scope {
  return {
    kind,
    id,
    cloudSync: options?.cloudSync === true,
    accessGroup: options?.accessGroup,
  };
}

function namespaceKey(scope: Scope): string {
  return JSON.stringify([
    scope.kind,
    scope.id,
    scope.cloudSync ? 'sync' : 'local',
    scope.accessGroup ?? '',
  ]);
}

export function getGenericScopeKey(options?: BaseOptions): string {
  return namespaceKey(scopeFromOptions('generic', options));
}

export function getInternetScopeKey(
  server: string,
  options?: BaseOptions
): string {
  return namespaceKey(scopeFromOptions('internet', options, server));
}

function readKey(
  scopeKey: string,
  operation: 'value' | 'exists',
  accessControl?: string
): string {
  return JSON.stringify([scopeKey, operation, accessControl ?? '']);
}

function currentVersion(scopeKey: string): number {
  return versions.get(scopeKey) ?? 0;
}

function versionToken(scopeKey: string): string {
  return `${readEpoch}:${currentVersion(scopeKey)}`;
}

function bumpVersion(scopeKey: string): number {
  const next = currentVersion(scopeKey) + 1;
  versions.set(scopeKey, next);
  return next;
}

function enqueue<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = queues.get(key);
  const pending = previous
    ? previous.then(operation, operation)
    : Promise.resolve().then(operation);
  queues.set(key, pending);

  const cleanup = () => {
    if (queues.get(key) === pending) {
      queues.delete(key);
    }
  };
  pending.then(cleanup, cleanup);
  return pending;
}

export function enqueueCredentialRead<T>(
  scopeKey: string,
  operationKind: 'value' | 'exists',
  accessControl: string | undefined,
  operation: () => Promise<T>
): Promise<T> {
  const key = readKey(scopeKey, operationKind, accessControl);
  const version = versionToken(scopeKey);
  const pending = inFlightReads.get(key);

  if (pending && pending.version === version) {
    return pending.promise as Promise<T>;
  }

  const promise = enqueue(CREDENTIAL_QUEUE_KEY, operation);
  inFlightReads.set(key, { version, promise });

  const cleanup = () => {
    const current = inFlightReads.get(key);
    if (current?.promise === promise) {
      inFlightReads.delete(key);
    }
  };
  promise.then(cleanup, cleanup);
  return promise;
}

export function enqueueCredentialMutation<T>(
  scopeKey: string,
  operation: () => Promise<T>
): Promise<T> {
  bumpVersion(scopeKey);
  return enqueue(CREDENTIAL_QUEUE_KEY, operation);
}

export function enqueueGlobalMutation<T>(
  operation: () => Promise<T>
): Promise<T> {
  return enqueue(GLOBAL_QUEUE_KEY, operation);
}

function notify(event: KeychainChangeEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // One consumer must not prevent the others from refreshing.
    }
  }
}

export function notifyCredentialChange(
  kind: KeychainChangeEvent['kind'],
  scopeKey: string,
  reason: KeychainChangeEvent['reason']
): void {
  notify({ kind, scopeKey, reason });
}

function handleAppState(state: string): void {
  if (state !== 'active') {
    return;
  }

  // A read that started before backgrounding may be stale or already
  // invalidated. Never let a new read join it.
  inFlightReads.clear();
  readEpoch += 1;
  notify({ reason: 'app-active' });
}

function startAppStateMonitor(): void {
  if (appStateSubscription) {
    return;
  }

  const observable = AppState as unknown as {
    addEventListener?: (
      type: 'change',
      listener: (state: string) => void
    ) => { remove(): void };
  };
  if (typeof observable.addEventListener !== 'function') {
    return;
  }

  appStateSubscription = observable.addEventListener('change', handleAppState);
}

function stopAppStateMonitor(): void {
  appStateSubscription?.remove();
  appStateSubscription = null;
}

/**
 * Subscribes to credential writes, resets, and app foreground events.
 * Protected reads are still required to refresh credential values.
 */
export function subscribeToKeychainChanges(
  listener: (event: KeychainChangeEvent) => void
): () => void {
  if (!listener) {
    return () => undefined;
  }

  listeners.add(listener);
  startAppStateMonitor();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopAppStateMonitor();
    }
  };
}

export function eventMatchesScope(
  event: KeychainChangeEvent,
  scopeKey: string
): boolean {
  return event.scopeKey === scopeKey;
}

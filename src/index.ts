import { Platform } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ACCESSIBLE,
  ACCESS_CONTROL,
  AUTHENTICATION_TYPE,
  SECURITY_LEVEL,
  STORAGE_TYPE,
  BIOMETRY_TYPE,
  ERROR_CODE,
} from './enums';
import type {
  Result,
  UserCredentials,
  InternetCredentials,
  SharedWebCredentials,
  GetOptions,
  GetAllOptions,
  GetAllInternetCredentialServersOptions,
  BaseOptions,
  SetOptions,
  AuthenticationTypeOption,
  AccessControlOption,
  GenericPasswordMigrationResult,
  KeychainCredentialState,
  MigrateGenericPasswordOptions,
} from './types';
import { normalizeAuthPrompt } from './normalizeOptions';
import RNKeychainManager from './NativeKeychainManager';
import {
  enqueueCredentialMutation,
  enqueueCredentialRead,
  enqueueGlobalMutation,
  eventMatchesScope,
  getGenericScopeKey,
  getInternetScopeKey,
  notifyCredentialChange,
  subscribeToKeychainChanges,
} from './coordinator';

/**
 * Saves the `username` and `password` combination for the given service.
 *
 * @param {string} username - The username or e-mail to be saved.
 * @param {string} password - The password to be saved.
 * @param {SetOptions} [options] - A keychain options object.
 *
 * @returns {Promise<false | Result>} Resolves to an object containing `service` and `storage` when successful, or `false` on failure.
 *
 * @example
 * ```typescript
 * await Keychain.setGenericPassword('username', 'password');
 * ```
 */
export function setGenericPassword(
  username: string,
  password: string,
  options?: SetOptions
): Promise<false | Result> {
  const normalizedOptions = normalizeAuthPrompt(options);
  const scopeKey = getGenericScopeKey(normalizedOptions);
  notifyCredentialChange('generic', scopeKey, 'invalidate');
  return enqueueCredentialMutation(scopeKey, async () => {
    try {
      const result = (await RNKeychainManager.setGenericPasswordForOptions(
        normalizedOptions,
        username,
        password
      )) as false | Result;
      if (result) {
        notifyCredentialChange('generic', scopeKey, 'set');
      } else {
        notifyCredentialChange('generic', scopeKey, 'refresh');
      }
      return result;
    } catch (error) {
      notifyCredentialChange('generic', scopeKey, 'refresh');
      throw error;
    }
  });
}

/**
 * Fetches the `username` and `password` combination for the given service.
 *
 * @param {GetOptions} [options] - A keychain options object.
 *
 * @returns {Promise<false | UserCredentials>} Resolves to an object containing `service`, `username`, `password`, and `storage` when credentials are found, or `false` when no credentials exist for the requested service.
 * Keychain access errors reject the promise.
 *
 * @example
 * ```typescript
 * const credentials = await Keychain.getGenericPassword();
 * if (credentials) {
 *   console.log('Credentials successfully loaded for user ' + credentials.username);
 * } else {
 *   console.log('No credentials stored');
 * }
 * ```
 */
export function getGenericPassword(
  options?: GetOptions
): Promise<false | UserCredentials> {
  const normalizedOptions = normalizeAuthPrompt(options);
  const scopeKey = getGenericScopeKey(normalizedOptions);
  return enqueueCredentialRead(
    scopeKey,
    'value',
    normalizedOptions.accessControl,
    () =>
      RNKeychainManager.getGenericPasswordForOptions(
        normalizedOptions
      ) as Promise<false | UserCredentials>
  );
}

/**
 * Checks if generic password exists for the given service.
 *
 * @param {BaseOptions} [options] - A keychain options object.
 *
 * @returns {Promise<boolean>} Resolves to `true` if a password exists, otherwise `false`.
 *
 * @example
 * ```typescript
 * const hasPassword = await Keychain.hasGenericPassword();
 * console.log('Password exists:', hasPassword);
 * ```
 */
export function hasGenericPassword(options?: BaseOptions): Promise<boolean> {
  const scopeKey = getGenericScopeKey(options);
  return enqueueCredentialRead(scopeKey, 'exists', undefined, () =>
    RNKeychainManager.hasGenericPasswordForOptions(options)
  );
}

/**
 * Deletes all generic password keychain entries for the given service.
 *
 * @param {BaseOptions} [options] - A keychain options object.
 *
 * @returns {Promise<boolean>} Resolves to `true` when successful, otherwise `false`.
 *
 * @example
 * ```typescript
 * const success = await Keychain.resetGenericPassword();
 * console.log('Password reset successful:', success);
 * ```
 */
export function resetGenericPassword(options?: BaseOptions): Promise<boolean> {
  const scopeKey = getGenericScopeKey(options);
  notifyCredentialChange('generic', scopeKey, 'invalidate');
  return enqueueCredentialMutation(scopeKey, async () => {
    try {
      const result =
        await RNKeychainManager.resetGenericPasswordForOptions(options);
      if (result) {
        notifyCredentialChange('generic', scopeKey, 'reset');
      } else {
        notifyCredentialChange('generic', scopeKey, 'refresh');
      }
      return result;
    } catch (error) {
      notifyCredentialChange('generic', scopeKey, 'refresh');
      throw error;
    }
  });
}

/**
 * Gets all service keys used in generic password keychain entries.
 *
 * @returns {Promise<string[]>} Resolves to an array of strings representing service keys.
 *
 * @example
 * ```typescript
 * const services = await Keychain.getAllGenericPasswordServices();
 * console.log('Services:', services);
 * ```
 */
export function getAllGenericPasswordServices(
  options?: GetAllOptions
): Promise<string[]> {
  return enqueueGlobalMutation(() =>
    RNKeychainManager.getAllGenericPasswordServices(options)
  );
}

/**
 * Lists distinct internet credential servers without returning usernames or passwords.
 * Returns an empty array when no matching entries exist. Ordering is unspecified.
 *
 * On iOS, `cloudSync` and `accessGroup` select the same scope as credential reads.
 * Items requiring authentication are skipped by default; set `skipUIAuth: false`
 * to allow authentication UI.
 *
 * On Android, only entries saved as internet credentials by this version are
 * included by default. `includeLegacy: true` also includes unclassified older
 * records, which may contain generic password services. Generic and internet
 * credentials still share a namespace on Android.
 *
 * @example
 * ```ts
 * const servers = await Keychain.getAllInternetCredentialServers();
 * ```
 */
export function getAllInternetCredentialServers(
  options?: GetAllInternetCredentialServersOptions
): Promise<string[]> {
  return enqueueGlobalMutation(() =>
    RNKeychainManager.getAllInternetCredentialServers(options)
  );
}

/**
 * Checks if internet credentials exist for the given server.
 *
 * @param {BaseOptions} options - A keychain options object containing the server.
 *
 * @returns {Promise<boolean>} Resolves to `true` if internet credentials exist, otherwise `false`.
 *
 * @example
 * ```typescript
 * const hasCredentials = await Keychain.hasInternetCredentials({ server: 'https://example.com' });
 * console.log('Internet credentials exist:', hasCredentials);
 * ```
 */
export function hasInternetCredentials(options: BaseOptions): Promise<boolean> {
  const scopeKey = getInternetScopeKey(options.server ?? '', options);
  return enqueueCredentialRead(scopeKey, 'exists', undefined, () =>
    RNKeychainManager.hasInternetCredentialsForOptions(options)
  );
}

/**
 * Saves the internet credentials for the given server.
 *
 * @param {string} server - The server URL.
 * @param {string} username - The username or e-mail to be saved.
 * @param {string} password - The password to be saved.
 * @param {SetOptions} [options] - A keychain options object.
 *
 * @returns {Promise<false | Result>} Resolves to an object containing `service` and `storage` when successful, or `false` on failure.
 *
 * @example
 * ```typescript
 * await Keychain.setInternetCredentials('https://example.com', 'username', 'password');
 * ```
 */
export function setInternetCredentials(
  server: string,
  username: string,
  password: string,
  options?: SetOptions
): Promise<false | Result> {
  const normalizedOptions = normalizeAuthPrompt(options);
  const scopeKey = getInternetScopeKey(server, normalizedOptions);
  notifyCredentialChange('internet', scopeKey, 'invalidate');
  return enqueueCredentialMutation(scopeKey, async () => {
    try {
      const result = (await RNKeychainManager.setInternetCredentialsForServer(
        server,
        username,
        password,
        normalizedOptions
      )) as false | Result;
      if (result) {
        notifyCredentialChange('internet', scopeKey, 'set');
      } else {
        notifyCredentialChange('internet', scopeKey, 'refresh');
      }
      return result;
    } catch (error) {
      notifyCredentialChange('internet', scopeKey, 'refresh');
      throw error;
    }
  });
}

/**
 * Fetches the internet credentials for the given server.
 *
 * @param {string} server - The server URL.
 * @param {GetOptions} [options] - A keychain options object.
 *
 * @returns {Promise<false | InternetCredentials>} Resolves to credentials containing `server` on iOS or `service` on Android, or `false` when no credentials are found.
 *
 * @example
 * ```typescript
 * const credentials = await Keychain.getInternetCredentials('https://example.com');
 * if (credentials) {
 *   console.log('Credentials loaded for user ' + credentials.username);
 * } else {
 *   console.log('No credentials stored for server');
 * }
 * ```
 */
export function getInternetCredentials(
  server: string,
  options?: GetOptions
): Promise<false | InternetCredentials> {
  const normalizedOptions = normalizeAuthPrompt(options);
  const scopeKey = getInternetScopeKey(server, normalizedOptions);
  return enqueueCredentialRead(
    scopeKey,
    'value',
    normalizedOptions.accessControl,
    () =>
      RNKeychainManager.getInternetCredentialsForServer(
        server,
        normalizedOptions
      ) as Promise<false | InternetCredentials>
  );
}

/**
 * Deletes all internet password keychain entries for the given server.
 *
 * @param {BaseOptions} options - A keychain options object containing the server.
 *
 * @returns {Promise<boolean>} Resolves to `true` when the operation is completed.
 *
 * @example
 * ```typescript
 * await Keychain.resetInternetCredentials({ server: 'https://example.com' });
 * console.log('Credentials reset for server');
 * ```
 */
export function resetInternetCredentials(
  options: BaseOptions
): Promise<boolean> {
  const server = options.server ?? '';
  const scopeKey = getInternetScopeKey(server, options);
  notifyCredentialChange('internet', scopeKey, 'invalidate');
  return enqueueCredentialMutation(scopeKey, async () => {
    try {
      const result =
        await RNKeychainManager.resetInternetCredentialsForOptions(options);
      if (result) {
        notifyCredentialChange('internet', scopeKey, 'reset');
      } else {
        notifyCredentialChange('internet', scopeKey, 'refresh');
      }
      return result;
    } catch (error) {
      notifyCredentialChange('internet', scopeKey, 'refresh');
      throw error;
    }
  });
}

/**
 * Gets the type of biometric authentication supported by the device.
 *
 * @returns {Promise<null | BIOMETRY_TYPE>} Resolves to a `BIOMETRY_TYPE` when supported, otherwise `null`.
 *
 * @example
 * ```typescript
 * const biometryType = await Keychain.getSupportedBiometryType();
 * console.log('Supported Biometry Type:', biometryType);
 * ```
 */
export function getSupportedBiometryType(): Promise<null | BIOMETRY_TYPE> {
  if (!RNKeychainManager.getSupportedBiometryType) {
    return Promise.resolve(null);
  }

  return RNKeychainManager.getSupportedBiometryType() as Promise<null | BIOMETRY_TYPE>;
}

/**
 * Request shared web credentials.
 *
 * @platform iOS
 *
 * @returns {Promise<false | SharedWebCredentials>} Resolves to an object containing `server`, `username`, and `password` if approved, or `false` if denied.
 *
 * @example
 * ```typescript
 * const credentials = await Keychain.requestSharedWebCredentials();
 * if (credentials) {
 *   console.log('Shared credentials retrieved');
 * } else {
 *   console.log('No shared credentials available');
 * }
 * ```
 */
export function requestSharedWebCredentials(): Promise<
  false | SharedWebCredentials
> {
  if (Platform.OS !== 'ios' || !RNKeychainManager.requestSharedWebCredentials) {
    return Promise.reject(
      new Error(
        `requestSharedWebCredentials() is not supported on ${Platform.OS} yet`
      )
    );
  }
  return RNKeychainManager.requestSharedWebCredentials() as Promise<
    false | SharedWebCredentials
  >;
}

/**
 * Sets shared web credentials.
 *
 * @platform iOS
 *
 * @param {string} server - The server URL.
 * @param {string} username - The username or e-mail to be saved.
 * @param {string} [password] - The password to be saved.
 *
 * @returns {Promise<boolean>} Resolves to `true` when the operation is completed.
 *
 * @example
 * ```typescript
 * await Keychain.setSharedWebCredentials('https://example.com', 'username', 'password');
 * console.log('Shared web credentials set');
 * ```
 */
export function setSharedWebCredentials(
  server: string,
  username: string,
  password?: string
): Promise<boolean> {
  if (
    Platform.OS !== 'ios' ||
    !RNKeychainManager.setSharedWebCredentialsForServer
  ) {
    return Promise.reject(
      new Error(
        `setSharedWebCredentials() is not supported on ${Platform.OS} yet`
      )
    );
  }
  return RNKeychainManager.setSharedWebCredentialsForServer(
    server,
    username,
    password
  );
}

/**
 * Checks if the current device supports the specified authentication policy.
 *
 * @platform iOS
 *
 * @param {AuthenticationTypeOption} [options] - A keychain options object.
 *
 * @returns {Promise<boolean>} Resolves to `true` when supported, otherwise `false`.
 *
 * @example
 * ```typescript
 * const canAuthenticate = await Keychain.canImplyAuthentication();
 * console.log('Can imply authentication:', canAuthenticate);
 * ```
 */
export function canImplyAuthentication(
  options?: AuthenticationTypeOption
): Promise<boolean> {
  if (!RNKeychainManager.canCheckAuthentication) {
    return Promise.resolve(false);
  }
  return RNKeychainManager.canCheckAuthentication(options);
}

/**
 * Returns the security level supported by the library on the current device.
 *
 * @platform Android
 *
 * @param {AccessControlOption} [options] - A keychain options object.
 *
 * @returns {Promise<null | SECURITY_LEVEL>} Resolves to a `SECURITY_LEVEL` when supported, otherwise `null`.
 *
 * @example
 * ```typescript
 * const securityLevel = await Keychain.getSecurityLevel();
 * console.log('Security Level:', securityLevel);
 * ```
 */
export function getSecurityLevel(
  options?: AccessControlOption
): Promise<null | SECURITY_LEVEL> {
  if (!RNKeychainManager.getSecurityLevel) {
    return Promise.resolve(null);
  }
  return RNKeychainManager.getSecurityLevel(
    options
  ) as Promise<null | SECURITY_LEVEL>;
}

/**
 * Checks if passcode authentication is available on the current device.
 *
 * @returns {Promise<boolean>} Resolves to `true` if passcode authentication is available, otherwise `false`.
 *
 * @example
 * ```typescript
 * const isAvailable = await Keychain.isPasscodeAuthAvailable();
 * console.log('Passcode authentication available:', isAvailable);
 * ```
 */
export function isPasscodeAuthAvailable(): Promise<boolean> {
  if (!RNKeychainManager.isPasscodeAuthAvailable) {
    return Promise.resolve(false);
  }
  return RNKeychainManager.isPasscodeAuthAvailable();
}

function migrationError(code: ERROR_CODE, message: string): Error {
  const error = new Error(message) as Error & { code: ERROR_CODE };
  error.code = code;
  return error;
}

function sameCredential(
  left: UserCredentials,
  right: UserCredentials
): boolean {
  return left.username === right.username && left.password === right.password;
}

function migrationSources(options: MigrateGenericPasswordOptions): string[] {
  const from = Array.isArray(options.from) ? options.from : [options.from];
  return [...new Set(from)].filter((service) => service !== options.to);
}

function migrationSetOptions(options: MigrateGenericPasswordOptions) {
  const targetOptions: Record<string, unknown> = {
    ...options,
  };
  delete targetOptions.from;
  delete targetOptions.to;
  return targetOptions as SetOptions;
}

function migrationGetOptions(
  options: MigrateGenericPasswordOptions,
  service: string
): GetOptions {
  return {
    service,
    cloudSync: options.cloudSync,
    accessGroup: options.accessGroup,
    accessControl: options.accessControl,
    authenticationPrompt: options.authenticationPrompt,
  };
}

function migrationSourceSetOptions(
  options: MigrateGenericPasswordOptions,
  service: string,
  credential: UserCredentials
): SetOptions {
  const sourceOptions = {
    ...migrationSetOptions(options),
    service,
  };
  if (credential.storage !== 'keychain') {
    sourceOptions.storage = credential.storage;
  }
  return sourceOptions;
}

/**
 * Moves generic-password credentials from legacy service names to one target.
 *
 * The target is written and verified before any source is deleted. If a live
 * deletion fails, restored sources and target roll back to their prior state.
 * If the process stops after the target is written, calling this function
 * again recognizes the verified target, removes the remaining sources, and
 * completes the migration without another sign-in.
 *
 * All existing sources must contain the same username and password. A
 * conflicting source or target rejects with
 * `ERROR_CODE.MIGRATION_CONFLICT` before anything is changed.
 */
export function migrateGenericPassword(
  options: MigrateGenericPasswordOptions
): Promise<false | GenericPasswordMigrationResult> {
  return enqueueGlobalMutation(async () => {
    const sources = migrationSources(options);
    if (!options.to || sources.length === 0) {
      throw migrationError(
        ERROR_CODE.INVALID_PARAMETERS,
        'A migration needs a target service and at least one distinct source'
      );
    }

    const targetOptions = migrationSetOptions(options);
    const targetResetOptions: BaseOptions = {
      service: options.to,
      cloudSync: options.cloudSync,
      accessGroup: options.accessGroup,
    };
    const target = await getGenericPassword(
      migrationGetOptions(options, options.to)
    );

    const existingSources: Array<{
      service: string;
      credential: UserCredentials;
    }> = [];
    for (const service of sources) {
      const credential = await getGenericPassword(
        migrationGetOptions(options, service)
      );
      if (credential) {
        existingSources.push({ service, credential });
      }
    }

    if (existingSources.length === 0) {
      if (!target) {
        return false;
      }
      return {
        ...target,
        migrated: false,
        migratedFrom: [],
      };
    }

    const canonical: UserCredentials = target || existingSources[0]!.credential;
    for (const source of existingSources) {
      if (!sameCredential(canonical, source.credential)) {
        throw migrationError(
          ERROR_CODE.MIGRATION_CONFLICT,
          `Legacy service "${source.service}" contains a different credential`
        );
      }
    }
    if (target && !sameCredential(target, canonical)) {
      throw migrationError(
        ERROR_CODE.MIGRATION_CONFLICT,
        `Target service "${options.to}" already contains a different credential`
      );
    }

    let targetWritten = false;
    if (!target) {
      const saved = await setGenericPassword(
        canonical.username,
        canonical.password,
        {
          ...targetOptions,
          service: options.to,
        }
      );
      if (!saved) {
        throw migrationError(
          ERROR_CODE.MIGRATION_INCOMPLETE,
          `Could not write migration target "${options.to}"`
        );
      }
      targetWritten = true;
    }

    let verifiedTarget = target;
    if (targetWritten) {
      try {
        verifiedTarget = await getGenericPassword(
          migrationGetOptions(options, options.to)
        );
      } catch (error) {
        try {
          await resetGenericPassword(targetResetOptions);
        } catch {
          throw migrationError(
            ERROR_CODE.MIGRATION_INCOMPLETE,
            `Could not roll back target "${options.to}" after verification failed`
          );
        }
        throw error;
      }
      if (!verifiedTarget || !sameCredential(verifiedTarget, canonical)) {
        try {
          await resetGenericPassword(targetResetOptions);
        } catch {
          throw migrationError(
            ERROR_CODE.MIGRATION_INCOMPLETE,
            `Could not roll back target "${options.to}" after verification failed`
          );
        }
        throw migrationError(
          ERROR_CODE.MIGRATION_INCOMPLETE,
          `Target "${options.to}" was not readable after it was written`
        );
      }
    }

    const removed: Array<{
      service: string;
      credential: UserCredentials;
    }> = [];
    try {
      for (const source of existingSources) {
        const reset = await resetGenericPassword({
          service: source.service,
          cloudSync: options.cloudSync,
          accessGroup: options.accessGroup,
        });
        if (!reset) {
          throw migrationError(
            ERROR_CODE.MIGRATION_INCOMPLETE,
            `Could not remove legacy service "${source.service}"`
          );
        }
        removed.push(source);
      }
    } catch (failure) {
      const rollbackFailures: unknown[] = [];

      for (const source of [...removed].reverse()) {
        try {
          const restored = await setGenericPassword(
            source.credential.username,
            source.credential.password,
            migrationSourceSetOptions(
              options,
              source.service,
              source.credential
            )
          );
          if (!restored) {
            rollbackFailures.push(source.service);
          }
        } catch (error) {
          rollbackFailures.push(error);
        }
      }

      if (targetWritten) {
        try {
          await resetGenericPassword(targetResetOptions);
        } catch (error) {
          rollbackFailures.push(error);
        }
      }

      if (rollbackFailures.length > 0) {
        throw migrationError(
          ERROR_CODE.MIGRATION_INCOMPLETE,
          `Migration failed and could not fully roll back: ${
            failure instanceof Error ? failure.message : String(failure)
          }; rollback errors: ${rollbackFailures
            .map((error) =>
              error instanceof Error ? error.message : String(error)
            )
            .join(', ')}`
        );
      }
      throw failure;
    }

    notifyCredentialChange(
      'generic',
      getGenericScopeKey({
        service: options.to,
        cloudSync: options.cloudSync,
        accessGroup: options.accessGroup,
      }),
      'migration'
    );

    const result: UserCredentials = verifiedTarget
      ? verifiedTarget
      : {
          ...canonical,
          service: options.to,
        };
    return {
      ...result,
      service: options.to,
      migrated: targetWritten || removed.length > 0,
      migratedFrom: removed.map((source) => source.service),
    };
  });
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Subscribes to writes, resets, and app foreground events for credential
 * scopes. The returned function unsubscribes.
 */
export { subscribeToKeychainChanges };

/**
 * Live generic-password state scoped to the supplied service.
 *
 * Concurrent consumers with the same options share one native read. Changing
 * the service immediately hides the previous service's state, and foregrounding
 * the app starts a fresh read so lock-screen or enrollment changes are reflected.
 */
export function useGenericPassword(
  options?: GetOptions
): KeychainCredentialState<UserCredentials> {
  const scopeKey = getGenericScopeKey(options);
  const readKey = JSON.stringify([scopeKey, options?.accessControl ?? '']);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [refreshToken, setRefreshToken] = useState(0);
  const [state, setState] = useState<{
    readKey: string;
    credentials: UserCredentials | false | undefined;
    error: Error | null;
    loading: boolean;
  }>({
    readKey,
    credentials: undefined,
    error: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    let request = 0;

    const load = async () => {
      const current = ++request;
      setState({
        readKey,
        credentials: undefined,
        error: null,
        loading: true,
      });
      try {
        const credentials = await getGenericPassword(optionsRef.current);
        if (active && current === request) {
          setState({
            readKey,
            credentials,
            error: null,
            loading: false,
          });
        }
      } catch (error) {
        if (active && current === request) {
          setState({
            readKey,
            credentials: undefined,
            error: asError(error),
            loading: false,
          });
        }
      }
    };

    load();
    const unsubscribe = subscribeToKeychainChanges((event) => {
      if (event.reason === 'invalidate' && eventMatchesScope(event, scopeKey)) {
        request += 1;
        setState({
          readKey,
          credentials: undefined,
          error: null,
          loading: true,
        });
      } else if (
        event.reason === 'app-active' ||
        eventMatchesScope(event, scopeKey)
      ) {
        load();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [readKey, refreshToken, scopeKey]);

  const visible =
    state.readKey === readKey
      ? state
      : {
          credentials: undefined,
          error: null,
          loading: true,
        };

  return {
    credentials: visible.credentials,
    error: visible.error,
    loading: visible.loading,
    refresh: () => setRefreshToken((value) => value + 1),
  };
}

/**
 * Live internet-credential state scoped to the supplied server.
 *
 * Concurrent consumers with the same options share one native read. Changing
 * the server immediately hides the previous server's state, and foregrounding
 * the app starts a fresh read so lock-screen or enrollment changes are reflected.
 */
export function useInternetCredentials(
  server: string,
  options?: GetOptions
): KeychainCredentialState<InternetCredentials> {
  const scopeKey = getInternetScopeKey(server, options);
  const readKey = JSON.stringify([scopeKey, options?.accessControl ?? '']);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [refreshToken, setRefreshToken] = useState(0);
  const [state, setState] = useState<{
    readKey: string;
    credentials: InternetCredentials | false | undefined;
    error: Error | null;
    loading: boolean;
  }>({
    readKey,
    credentials: undefined,
    error: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;
    let request = 0;

    const load = async () => {
      const current = ++request;
      setState({
        readKey,
        credentials: undefined,
        error: null,
        loading: true,
      });
      try {
        const credentials = await getInternetCredentials(
          server,
          optionsRef.current
        );
        if (active && current === request) {
          setState({
            readKey,
            credentials,
            error: null,
            loading: false,
          });
        }
      } catch (error) {
        if (active && current === request) {
          setState({
            readKey,
            credentials: undefined,
            error: asError(error),
            loading: false,
          });
        }
      }
    };

    load();
    const unsubscribe = subscribeToKeychainChanges((event) => {
      if (event.reason === 'invalidate' && eventMatchesScope(event, scopeKey)) {
        request += 1;
        setState({
          readKey,
          credentials: undefined,
          error: null,
          loading: true,
        });
      } else if (
        event.reason === 'app-active' ||
        eventMatchesScope(event, scopeKey)
      ) {
        load();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [readKey, refreshToken, scopeKey, server]);

  const visible =
    state.readKey === readKey
      ? state
      : {
          credentials: undefined,
          error: null,
          loading: true,
        };

  return {
    credentials: visible.credentials,
    error: visible.error,
    loading: visible.loading,
    refresh: () => setRefreshToken((value) => value + 1),
  };
}

export * from './enums';
export * from './types';
/** @ignore */
export default {
  SECURITY_LEVEL,
  ACCESSIBLE,
  ACCESS_CONTROL,
  AUTHENTICATION_TYPE,
  BIOMETRY_TYPE,
  STORAGE_TYPE,
  ERROR_CODE,
  getSecurityLevel,
  canImplyAuthentication,
  getSupportedBiometryType,
  setInternetCredentials,
  isPasscodeAuthAvailable,
  getInternetCredentials,
  hasInternetCredentials,
  resetInternetCredentials,
  setGenericPassword,
  getGenericPassword,
  hasGenericPassword,
  useGenericPassword,
  getAllGenericPasswordServices,
  getAllInternetCredentialServers,
  useInternetCredentials,
  resetGenericPassword,
  migrateGenericPassword,
  subscribeToKeychainChanges,
  requestSharedWebCredentials,
  setSharedWebCredentials,
};

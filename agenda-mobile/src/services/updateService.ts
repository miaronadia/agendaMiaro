export interface RemoteVersionInfo {
  version: string;
  buildId: string;
}

export type UpdateCheckStatus = 'up_to_date' | 'update_available' | 'offline' | 'error';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  currentVersion: string;
  currentBuildId: string;
  remoteVersion?: string;
  remoteBuildId?: string;
  swWaiting?: boolean;
  message: string;
}

export function getCurrentAppVersion(): string {
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
}

export function getCurrentBuildId(): string {
  return typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : '';
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isRemoteVersionNewer(
  currentVersion: string,
  currentBuildId: string,
  remote: RemoteVersionInfo,
): boolean {
  const cmp = compareSemver(remote.version, currentVersion);
  if (cmp > 0) return true;
  if (cmp < 0) return false;
  return Boolean(remote.buildId && currentBuildId && remote.buildId !== currentBuildId);
}

export async function checkForAppUpdate(
  baseUrl = '/',
  fetchImpl: typeof fetch = fetch,
): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const currentBuildId = getCurrentBuildId();

  let swWaiting = false;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration?.();
      if (reg) {
        await reg.update().catch(() => {});
        swWaiting = Boolean(reg.waiting);
      }
    }
  } catch {
    // ignorer si SW non accessible
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !swWaiting) {
    return {
      status: 'offline',
      currentVersion,
      currentBuildId,
      message: 'Tu es hors ligne. Connecte-toi à internet pour vérifier les mises à jour.',
    };
  }

  try {
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const res = await fetchImpl(`${normalizedBase}version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      if (swWaiting) {
        return {
          status: 'update_available',
          currentVersion,
          currentBuildId,
          swWaiting: true,
          message: 'Une mise à jour prête à être installée a été détectée.',
        };
      }
      return {
        status: 'error',
        currentVersion,
        currentBuildId,
        message: 'Impossible de vérifier la version pour le moment.',
      };
    }

    const remote = (await res.json()) as Partial<RemoteVersionInfo>;
    const remoteVersion = typeof remote.version === 'string' ? remote.version : currentVersion;
    const remoteBuildId = typeof remote.buildId === 'string' ? remote.buildId : '';

    if (
      swWaiting ||
      isRemoteVersionNewer(currentVersion, currentBuildId, {
        version: remoteVersion,
        buildId: remoteBuildId,
      })
    ) {
      return {
        status: 'update_available',
        currentVersion,
        currentBuildId,
        remoteVersion,
        remoteBuildId,
        swWaiting,
        message: `Nouvelle version disponible (v${remoteVersion}). Tes données locales seront conservées.`,
      };
    }

    return {
      status: 'up_to_date',
      currentVersion,
      currentBuildId,
      remoteVersion,
      remoteBuildId,
      message: `Tu as déjà la dernière version (v${currentVersion}).`,
    };
  } catch {
    if (swWaiting) {
      return {
        status: 'update_available',
        currentVersion,
        currentBuildId,
        swWaiting: true,
        message: 'Une mise à jour prête à être installée a été détectée.',
      };
    }
    return {
      status: 'offline',
      currentVersion,
      currentBuildId,
      message: 'Connexion indisponible : impossible de vérifier les mises à jour.',
    };
  }
}

/**
 * Applique la mise à jour sans toucher à IndexedDB ni à localStorage :
 * - Active le Service Worker en attente s'il existe
 * - Vide uniquement les anciens caches HTTP `agenda-miaro-pwa-*`
 * - Recharge la page
 */
export async function clearAppHttpCachesOnly(
  cachesApi: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
): Promise<number> {
  if (!cachesApi) return 0;
  const keys = await cachesApi.keys();
  const appKeys = keys.filter((k) => k.startsWith('agenda-miaro-pwa-'));
  await Promise.all(appKeys.map((k) => cachesApi.delete(k)));
  return appKeys.length;
}

export async function applyAppUpdateAndReload(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration?.();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1200);
          navigator.serviceWorker.addEventListener(
            'controllerchange',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }
    }
  } catch {
    // continuer le rechargement proprement
  }

  try {
    await clearAppHttpCachesOnly();
  } catch {
    // ignorer
  }

  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

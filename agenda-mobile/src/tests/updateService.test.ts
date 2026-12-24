import { describe, expect, it, vi } from 'vitest';
import {
  checkForAppUpdate,
  clearAppHttpCachesOnly,
  compareSemver,
  isRemoteVersionNewer,
} from '../services/updateService';

describe('Vérification et application de mise à jour sans perte', () => {
  it('compare correctement les versions semver et le buildId', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('0.9.5', '1.0.0')).toBe(-1);

    expect(isRemoteVersionNewer('1.0.0', 'build-a', { version: '1.1.0', buildId: 'build-a' })).toBe(
      true,
    );
    expect(isRemoteVersionNewer('1.0.0', 'build-a', { version: '1.0.0', buildId: 'build-b' })).toBe(
      true,
    );
    expect(isRemoteVersionNewer('1.0.0', 'build-a', { version: '1.0.0', buildId: 'build-a' })).toBe(
      false,
    );
  });

  it('détecte une mise à jour disponible, à jour ou hors ligne', async () => {
    const fetchNewer = vi.fn(async () =>
      new Response(JSON.stringify({ version: '2.0.0', buildId: 'b2' }), { status: 200 }),
    );
    const resNew = await checkForAppUpdate('/agendaMiaro/', fetchNewer as unknown as typeof fetch);
    expect(resNew.status).toBe('update_available');
    expect(resNew.remoteVersion).toBe('2.0.0');

    const fetchSame = vi.fn(async () =>
      new Response(JSON.stringify({ version: resNew.currentVersion, buildId: resNew.currentBuildId }), {
        status: 200,
      }),
    );
    const resSame = await checkForAppUpdate('/agendaMiaro/', fetchSame as unknown as typeof fetch);
    expect(resSame.status).toBe('up_to_date');

    const fetchFail = vi.fn(async () => {
      throw new Error('network error');
    });
    const resOff = await checkForAppUpdate('/agendaMiaro/', fetchFail as unknown as typeof fetch);
    expect(resOff.status).toBe('offline');
  });

  it('ne supprime que les caches HTTP agenda-miaro-pwa-* (jamais les autres caches/données)', async () => {
    const deleted: string[] = [];
    const mockCaches = {
      keys: async () => ['agenda-miaro-pwa-v5', 'agenda-miaro-pwa-v6', 'autre-app-cache'],
      delete: async (k: string) => {
        deleted.push(k);
        return true;
      },
    } as unknown as CacheStorage;

    const count = await clearAppHttpCachesOnly(mockCaches);
    expect(count).toBe(2);
    expect(deleted).toEqual(['agenda-miaro-pwa-v5', 'agenda-miaro-pwa-v6']);
  });
});

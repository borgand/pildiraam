import NodeCache from 'node-cache';
import { AlbumData } from '../types';
import config from '../utils/config';
import Logger from '../utils/logger';

class CacheService {
  private cache: NodeCache;
  private pendingFetches: Map<string, Promise<AlbumData>>;

  constructor() {
    this.cache = new NodeCache({
      stdTTL: config.cacheTtlMinutes * 60,
      checkperiod: 60,
      useClones: false
    });
    this.pendingFetches = new Map();

    this.cache.on('set', (key, _value) => {
      Logger.debug('Cache entry set', { key });
    });

    this.cache.on('del', (key, _value) => {
      Logger.debug('Cache entry deleted', { key });
    });

    this.cache.on('expired', (key, _value) => {
      Logger.debug('Cache entry expired', { key });
    });
  }

  getAlbumData(token: string): AlbumData | undefined {
    try {
      const data = this.cache.get<AlbumData>(`album:${token}`);
      if (data) {
        Logger.debug('Cache hit for album', { token: token.substring(0, 3) + '...' });
      }
      return data;
    } catch (error) {
      Logger.error('Error retrieving from cache', { token: token.substring(0, 3) + '...', error });
      return undefined;
    }
  }

  setAlbumData(token: string, data: AlbumData): void {
    try {
      this.cache.set(`album:${token}`, data);
      Logger.info('Album data cached', {
        token: token.substring(0, 3) + '...',
        photoCount: data.photos.length,
        albumName: data.metadata.streamName
      });
    } catch (error) {
      Logger.error('Error setting cache', { token: token.substring(0, 3) + '...', error });
    }
  }

  invalidateAlbum(token: string): void {
    try {
      this.cache.del(`album:${token}`);
      Logger.info('Album cache invalidated', { token: token.substring(0, 3) + '...' });
    } catch (error) {
      Logger.error('Error invalidating cache', { token: token.substring(0, 3) + '...', error });
    }
  }

  isPendingFetch(token: string): boolean {
    return this.pendingFetches.has(token);
  }

  getPendingFetch(token: string): Promise<AlbumData> | undefined {
    return this.pendingFetches.get(token);
  }

  setPendingFetch(token: string, promise: Promise<AlbumData>): void {
    Logger.info('📥 Starting new fetch for album', {
      token: token.substring(0, 3) + '...',
      pendingFetches: this.pendingFetches.size
    });

    this.pendingFetches.set(token, promise);

    // Clean up when promise resolves or rejects
    promise.finally(() => {
      this.pendingFetches.delete(token);
      Logger.info('📤 Fetch completed, removed from pending', {
        token: token.substring(0, 3) + '...',
        remainingPending: this.pendingFetches.size
      });
    });
  }

  getCacheStats(): { keys: number; hits: number; misses: number; ksize: number; vsize: number; pendingFetches: number } {
    const stats = this.cache.getStats();
    return {
      ...stats,
      pendingFetches: this.pendingFetches.size
    };
  }

  flushAll(): void {
    this.cache.flushAll();
    this.pendingFetches.clear();
    Logger.info('All cache entries and pending fetches flushed');
  }
}

export default new CacheService();
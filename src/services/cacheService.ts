import NodeCache from 'node-cache';
import { AlbumData } from '../types';
import config from '../utils/config';
import Logger from '../utils/logger';

interface AlbumErrorState {
  error: string;
  errorCode?: number;
  timestamp: Date;
  canRetry: boolean;
}

class CacheService {
  private cache: NodeCache;
  private pendingFetches: Map<string, Promise<AlbumData>>;
  private errorStates: Map<string, AlbumErrorState>;

  constructor() {
    this.cache = new NodeCache({
      stdTTL: config.cacheTtlMinutes * 60,
      checkperiod: 60,
      useClones: false
    });
    this.pendingFetches = new Map();
    this.errorStates = new Map();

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

  getErrorState(token: string): AlbumErrorState | undefined {
    return this.errorStates.get(token);
  }

  setErrorState(token: string, error: string, errorCode?: number): void {
    // Always allow manual retry, but automatic retries are controlled elsewhere
    const canRetry = true;

    const errorState: AlbumErrorState = {
      error,
      timestamp: new Date(),
      canRetry
    };

    if (errorCode !== undefined) {
      errorState.errorCode = errorCode;
    }

    this.errorStates.set(token, errorState);

    Logger.error('🚨 Album error state set', {
      token: token.substring(0, 3) + '...',
      error,
      errorCode,
      canRetry,
      timestamp: errorState.timestamp.toISOString()
    });
  }

  clearErrorState(token: string): void {
    if (this.errorStates.has(token)) {
      this.errorStates.delete(token);
      Logger.info('🔄 Album error state cleared', {
        token: token.substring(0, 3) + '...'
      });
    }
  }

  getCacheStats(): { keys: number; hits: number; misses: number; ksize: number; vsize: number; pendingFetches: number; errorStates: number } {
    const stats = this.cache.getStats();
    return {
      ...stats,
      pendingFetches: this.pendingFetches.size,
      errorStates: this.errorStates.size
    };
  }

  flushAll(): void {
    this.cache.flushAll();
    this.pendingFetches.clear();
    this.errorStates.clear();
    Logger.info('All cache entries, pending fetches, and error states flushed');
  }
}

export default new CacheService();
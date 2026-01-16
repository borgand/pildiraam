import { getImages } from 'icloud-shared-album';
import { AlbumData, AlbumImage } from '../types';
import cacheService from './cacheService';
import Logger from '../utils/logger';
import { createError } from '../middleware/errorHandler';

/**
 * Simplified iCloud Service
 * Uses the icloud-shared-album library to handle all API interactions,
 * pagination, and 330 redirects. This service just orchestrates caching.
 */
class ICloudService {
  async getAlbumData(token: string, useCache: boolean = true): Promise<AlbumData> {
    const startTime = Date.now();
    const tokenShort = token.substring(0, 3) + '...';

    // Check memory cache first
    if (useCache) {
      const cachedData = cacheService.getAlbumData(token);
      if (cachedData) {
        const duration = Date.now() - startTime;
        Logger.info('✅ Album data served from memory cache', {
          token: tokenShort,
          photoCount: cachedData.photos.length,
          albumName: cachedData.metadata.streamName,
          duration: `${duration}ms`
        });
        return cachedData;
      }
    }

    // Check if there's already a fetch in progress
    const pendingFetch = cacheService.getPendingFetch(token);
    if (pendingFetch) {
      Logger.info('🔄 Joining existing fetch in progress', {
        token: tokenShort
      });
      return await pendingFetch;
    }

    // Fetch from iCloud (library handles 330 redirects, pagination, etc)
    const fetchPromise = this.fetchFromiCloud(token, tokenShort, startTime);
    cacheService.setPendingFetch(token, fetchPromise);

    return await fetchPromise;
  }

  private async fetchFromiCloud(token: string, tokenShort: string, startTime: number): Promise<AlbumData> {
    try {
      Logger.info('🚀 Fetching album from iCloud', {
        token: tokenShort,
        library: 'icloud-shared-album'
      });

      const fetchStartTime = Date.now();

      // Use icloud-shared-album library - it handles:
      // - HTTP 330 redirects and regional endpoints
      // - Pagination (all pages)
      // - Photo metadata and URL fetching
      const libraryData = await getImages(token);
      const fetchDuration = Date.now() - fetchStartTime;

      if (!libraryData || !libraryData.photos || libraryData.photos.length === 0) {
        throw createError('No photos found in album', 404);
      }

      Logger.info('✅ Successfully fetched album from iCloud', {
        token: tokenShort,
        photoCount: libraryData.photos.length,
        albumName: libraryData.metadata.streamName,
        fetchDuration: `${fetchDuration}ms`
      });

      // Transform library data to our AlbumData format
      const albumData: AlbumData = {
        metadata: libraryData.metadata,
        photos: libraryData.photos.map((photo: any) => {
          const image: AlbumImage = {
            id: photo.id,
            url: photo.url || '', // Library includes direct URLs
            derivatives: photo.derivatives || {},
            dateCreated: photo.dateCreated,
            caption: photo.caption,
            batchNotes: photo.batchComment || null
          };
          if (photo.batchDateCreated) {
            image.batchDateCreated = new Date(photo.batchDateCreated).toISOString();
          }
          return image;
        }),
        lastSynced: new Date()
      };

      // Cache in memory
      cacheService.setAlbumData(token, albumData);

      Logger.info('💾 Album cached successfully', {
        token: tokenShort,
        photoCount: albumData.photos.length
      });

      return albumData;
    } catch (error: any) {
      const totalDuration = Date.now() - startTime;
      const errorMessage = error.message || 'Unknown error';

      Logger.error('❌ Failed to fetch album from iCloud', {
        token: tokenShort,
        error: errorMessage,
        errorType: error.constructor.name,
        totalDuration: `${totalDuration}ms`
      });

      // Check if we have stale cached data to fall back to
      const cachedData = cacheService.getAlbumData(token);
      if (cachedData && cachedData.photos.length > 0) {
        Logger.warn('✅ Returning stale cached data due to error', {
          token: tokenShort,
          cachedPhotoCount: cachedData.photos.length,
          error: errorMessage
        });
        return cachedData;
      }

      // Set error state
      cacheService.setErrorState(token, errorMessage);

      throw createError('Failed to fetch album from iCloud', 503);
    }
  }

  /**
   * Get best quality image URL for downloading
   * Library data already includes direct CDN URLs
   */
  getBestImageUrl(image: AlbumImage): string {
    // Library provides direct URLs, use them
    if (image.url) {
      return image.url;
    }

    // Fallback: try to get from derivatives
    if (image.derivatives && Object.keys(image.derivatives).length > 0) {
      const heights = Object.keys(image.derivatives)
        .map(h => parseInt(h, 10))
        .filter(h => !isNaN(h))
        .sort((a, b) => b - a);

      if (heights.length > 0) {
        const largestHeight = heights[0];
        if (largestHeight !== undefined) {
          return image.derivatives[largestHeight.toString()]?.url || '';
        }
      }
    }

    return '';
  }

  /**
   * Randomize images deterministically
   */
  randomizeImages(images: AlbumImage[]): AlbumImage[] {
    // Filter out any images with undefined/null ids (defensive check)
    const validImages = images.filter(img => img && img.id);
    return [...validImages].sort((a, b) => a.id.localeCompare(b.id));
  }
}

export default new ICloudService();

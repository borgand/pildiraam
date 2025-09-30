import getSharedAlbum from 'icloud-shared-album';
import { AlbumData, AlbumImage } from '../types';
import cacheService from './cacheService';
import Logger from '../utils/logger';
import { createError } from '../middleware/errorHandler';

class ICloudService {
  async getAlbumData(token: string, useCache: boolean = true): Promise<AlbumData> {
    const startTime = Date.now();
    const tokenShort = token.substring(0, 3) + '...';

    if (useCache) {
      const cachedData = cacheService.getAlbumData(token);
      if (cachedData) {
        const duration = Date.now() - startTime;
        Logger.info('Album data served from cache', {
          token: tokenShort,
          photoCount: cachedData.photos.length,
          albumName: cachedData.metadata.streamName,
          duration: `${duration}ms`,
          cached: true
        });
        return cachedData;
      }
    }

    // Check if there's already a fetch in progress for this token
    const pendingFetch = cacheService.getPendingFetch(token);
    if (pendingFetch) {
      Logger.info('🔄 Joining existing fetch in progress', {
        token: tokenShort,
        waitingFor: 'pending_fetch'
      });
      return await pendingFetch;
    }

    // Create and register the fetch promise
    const fetchPromise = this.performICloudFetch(token, tokenShort, startTime);
    cacheService.setPendingFetch(token, fetchPromise);

    return await fetchPromise;
  }

  private async performICloudFetch(token: string, tokenShort: string, startTime: number): Promise<AlbumData> {
    try {
      Logger.info('🚀 Starting iCloud album fetch', {
        token: tokenShort,
        startTime: new Date().toISOString()
      });

      const fetchStartTime = Date.now();
      const albumData = await getSharedAlbum(token);
      const fetchDuration = Date.now() - fetchStartTime;

      Logger.info('📡 iCloud API response received', {
        token: tokenShort,
        fetchDuration: `${fetchDuration}ms`,
        hasPhotos: !!(albumData && albumData.photos),
        photoCount: albumData?.photos?.length || 0,
        albumMetadata: {
          streamName: (albumData as any)?.streamName || 'Unknown',
          userFirstName: (albumData as any)?.userFirstName || '',
          userLastName: (albumData as any)?.userLastName || '',
          streamCtag: (albumData as any)?.streamCtag || ''
        },
        // Debug: Log available fields to understand data structure
        samplePhotoFields: albumData?.photos?.[0] ? Object.keys(albumData.photos[0]) : [],
        albumDataFields: Object.keys(albumData || {})
      });

      if (!albumData || !albumData.photos || albumData.photos.length === 0) {
        const totalDuration = Date.now() - startTime;
        Logger.warn('❌ No photos found in album', {
          token: tokenShort,
          totalDuration: `${totalDuration}ms`,
          albumData: !!albumData,
          photosArray: !!albumData?.photos,
          photosLength: albumData?.photos?.length || 0
        });
        throw createError('No photos found in album', 404);
      }

      const processingStartTime = Date.now();
      Logger.info('🔄 Processing album data', {
        token: tokenShort,
        photoCount: albumData.photos.length,
        albumSize: this.estimateAlbumSize(albumData.photos.length)
      });

      const processedData: AlbumData = {
        metadata: {
          streamName: (albumData as any).streamName || 'Untitled Album',
          userFirstName: (albumData as any).userFirstName || '',
          userLastName: (albumData as any).userLastName || '',
          streamCtag: (albumData as any).streamCtag || '',
          itemsReturned: albumData.photos.length
        },
        photos: albumData.photos.map((photo: any, index: number): AlbumImage => {
          // Log progress for very large albums
          if (albumData.photos.length > 1000 && index % 500 === 0) {
            Logger.info('📸 Processing photos progress', {
              token: tokenShort,
              processed: index,
              total: albumData.photos.length,
              progress: `${Math.round((index / albumData.photos.length) * 100)}%`
            });
          }

          return {
            id: photo.photoGuid || photo.id || Math.random().toString(36),
            url: photo.url || '',
            derivatives: photo.derivatives || {},
            dateCreated: photo.dateCreated,
            caption: photo.caption,
            batchNotes: photo.batchNotes || photo.batchComment || photo.notes || photo.comment || null
          };
        }),
        lastSynced: new Date()
      };

      const processingDuration = Date.now() - processingStartTime;
      const totalDuration = Date.now() - startTime;

      Logger.info('✅ Successfully fetched and processed album from iCloud', {
        token: tokenShort,
        photoCount: processedData.photos.length,
        albumName: processedData.metadata.streamName,
        timing: {
          icloudFetch: `${fetchDuration}ms`,
          dataProcessing: `${processingDuration}ms`,
          totalDuration: `${totalDuration}ms`
        },
        performance: {
          albumSize: this.estimateAlbumSize(processedData.photos.length),
          photosPerSecond: Math.round(processedData.photos.length / (totalDuration / 1000)),
          cacheWarming: 'starting'
        }
      });

      cacheService.setAlbumData(token, processedData);

      Logger.info('💾 Album cached successfully', {
        token: tokenShort,
        photoCount: processedData.photos.length,
        cacheSize: this.estimateCacheSize(processedData)
      });

      return processedData;

    } catch (error: any) {
      const totalDuration = Date.now() - startTime;
      const errorCode = error.status || error.statusCode;

      Logger.error('❌ Failed to fetch album from iCloud', {
        token: tokenShort,
        error: error.message,
        errorType: error.constructor.name,
        statusCode: errorCode,
        totalDuration: `${totalDuration}ms`,
        timing: {
          failurePoint: 'icloud_api_call',
          timeToFailure: `${totalDuration}ms`
        }
      });

      // Set error state in cache
      cacheService.setErrorState(token, error.message, errorCode);

      const cachedData = cacheService.getAlbumData(token);
      if (cachedData) {
        Logger.warn('Returning stale cached data due to iCloud error', {
          token: token.substring(0, 3) + '...'
        });
        return cachedData;
      }

      if (error.message && error.message.includes('not found')) {
        throw createError('Album not found', 404);
      }

      // For rate limiting errors, provide more specific message
      if (errorCode === 509 || errorCode === 429) {
        throw createError('iCloud rate limit reached. Please try again later.', 503);
      }

      throw createError('Failed to fetch album data', 503);
    }
  }

  randomizeImages(images: AlbumImage[]): AlbumImage[] {
    return [...images].sort((a, b) => a.id.localeCompare(b.id));
  }

  shuffleImages(images: AlbumImage[]): AlbumImage[] {
    const shuffled = [...images];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = shuffled[i];
      if (shuffled[j] && temp) {
        shuffled[i] = shuffled[j];
        shuffled[j] = temp;
      }
    }
    return shuffled;
  }

  getBestImageUrl(image: AlbumImage, preferredHeight: number = 1080): string {
    if (!image.derivatives || Object.keys(image.derivatives).length === 0) {
      return image.url;
    }

    const heights = Object.keys(image.derivatives)
      .map(h => parseInt(h, 10))
      .filter(h => !isNaN(h))
      .sort((a, b) => Math.abs(a - preferredHeight) - Math.abs(b - preferredHeight));

    if (heights.length > 0) {
      const bestHeight = heights[0];
      if (bestHeight !== undefined) {
        return image.derivatives[bestHeight.toString()]?.url || image.url;
      }
    }

    return image.url;
  }

  private estimateAlbumSize(photoCount: number): string {
    if (photoCount < 10) return 'tiny';
    if (photoCount < 50) return 'small';
    if (photoCount < 200) return 'medium';
    if (photoCount < 500) return 'large';
    if (photoCount < 1000) return 'very large';
    if (photoCount < 2000) return 'huge';
    return 'massive';
  }

  private estimateCacheSize(albumData: AlbumData): string {
    // Rough estimate of memory usage
    const photosSize = albumData.photos.length * 0.5; // ~0.5KB per photo metadata
    const metadataSize = 0.1; // ~0.1KB for metadata
    const totalKB = photosSize + metadataSize;

    if (totalKB < 1) return `${Math.round(totalKB * 1000)}B`;
    if (totalKB < 1024) return `${Math.round(totalKB)}KB`;
    return `${Math.round(totalKB / 1024)}MB`;
  }
}

export default new ICloudService();
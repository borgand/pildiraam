import axios from 'axios';
import chunk = require('lodash.chunk');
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

  /**
   * Get base URL for iCloud shared album API
   */
  private getBaseUrl(token: string): string {
    return `https://p01-sharedstreams.icloud.com/${token}/sharedstreams/`;
  }

  /**
   * Common headers for iCloud API requests
   */
  private getiCloudHeaders() {
    return {
      'Origin': 'https://www.icloud.com',
      'Accept-Language': 'en-US,en;q=0.8',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_12_4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/56.0.2924.87 Safari/537.36',
      'Content-Type': 'text/plain',
      'Accept': '*/*',
      'Referer': 'https://www.icloud.com/sharedalbum/',
      'Connection': 'keep-alive',
    };
  }

  /**
   * Fetch a single page from iCloud with the given streamCtag
   */
  private async fetchiCloudPage(baseUrl: string, streamCtag: string | null): Promise<any> {
    try {
      const url = baseUrl + 'webstream';
      const response = await axios.post(url, { streamCtag }, { headers: this.getiCloudHeaders() });
      return response.data;
    } catch (error: any) {
      // Enrich error with more context
      if (error.response) {
        error.statusCode = error.response.status;
      }
      throw error;
    }
  }

  /**
   * Fetch image URLs from iCloud for a batch of photo GUIDs
   */
  private async fetchImageUrls(baseUrl: string, photoGuids: string[]): Promise<Record<string, string>> {
    try {
      const url = baseUrl + 'webasseturls';
      const response = await axios.post(
        url,
        { photoGuids },
        { headers: this.getiCloudHeaders() }
      );

      const items: Record<string, string> = {};
      for (const itemId in response.data.items) {
        const item = response.data.items[itemId];
        items[itemId] = 'https://' + item.url_location + item.url_path;
      }

      return items;
    } catch (error: any) {
      // Enrich error with more context
      if (error.response) {
        error.statusCode = error.response.status;
      }
      throw error;
    }
  }

  /**
   * Fetch all photos from iCloud with pagination support.
   * The icloud-shared-album library doesn't handle pagination, so we do it manually.
   */
  private async fetchAllPagesFromiCloud(token: string, tokenShort: string): Promise<any> {
    const baseUrl = this.getBaseUrl(token);
    let allPhotos: any[] = [];
    let currentStreamCtag: string | null = null;
    let metadata: any = null;
    let pageNumber = 1;

    // iCloud paginates large albums - keep fetching until we have all photos
    while (true) {
      Logger.info(`📄 Fetching iCloud page ${pageNumber}`, {
        token: tokenShort,
        currentPhotoCount: allPhotos.length,
        streamCtag: currentStreamCtag ? currentStreamCtag.substring(0, 10) + '...' : 'null'
      });

      const pageStartTime = Date.now();
      const pageData = await this.fetchiCloudPage(baseUrl, currentStreamCtag);
      const pageDuration = Date.now() - pageStartTime;

      // Store metadata from first page
      if (!metadata) {
        metadata = {
          streamName: pageData.streamName,
          userFirstName: pageData.userFirstName,
          userLastName: pageData.userLastName,
          streamCtag: pageData.streamCtag,
          itemsReturned: pageData.itemsReturned,
          locations: pageData.locations
        };
      }

      const pagePhotos = pageData.photos || [];
      allPhotos = allPhotos.concat(pagePhotos);

      Logger.info(`✅ Page ${pageNumber} fetched`, {
        token: tokenShort,
        pagePhotos: pagePhotos.length,
        totalSoFar: allPhotos.length,
        pageDuration: `${pageDuration}ms`,
        newStreamCtag: pageData.streamCtag?.substring(0, 10) + '...',
        itemsReturned: pageData.itemsReturned
      });

      // Check if there are more pages
      // If the streamCtag hasn't changed, we've reached the end
      const newStreamCtag = pageData.streamCtag;
      if (!newStreamCtag || newStreamCtag === currentStreamCtag) {
        Logger.info(`🏁 Pagination complete - streamCtag unchanged`, {
          token: tokenShort,
          totalPages: pageNumber,
          totalPhotos: allPhotos.length
        });
        break;
      }

      // Check if we got no photos (end of pagination)
      if (pagePhotos.length === 0) {
        Logger.info(`🏁 Pagination complete - empty page`, {
          token: tokenShort,
          totalPages: pageNumber,
          totalPhotos: allPhotos.length
        });
        break;
      }

      currentStreamCtag = newStreamCtag;
      pageNumber++;

      // Safety limit to prevent infinite loops
      if (pageNumber > 100) {
        Logger.error('⚠️ Pagination safety limit reached (100 pages)', {
          token: tokenShort,
          photoCount: allPhotos.length
        });
        break;
      }

      // Small delay between pages to be nice to iCloud servers
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    // Now fetch URLs for all photos (in batches of 25 as iCloud library does)
    Logger.info(`🔗 Fetching image URLs for ${allPhotos.length} photos`, {
      token: tokenShort
    });

    const photoGuids = allPhotos.map(p => p.photoGuid);
    const photoGuidChunks = chunk(photoGuids, 25);
    let allUrls: Record<string, string> = {};

    for (let i = 0; i < photoGuidChunks.length; i++) {
      const chunkGuids = photoGuidChunks[i];
      if (!chunkGuids) continue;

      Logger.debug(`Fetching URLs for batch ${i + 1}/${photoGuidChunks.length}`, {
        token: tokenShort,
        batchSize: chunkGuids.length
      });

      const urls = await this.fetchImageUrls(baseUrl, chunkGuids);
      allUrls = { ...allUrls, ...urls };

      // Small delay between URL fetches
      if (i < photoGuidChunks.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    }

    Logger.info(`✅ Fetched URLs for ${Object.keys(allUrls).length} photos`, {
      token: tokenShort
    });

    return {
      metadata,
      photos: allPhotos,
      urls: allUrls
    };
  }

  private async performICloudFetch(token: string, tokenShort: string, startTime: number): Promise<AlbumData> {
    try {
      Logger.info('🚀 Starting iCloud album fetch (with pagination)', {
        token: tokenShort,
        startTime: new Date().toISOString()
      });

      const fetchStartTime = Date.now();

      // Fetch ALL pages (with pagination)
      const albumData = await this.fetchAllPagesFromiCloud(token, tokenShort);
      const fetchDuration = Date.now() - fetchStartTime;

      Logger.info('📡 iCloud API paginated fetch complete', {
        token: tokenShort,
        fetchDuration: `${fetchDuration}ms`,
        hasPhotos: !!(albumData && albumData.photos),
        photoCount: albumData?.photos?.length || 0,
        albumMetadata: albumData?.metadata || {}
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
          streamName: albumData.metadata.streamName || 'Untitled Album',
          userFirstName: albumData.metadata.userFirstName || '',
          userLastName: albumData.metadata.userLastName || '',
          streamCtag: albumData.metadata.streamCtag || '',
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

          // Raw iCloud API returns derivatives as an array, need to convert to object
          const derivativesObj: any = {};
          if (Array.isArray(photo.derivatives)) {
            photo.derivatives.forEach((deriv: any) => {
              if (deriv.height) {
                derivativesObj[deriv.height.toString()] = {
                  checksum: deriv.checksum || '',
                  fileSize: deriv.fileSize || 0,
                  width: deriv.width || 0,
                  height: deriv.height || 0,
                  url: deriv.url || ''
                };
              }
            });
          }

          // Get the main URL from the URLs mapping
          const mainUrl = albumData.urls?.[photo.photoGuid] || '';

          return {
            id: photo.photoGuid || photo.id || Math.random().toString(36),
            url: mainUrl,
            derivatives: derivativesObj,
            dateCreated: photo.dateCreated,
            caption: photo.caption,
            batchNotes: photo.batchComment || photo.notes || photo.comment || null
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
      const errorCode = error.status || error.statusCode || error.response?.status;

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

      // ALWAYS check for cached data first - prefer serving stale data over errors
      const cachedData = cacheService.getAlbumData(token);
      if (cachedData) {
        Logger.warn('✅ Returning stale cached data due to iCloud error (graceful degradation)', {
          token: token.substring(0, 3) + '...',
          cachedPhotoCount: cachedData.photos.length,
          errorCode,
          errorMessage: error.message
        });
        return cachedData;
      }

      // Only throw errors if we have NO cached data to fall back on
      Logger.error('❌ No cached data available, must throw error', {
        token: tokenShort,
        errorCode,
        errorMessage: error.message
      });

      if (error.message && error.message.includes('not found')) {
        throw createError('Album not found', 404);
      }

      // For rate limiting errors, provide more specific message
      if (errorCode === 509 || errorCode === 429) {
        throw createError('iCloud rate limit reached. Please try again later.', 503);
      }

      // Status code 330 is an iCloud-specific error (possibly region/redirect issue)
      if (errorCode === 330) {
        throw createError('iCloud service temporarily unavailable. Please try again later.', 503);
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

  getBestImageUrl(image: AlbumImage): string {
    if (!image.derivatives || Object.keys(image.derivatives).length === 0) {
      return image.url;
    }

    // Always pick the LARGEST variant for best quality
    const heights = Object.keys(image.derivatives)
      .map(h => parseInt(h, 10))
      .filter(h => !isNaN(h))
      .sort((a, b) => b - a); // Sort descending - largest first

    if (heights.length > 0) {
      const largestHeight = heights[0];
      if (largestHeight !== undefined) {
        return image.derivatives[largestHeight.toString()]?.url || image.url;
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
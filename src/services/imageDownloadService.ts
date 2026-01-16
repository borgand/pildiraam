import axios from 'axios';
import { AlbumImage } from '../types';
import imageCacheService from './imageCacheService';
import icloudService from './icloudService';
import Logger from '../utils/logger';

/**
 * Simplified Image Download Service
 * Downloads images from URLs provided by icloud-shared-album library
 * and caches them to disk with a minimum size threshold.
 */
class ImageDownloadService {
  private activeDownloads: Map<string, Promise<void>> = new Map();

  /**
   * Download all images for an album and cache them to disk
   */
  async downloadAlbumImages(albumToken: string, photos: AlbumImage[]): Promise<void> {
    const queueKey = `album:${albumToken}`;

    // Skip if download already in progress
    if (this.activeDownloads.has(queueKey)) {
      Logger.info('⏭️ Download already in progress, skipping', {
        token: albumToken.substring(0, 3) + '...'
      });
      return this.activeDownloads.get(queueKey);
    }

    // Start download
    const downloadPromise = this.performDownload(albumToken, photos);
    this.activeDownloads.set(queueKey, downloadPromise);

    // Clean up after completion
    downloadPromise.finally(() => {
      this.activeDownloads.delete(queueKey);
    });

    return downloadPromise;
  }

  private async performDownload(albumToken: string, photos: AlbumImage[]): Promise<void> {
    const startTime = Date.now();
    let downloadedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    Logger.info('📥 Starting image downloads', {
      token: albumToken.substring(0, 3) + '...',
      totalImages: photos.length
    });

    // Download in batches
    const batchSize = 10;
    for (let i = 0; i < photos.length; i += batchSize) {
      const batch = photos.slice(i, Math.min(i + batchSize, photos.length));

      const results = await Promise.allSettled(
        batch.map(photo => this.downloadImage(albumToken, photo))
      );

      results.forEach((result) => {
        if (result.status === 'fulfilled') {
          if (result.value === 'downloaded') {
            downloadedCount++;
          } else if (result.value === 'skipped') {
            skippedCount++;
          }
        } else {
          failedCount++;
        }
      });

      // Log progress
      const processedCount = Math.min(i + batch.length, photos.length);
      if (processedCount % 50 === 0 || processedCount === photos.length) {
        Logger.info('📊 Download progress', {
          token: albumToken.substring(0, 3) + '...',
          progress: `${processedCount}/${photos.length}`,
          downloaded: downloadedCount,
          skipped: skippedCount,
          failed: failedCount
        });
      }

      // Small delay between batches
      if (i + batchSize < photos.length) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    const duration = Date.now() - startTime;

    Logger.info('✅ Download completed', {
      token: albumToken.substring(0, 3) + '...',
      totalImages: photos.length,
      downloaded: downloadedCount,
      skipped: skippedCount,
      failed: failedCount,
      duration: `${duration}ms`,
      avgTime: `${Math.round(duration / photos.length)}ms/image`
    });
  }

  private async downloadImage(albumToken: string, photo: AlbumImage): Promise<'downloaded' | 'skipped'> {
    try {
      // Use getBestImageUrl to extract URL from derivatives if direct URL is empty
      const imageUrl = icloudService.getBestImageUrl(photo);

      if (!imageUrl) {
        Logger.warn('⚠️ No URL for photo (checked url and derivatives)', {
          token: albumToken.substring(0, 3) + '...',
          photoId: photo.id,
          hasDerivatives: !!photo.derivatives && Object.keys(photo.derivatives).length > 0
        });
        return 'skipped';
      }

      // Check if already cached
      const isCached = await imageCacheService.isCached(imageUrl, albumToken);
      if (isCached) {
        return 'skipped';
      }

      // Download with timeout
      const response = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
        }
      });

      if (response.status !== 200) {
        Logger.warn('⚠️ Failed to download image', {
          token: albumToken.substring(0, 3) + '...',
          photoId: photo.id,
          status: response.status
        });
        return 'skipped';
      }

      const imageBuffer = Buffer.from(response.data);
      const sizeKB = Math.round(imageBuffer.length / 1024);

      // Cache to disk
      await imageCacheService.cacheImage(imageUrl, albumToken, imageBuffer, photo.id);

      Logger.debug('💾 Image cached', {
        token: albumToken.substring(0, 3) + '...',
        photoId: photo.id,
        sizeKB
      });

      return 'downloaded';
    } catch (error: any) {
      Logger.warn('⚠️ Error downloading image', {
        token: albumToken.substring(0, 3) + '...',
        photoId: photo.id,
        error: error.message
      });
      throw error;
    }
  }

  isDownloadInProgress(albumToken: string): boolean {
    return this.activeDownloads.has(`album:${albumToken}`);
  }

  getDownloadStats(): { activeDownloads: number } {
    return {
      activeDownloads: this.activeDownloads.size
    };
  }
}

export default new ImageDownloadService();

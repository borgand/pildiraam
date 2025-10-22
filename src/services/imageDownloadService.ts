import axios from 'axios';
import { AlbumData, AlbumImage } from '../types';
import imageCacheService from './imageCacheService';
import icloudService from './icloudService';
import Logger from '../utils/logger';

class ImageDownloadService {
  private activeDownloads: Map<string, Promise<void>> = new Map();
  private downloadQueue: Map<string, { albumToken: string; albumData: AlbumData }> = new Map();

  /**
   * Download all images for an album from iCloud and cache them to disk
   * This runs in the background and doesn't block the response
   */
  async downloadAlbumImages(albumToken: string, albumData: AlbumData): Promise<void> {
    const queueKey = `album:${albumToken}`;

    // Check if download is already in progress for this album
    if (this.activeDownloads.has(queueKey)) {
      Logger.info('⏭️ Download already in progress for album, skipping', {
        token: albumToken.substring(0, 3) + '...'
      });
      return this.activeDownloads.get(queueKey);
    }

    // Start the download process
    const downloadPromise = this.performAlbumDownload(albumToken, albumData);
    this.activeDownloads.set(queueKey, downloadPromise);

    // Clean up after completion
    downloadPromise.finally(() => {
      this.activeDownloads.delete(queueKey);
    });

    return downloadPromise;
  }

  private async performAlbumDownload(albumToken: string, albumData: AlbumData): Promise<void> {
    const startTime = Date.now();
    const totalImages = albumData.photos.length;
    let downloadedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    Logger.info('📥 Starting background image download', {
      token: albumToken.substring(0, 3) + '...',
      totalImages,
      albumName: albumData.metadata.streamName
    });

    // Download images in batches to avoid overwhelming the server
    const batchSize = 10;
    for (let i = 0; i < totalImages; i += batchSize) {
      const batch = albumData.photos.slice(i, Math.min(i + batchSize, totalImages));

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

      // Log progress every batch
      if ((i + batchSize) % 50 === 0 || i + batchSize >= totalImages) {
        Logger.info('📊 Download progress', {
          token: albumToken.substring(0, 3) + '...',
          progress: `${Math.round((i + batch.length) / totalImages * 100)}%`,
          downloaded: downloadedCount,
          skipped: skippedCount,
          failed: failedCount,
          total: totalImages
        });
      }

      // Small delay between batches to avoid rate limiting
      if (i + batchSize < totalImages) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    const duration = Date.now() - startTime;

    Logger.info('✅ Background image download completed', {
      token: albumToken.substring(0, 3) + '...',
      totalImages,
      downloaded: downloadedCount,
      skipped: skippedCount,
      failed: failedCount,
      duration: `${duration}ms`,
      avgTimePerImage: `${Math.round(duration / totalImages)}ms`
    });
  }

  private async downloadImage(albumToken: string, photo: AlbumImage): Promise<'downloaded' | 'skipped'> {
    try {
      // Get the best quality image URL
      const imageUrl = icloudService.getBestImageUrl(photo);

      if (!imageUrl) {
        Logger.warn('⚠️ No image URL available', {
          token: albumToken.substring(0, 3) + '...',
          photoId: photo.id
        });
        return 'skipped';
      }

      // Check if already cached
      const isCached = await imageCacheService.isCached(imageUrl, albumToken);
      if (isCached) {
        Logger.debug('⏭️ Image already cached, skipping', {
          token: albumToken.substring(0, 3) + '...',
          photoId: photo.id
        });
        return 'skipped';
      }

      // Download image from iCloud CDN
      const response = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 30000, // 30 second timeout per image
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

      // Cache the image to disk
      await imageCacheService.cacheImage(imageUrl, albumToken, imageBuffer, photo.id);

      Logger.debug('💾 Image downloaded and cached', {
        token: albumToken.substring(0, 3) + '...',
        photoId: photo.id,
        sizeKB: Math.round(imageBuffer.length / 1024)
      });

      return 'downloaded';
    } catch (error: any) {
      Logger.warn('⚠️ Failed to download image', {
        token: albumToken.substring(0, 3) + '...',
        photoId: photo.id,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Check if download is in progress for an album
   */
  isDownloadInProgress(albumToken: string): boolean {
    return this.activeDownloads.has(`album:${albumToken}`);
  }

  /**
   * Get the status of active downloads
   */
  getDownloadStats(): { activeDownloads: number; queuedDownloads: number } {
    return {
      activeDownloads: this.activeDownloads.size,
      queuedDownloads: this.downloadQueue.size
    };
  }
}

export default new ImageDownloadService();

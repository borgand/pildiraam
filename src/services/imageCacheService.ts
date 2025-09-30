import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { promises as fsPromises } from 'fs';
import config from '../utils/config';
import Logger from '../utils/logger';

interface CacheStats {
  totalFiles: number;
  totalSizeBytes: number;
  totalSizeGB: number;
}

class ImageCacheService {
  private cacheDirectory: string;
  private maxSizeGB: number;
  private initialLoadCount: number;

  constructor() {
    this.cacheDirectory = config.imageCache.directory;
    this.maxSizeGB = config.imageCache.maxSizeGB;
    this.initialLoadCount = config.imageCache.initialLoadCount;
    this.ensureCacheDirectory();
  }

  private ensureCacheDirectory(): void {
    try {
      if (!fs.existsSync(this.cacheDirectory)) {
        fs.mkdirSync(this.cacheDirectory, { recursive: true });
        Logger.info('📁 Created image cache directory', {
          directory: this.cacheDirectory,
          maxSizeGB: this.maxSizeGB
        });
      }
    } catch (error: any) {
      Logger.error('❌ Failed to create cache directory', {
        directory: this.cacheDirectory,
        error: error.message
      });
    }
  }

  generateCacheKey(url: string): string {
    return crypto.createHash('sha256').update(url).digest('hex') + '.jpg';
  }

  getCachePath(url: string): string {
    const filename = this.generateCacheKey(url);
    return path.join(this.cacheDirectory, filename);
  }

  async isCached(url: string): Promise<boolean> {
    const cachePath = this.getCachePath(url);
    try {
      await fsPromises.access(cachePath);
      return true;
    } catch {
      return false;
    }
  }

  async getCachedImage(url: string): Promise<Buffer | null> {
    const cachePath = this.getCachePath(url);
    try {
      const buffer = await fsPromises.readFile(cachePath);
      Logger.debug('📖 Served image from cache', {
        url: url.substring(0, 50) + '...',
        cachePath: path.basename(cachePath),
        sizeKB: Math.round(buffer.length / 1024)
      });
      return buffer;
    } catch (error: any) {
      Logger.warn('⚠️ Failed to read cached image', {
        url: url.substring(0, 50) + '...',
        cachePath,
        error: error.message
      });
      return null;
    }
  }

  async cacheImage(url: string, imageBuffer: Buffer): Promise<boolean> {
    const cachePath = this.getCachePath(url);

    try {
      // Check cache size before adding new image
      const stats = await this.getCacheStats();
      const newImageSizeGB = imageBuffer.length / (1024 * 1024 * 1024);

      if (stats.totalSizeGB + newImageSizeGB > this.maxSizeGB) {
        Logger.warn('🗂️ Cache size limit reached, cleaning up old files', {
          currentSizeGB: Math.round(stats.totalSizeGB * 100) / 100,
          maxSizeGB: this.maxSizeGB,
          newImageSizeGB: Math.round(newImageSizeGB * 1000) / 1000
        });
        await this.cleanupOldFiles();
      }

      await fsPromises.writeFile(cachePath, imageBuffer);
      Logger.info('💾 Cached image successfully', {
        url: url.substring(0, 50) + '...',
        cachePath: path.basename(cachePath),
        sizeKB: Math.round(imageBuffer.length / 1024)
      });
      return true;
    } catch (error: any) {
      Logger.error('❌ Failed to cache image', {
        url: url.substring(0, 50) + '...',
        cachePath,
        error: error.message
      });
      return false;
    }
  }

  async getCacheStats(): Promise<CacheStats> {
    try {
      const files = await fsPromises.readdir(this.cacheDirectory);
      let totalSizeBytes = 0;
      let totalFiles = 0;

      for (const file of files) {
        if (file.endsWith('.jpg')) {
          const filePath = path.join(this.cacheDirectory, file);
          try {
            const stats = await fsPromises.stat(filePath);
            totalSizeBytes += stats.size;
            totalFiles++;
          } catch {
            // Skip files that can't be accessed
          }
        }
      }

      return {
        totalFiles,
        totalSizeBytes,
        totalSizeGB: totalSizeBytes / (1024 * 1024 * 1024)
      };
    } catch (error: any) {
      Logger.error('❌ Failed to get cache stats', {
        directory: this.cacheDirectory,
        error: error.message
      });
      return { totalFiles: 0, totalSizeBytes: 0, totalSizeGB: 0 };
    }
  }

  async getRandomCachedImages(count: number): Promise<string[]> {
    try {
      const files = await fsPromises.readdir(this.cacheDirectory);
      const imageFiles = files.filter(file => file.endsWith('.jpg'));

      if (imageFiles.length === 0) {
        return [];
      }

      // Shuffle and take random subset
      const shuffled = [...imageFiles].sort(() => Math.random() - 0.5);
      const selected = shuffled.slice(0, Math.min(count, imageFiles.length));

      Logger.info('🎲 Selected random cached images for fast loading', {
        requestedCount: count,
        availableCount: imageFiles.length,
        selectedCount: selected.length
      });

      return selected.map(filename => path.join(this.cacheDirectory, filename));
    } catch (error: any) {
      Logger.error('❌ Failed to get random cached images', {
        directory: this.cacheDirectory,
        error: error.message
      });
      return [];
    }
  }

  private async cleanupOldFiles(): Promise<void> {
    try {
      const files = await fsPromises.readdir(this.cacheDirectory);
      const imageFiles = [];

      // Get file stats for all cached images
      for (const file of files) {
        if (file.endsWith('.jpg')) {
          const filePath = path.join(this.cacheDirectory, file);
          try {
            const stats = await fsPromises.stat(filePath);
            imageFiles.push({
              path: filePath,
              filename: file,
              mtime: stats.mtime,
              size: stats.size
            });
          } catch {
            // Skip files that can't be accessed
          }
        }
      }

      // Sort by modification time (oldest first)
      imageFiles.sort((a, b) => a.mtime.getTime() - b.mtime.getTime());

      // Remove oldest 25% of files
      const filesToRemove = Math.ceil(imageFiles.length * 0.25);
      let removedSize = 0;

      for (let i = 0; i < filesToRemove && i < imageFiles.length; i++) {
        try {
          await fsPromises.unlink(imageFiles[i].path);
          removedSize += imageFiles[i].size;
          Logger.debug('🗑️ Removed old cached image', {
            filename: imageFiles[i].filename,
            sizeKB: Math.round(imageFiles[i].size / 1024)
          });
        } catch (error: any) {
          Logger.warn('⚠️ Failed to remove old cached image', {
            filename: imageFiles[i].filename,
            error: error.message
          });
        }
      }

      Logger.info('🧹 Cache cleanup completed', {
        filesRemoved: filesToRemove,
        spaceFreeGB: Math.round((removedSize / (1024 * 1024 * 1024)) * 100) / 100,
        remainingFiles: imageFiles.length - filesToRemove
      });
    } catch (error: any) {
      Logger.error('❌ Cache cleanup failed', {
        directory: this.cacheDirectory,
        error: error.message
      });
    }
  }

  async isEnabled(): Promise<boolean> {
    return config.imageCache.enabled;
  }
}

export default new ImageCacheService();
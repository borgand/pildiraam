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

  constructor() {
    this.cacheDirectory = config.imageCache.directory;
    this.maxSizeGB = config.imageCache.maxSizeGB;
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

  private getAlbumHash(albumToken: string): string {
    return crypto.createHash('sha256').update(albumToken).digest('hex').substring(0, 16);
  }

  private getAlbumCacheDirectory(albumToken: string): string {
    const albumHash = this.getAlbumHash(albumToken);
    return path.join(this.cacheDirectory, albumHash);
  }

  private ensureAlbumCacheDirectory(albumToken: string): void {
    const albumDir = this.getAlbumCacheDirectory(albumToken);
    try {
      if (!fs.existsSync(albumDir)) {
        fs.mkdirSync(albumDir, { recursive: true });
        Logger.debug('📁 Created album cache directory', {
          albumToken: albumToken.substring(0, 3) + '...',
          albumHash: this.getAlbumHash(albumToken),
          directory: albumDir
        });
      }
    } catch (error: any) {
      Logger.error('❌ Failed to create album cache directory', {
        albumToken: albumToken.substring(0, 3) + '...',
        directory: albumDir,
        error: error.message
      });
    }
  }

  generateCacheKey(url: string): string {
    return crypto.createHash('sha256').update(url).digest('hex') + '.jpg';
  }

  getCachePath(url: string, albumToken: string): string {
    const filename = this.generateCacheKey(url);
    const albumDir = this.getAlbumCacheDirectory(albumToken);
    return path.join(albumDir, filename);
  }

  async isCached(url: string, albumToken: string): Promise<boolean> {
    const cachePath = this.getCachePath(url, albumToken);
    try {
      await fsPromises.access(cachePath);
      return true;
    } catch {
      return false;
    }
  }

  async getCachedImage(url: string, albumToken: string): Promise<Buffer | null> {
    const cachePath = this.getCachePath(url, albumToken);
    try {
      const buffer = await fsPromises.readFile(cachePath);
      Logger.debug('📖 Served image from cache', {
        albumToken: albumToken.substring(0, 3) + '...',
        url: url.substring(0, 50) + '...',
        cachePath: path.basename(cachePath),
        sizeKB: Math.round(buffer.length / 1024)
      });
      return buffer;
    } catch (error: any) {
      Logger.warn('⚠️ Failed to read cached image', {
        albumToken: albumToken.substring(0, 3) + '...',
        url: url.substring(0, 50) + '...',
        cachePath,
        error: error.message
      });
      return null;
    }
  }

  async cacheImage(url: string, albumToken: string, imageBuffer: Buffer, imageId: string): Promise<string | null> {
    this.ensureAlbumCacheDirectory(albumToken);
    const cachePath = this.getCachePath(url, albumToken);
    const cacheFilename = this.generateCacheKey(url);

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

      // Store mapping of imageId -> filename for quick lookup
      await this.saveCacheMapping(albumToken, imageId, cacheFilename, url);

      Logger.debug('💾 Cached image successfully', {
        albumToken: albumToken.substring(0, 3) + '...',
        imageId,
        cacheFilename,
        sizeKB: Math.round(imageBuffer.length / 1024)
      });
      return cacheFilename;
    } catch (error: any) {
      Logger.error('❌ Failed to cache image', {
        albumToken: albumToken.substring(0, 3) + '...',
        imageId,
        error: error.message
      });
      return null;
    }
  }

  private async saveCacheMapping(albumToken: string, imageId: string, cacheFilename: string, originalUrl: string): Promise<void> {
    try {
      const albumDir = this.getAlbumCacheDirectory(albumToken);
      const mappingPath = path.join(albumDir, 'cache-mapping.json');

      let mapping: Record<string, { filename: string; url: string }> = {};

      // Load existing mapping if it exists
      try {
        const data = await fsPromises.readFile(mappingPath, 'utf-8');
        mapping = JSON.parse(data);
      } catch {
        // No existing mapping, start fresh
      }

      // Add new mapping
      mapping[imageId] = { filename: cacheFilename, url: originalUrl };

      // Save updated mapping
      await fsPromises.writeFile(mappingPath, JSON.stringify(mapping, null, 2));
    } catch (error: any) {
      Logger.warn('⚠️ Failed to save cache mapping (non-blocking)', {
        albumToken: albumToken.substring(0, 3) + '...',
        imageId,
        error: error.message
      });
    }
  }

  async getCacheMapping(albumToken: string): Promise<Record<string, { filename: string; url: string }>> {
    try {
      const albumDir = this.getAlbumCacheDirectory(albumToken);
      const mappingPath = path.join(albumDir, 'cache-mapping.json');

      const data = await fsPromises.readFile(mappingPath, 'utf-8');
      return JSON.parse(data);
    } catch {
      return {};
    }
  }

  async getCacheStats(albumToken?: string): Promise<CacheStats> {
    try {
      let totalSizeBytes = 0;
      let totalFiles = 0;

      if (albumToken) {
        // Get stats for specific album
        const albumDir = this.getAlbumCacheDirectory(albumToken);
        if (!fs.existsSync(albumDir)) {
          return { totalFiles: 0, totalSizeBytes: 0, totalSizeGB: 0 };
        }

        const files = await fsPromises.readdir(albumDir);
        for (const file of files) {
          if (file.endsWith('.jpg')) {
            const filePath = path.join(albumDir, file);
            try {
              const stats = await fsPromises.stat(filePath);
              totalSizeBytes += stats.size;
              totalFiles++;
            } catch {
              // Skip files that can't be accessed
            }
          }
        }
      } else {
        // Get stats for all albums
        const albumDirs = await fsPromises.readdir(this.cacheDirectory);
        for (const albumDir of albumDirs) {
          const albumPath = path.join(this.cacheDirectory, albumDir);
          try {
            const stat = await fsPromises.stat(albumPath);
            if (stat.isDirectory()) {
              const files = await fsPromises.readdir(albumPath);
              for (const file of files) {
                if (file.endsWith('.jpg')) {
                  const filePath = path.join(albumPath, file);
                  try {
                    const stats = await fsPromises.stat(filePath);
                    totalSizeBytes += stats.size;
                    totalFiles++;
                  } catch {
                    // Skip files that can't be accessed
                  }
                }
              }
            }
          } catch {
            // Skip directories that can't be accessed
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
        albumToken: albumToken ? albumToken.substring(0, 3) + '...' : 'all',
        error: error.message
      });
      return { totalFiles: 0, totalSizeBytes: 0, totalSizeGB: 0 };
    }
  }

  async getRandomCachedImages(albumToken: string, count: number): Promise<string[]> {
    try {
      const albumDir = this.getAlbumCacheDirectory(albumToken);
      if (!fs.existsSync(albumDir)) {
        return [];
      }

      const files = await fsPromises.readdir(albumDir);
      const imageFiles = files.filter(file => file.endsWith('.jpg'));

      if (imageFiles.length === 0) {
        return [];
      }

      // Shuffle and take random subset
      const shuffled = [...imageFiles].sort(() => Math.random() - 0.5);
      const selected = shuffled.slice(0, Math.min(count, imageFiles.length));

      Logger.info('🎲 Selected random cached images for fast loading', {
        albumToken: albumToken.substring(0, 3) + '...',
        requestedCount: count,
        availableCount: imageFiles.length,
        selectedCount: selected.length
      });

      return selected.map(filename => path.join(albumDir, filename));
    } catch (error: any) {
      Logger.error('❌ Failed to get random cached images', {
        albumToken: albumToken.substring(0, 3) + '...',
        error: error.message
      });
      return [];
    }
  }

  async hasAlbumCache(albumToken: string): Promise<boolean> {
    const albumDir = this.getAlbumCacheDirectory(albumToken);
    if (!fs.existsSync(albumDir)) {
      return false;
    }
    const stats = await this.getCacheStats(albumToken);
    return stats.totalFiles > 0;
  }

  async getCachedImagesWithMetadata(albumToken: string, limit?: number): Promise<Array<{
    id: string;
    cacheFilename: string;
    originalUrl: string;
    cached: boolean;
    caption?: string;
    dateCreated?: string;
    batchDateCreated?: string;
    batchNotes?: string | null;
  }>> {
    try {
      const mapping = await this.getCacheMapping(albumToken);
      const metadata = await this.getCachedMetadata(albumToken);

      if (!metadata || !metadata.photos) {
        return [];
      }

      const cachedImages = metadata.photos
        .filter((photo: any) => mapping[photo.id])
        .map((photo: any) => {
          const mappingEntry = mapping[photo.id];
          if (!mappingEntry) return null;

          return {
            id: photo.id,
            cacheFilename: mappingEntry.filename,
            originalUrl: mappingEntry.url,
            cached: true,
            caption: photo.caption,
            dateCreated: photo.dateCreated,
            batchDateCreated: photo.batchDateCreated,
            batchNotes: photo.batchNotes
          };
        })
        .filter((img: any) => img !== null);

      if (limit && limit > 0) {
        return cachedImages.slice(0, limit);
      }

      return cachedImages;
    } catch (error: any) {
      Logger.warn('⚠️ Failed to get cached images with metadata', {
        albumToken: albumToken.substring(0, 3) + '...',
        error: error.message
      });
      return [];
    }
  }

  private async cleanupOldFiles(): Promise<void> {
    try {
      const albumDirs = await fsPromises.readdir(this.cacheDirectory);
      const imageFiles = [];

      // Get file stats for all cached images across all albums
      for (const albumDir of albumDirs) {
        const albumPath = path.join(this.cacheDirectory, albumDir);
        try {
          const stat = await fsPromises.stat(albumPath);
          if (stat.isDirectory()) {
            const files = await fsPromises.readdir(albumPath);
            for (const file of files) {
              if (file.endsWith('.jpg')) {
                const filePath = path.join(albumPath, file);
                try {
                  const stats = await fsPromises.stat(filePath);
                  imageFiles.push({
                    path: filePath,
                    filename: file,
                    albumDir,
                    mtime: stats.mtime,
                    size: stats.size
                  });
                } catch {
                  // Skip files that can't be accessed
                }
              }
            }
          }
        } catch {
          // Skip directories that can't be accessed
        }
      }

      // Sort by modification time (oldest first)
      imageFiles.sort((a, b) => a.mtime.getTime() - b.mtime.getTime());

      // Remove oldest 25% of files
      const filesToRemove = Math.ceil(imageFiles.length * 0.25);
      let removedSize = 0;

      for (let i = 0; i < filesToRemove && i < imageFiles.length; i++) {
        const fileInfo = imageFiles[i];
        if (!fileInfo) continue;

        try {
          await fsPromises.unlink(fileInfo.path);
          removedSize += fileInfo.size;
          Logger.debug('🗑️ Removed old cached image', {
            albumDir: fileInfo.albumDir,
            filename: fileInfo.filename,
            sizeKB: Math.round(fileInfo.size / 1024)
          });
        } catch (error: any) {
          Logger.warn('⚠️ Failed to remove old cached image', {
            filename: fileInfo.filename,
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

  async cacheMetadata(albumToken: string, metadata: any): Promise<boolean> {
    try {
      this.ensureAlbumCacheDirectory(albumToken);
      const albumDir = this.getAlbumCacheDirectory(albumToken);
      const metadataPath = path.join(albumDir, 'metadata.json');

      await fsPromises.writeFile(metadataPath, JSON.stringify(metadata, null, 2));

      // DEBUG: Confirm what we're saving to disk
      Logger.info('💾 Cached metadata successfully', {
        albumToken: albumToken.substring(0, 3) + '...',
        photoCount: metadata.photos?.length || 0,
        albumName: metadata.metadata?.streamName || 'N/A',
        metadataPath
      });

      return true;
    } catch (error: any) {
      Logger.error('❌ Failed to cache metadata', {
        albumToken: albumToken.substring(0, 3) + '...',
        error: error.message
      });
      return false;
    }
  }

  async getCachedMetadata(albumToken: string): Promise<any | null> {
    try {
      const albumDir = this.getAlbumCacheDirectory(albumToken);
      const metadataPath = path.join(albumDir, 'metadata.json');

      const data = await fsPromises.readFile(metadataPath, 'utf-8');
      const metadata = JSON.parse(data);

      Logger.debug('📖 Served metadata from cache', {
        albumToken: albumToken.substring(0, 3) + '...',
        photoCount: metadata.photos?.length || 0
      });
      return metadata;
    } catch (error: any) {
      Logger.debug('⚠️ No cached metadata found', {
        albumToken: albumToken.substring(0, 3) + '...',
        error: error.message
      });
      return null;
    }
  }

  async isEnabled(): Promise<boolean> {
    return config.imageCache.enabled;
  }
}

export default new ImageCacheService();
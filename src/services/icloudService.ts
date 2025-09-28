import getSharedAlbum from 'icloud-shared-album';
import { AlbumData, AlbumImage } from '../types';
import cacheService from './cacheService';
import Logger from '../utils/logger';
import { createError } from '../middleware/errorHandler';

class ICloudService {
  async getAlbumData(token: string, useCache: boolean = true): Promise<AlbumData> {
    if (useCache) {
      const cachedData = cacheService.getAlbumData(token);
      if (cachedData) {
        return cachedData;
      }
    }

    try {
      Logger.info('Fetching album from iCloud', { token: token.substring(0, 3) + '...' });

      const albumData = await getSharedAlbum(token);

      if (!albumData || !albumData.photos || albumData.photos.length === 0) {
        throw createError('No photos found in album', 404);
      }

      const processedData: AlbumData = {
        metadata: {
          streamName: (albumData as any).streamName || 'Untitled Album',
          userFirstName: (albumData as any).userFirstName || '',
          userLastName: (albumData as any).userLastName || '',
          streamCtag: (albumData as any).streamCtag || '',
          itemsReturned: albumData.photos.length
        },
        photos: albumData.photos.map((photo: any): AlbumImage => ({
          id: photo.photoGuid || photo.id || Math.random().toString(36),
          url: photo.url || '',
          derivatives: photo.derivatives || {},
          dateCreated: photo.dateCreated,
          caption: photo.caption
        })),
        lastSynced: new Date()
      };

      Logger.info('Successfully fetched album from iCloud', {
        token: token.substring(0, 3) + '...',
        photoCount: processedData.photos.length,
        albumName: processedData.metadata.streamName
      });

      cacheService.setAlbumData(token, processedData);
      return processedData;

    } catch (error: any) {
      Logger.error('Failed to fetch album from iCloud', {
        token: token.substring(0, 3) + '...',
        error: error.message
      });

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
}

export default new ICloudService();
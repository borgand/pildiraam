export interface AlbumImage {
  id: string;
  url: string;
  derivatives: {
    [height: string]: {
      checksum: string;
      fileSize: number;
      width: number;
      height: number;
      url: string;
    };
  };
  dateCreated?: string;
  batchDateCreated?: string;
  caption?: string;
  batchNotes?: string | null;
}

export interface AlbumMetadata {
  streamName: string;
  userFirstName: string;
  userLastName: string;
  streamCtag: string;
  itemsReturned: number;
}

export interface AlbumData {
  metadata: AlbumMetadata;
  photos: AlbumImage[];
  lastSynced: Date;
}

export interface WeatherData {
  temperature: number;
  condition: string;
  location: string;
  icon?: string;
}

export interface SlideshowConfig {
  interval: number;
  refreshInterval: number;
  fullscreen: boolean;
  weather: boolean;
  clock: boolean;
}
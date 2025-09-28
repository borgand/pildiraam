import axios from 'axios';
import { WeatherData } from '../types';
import config from '../utils/config';
import Logger from '../utils/logger';

class WeatherService {
  private readonly baseUrl = 'https://api.openweathermap.org/data/2.5/weather';

  async getWeather(lat?: number, lon?: number, city?: string): Promise<WeatherData | null> {
    if (!config.weatherApiKey) {
      Logger.warn('Weather API key not configured');
      return null;
    }

    try {
      let url = `${this.baseUrl}?appid=${config.weatherApiKey}&units=metric`;

      if (lat !== undefined && lon !== undefined) {
        url += `&lat=${lat}&lon=${lon}`;
      } else if (city) {
        url += `&q=${encodeURIComponent(city)}`;
      } else {
        url += '&q=New York';
      }

      const response = await axios.get(url, { timeout: 5000 });
      const data = response.data;

      const weatherData: WeatherData = {
        temperature: Math.round(data.main.temp),
        condition: data.weather[0]?.description || 'Unknown',
        location: data.name,
        icon: data.weather[0]?.icon
      };

      Logger.debug('Weather data fetched successfully', {
        location: weatherData.location,
        temperature: weatherData.temperature
      });

      return weatherData;

    } catch (error: any) {
      Logger.error('Failed to fetch weather data', {
        error: error.message,
        lat,
        lon,
        city
      });
      return null;
    }
  }

  getWeatherIconUrl(icon: string): string {
    return `https://openweathermap.org/img/wn/${icon}@2x.png`;
  }
}

export default new WeatherService();
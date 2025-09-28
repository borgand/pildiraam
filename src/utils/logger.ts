import config from './config';

export class Logger {
  private static formatMessage(level: string, message: string, meta?: any): string {
    const timestamp = new Date().toISOString();
    const baseLog = `[${timestamp}] ${level.toUpperCase()}: ${message}`;

    if (meta) {
      return `${baseLog} ${JSON.stringify(meta)}`;
    }

    return baseLog;
  }

  static info(message: string, meta?: any): void {
    console.log(this.formatMessage('info', message, meta));
  }

  static warn(message: string, meta?: any): void {
    console.warn(this.formatMessage('warn', message, meta));
  }

  static error(message: string, meta?: any): void {
    console.error(this.formatMessage('error', message, meta));
  }

  static debug(message: string, meta?: any): void {
    if (config.isDevelopment()) {
      console.log(this.formatMessage('debug', message, meta));
    }
  }
}

export default Logger;
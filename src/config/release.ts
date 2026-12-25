import pkg from '../../package.json';

export const APP_VERSION: string = pkg.version;
export const NATIVE_VERSION = '1';
export const OTA_MANIFEST_URL: string = (import.meta.env.VITE_OTA_MANIFEST_URL ?? '').trim();

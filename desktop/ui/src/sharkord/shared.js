// The few things of `@sharkord/shared` the settings screens use.

export const DEFAULT_BITRATE = 6000;
export const DESKTOP_BRIDGE_VERSION = 1;

// only marks elements for Sharkord's own tests
export const TestId = {};

export const getErrorMessage = (error) => error?.message ?? String(error);
export const getTrpcError = (error, fallback) => error?.message ?? fallback;
export const parseTrpcErrors = (error) => ({ _general: getErrorMessage(error) });

// used by the image picker, which no screen here has
export const kmeans = () => [];
export const rgbToHex = () => '#000000';

export const PLUGIN_SDK_VERSION = 3;

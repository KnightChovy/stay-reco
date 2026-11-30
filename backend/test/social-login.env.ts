/**
 * Client ids of the Google and Apple sign-in e2e. Imported before the app: ConfigModule reads the environment
 * when the app module is loaded.
 */
export const GOOGLE_CLIENT = 'ios-client.apps.googleusercontent.com';
export const APPLE_CLIENT = 'com.stayreco.app';
process.env.GOOGLE_CLIENT_IDS = `web-client.apps.googleusercontent.com, ${GOOGLE_CLIENT}`;
process.env.APPLE_CLIENT_IDS = APPLE_CLIENT;

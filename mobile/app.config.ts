import type { ConfigContext, ExpoConfig } from 'expo/config';

// Google Sign-In trên iOS cần URL scheme = iOS client id viết ngược; thiếu biến này thì bỏ plugin để build vẫn chạy.
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  plugins: [
    ...(config.plugins ?? []),
    ...(iosClientId
      ? [
          [
            '@react-native-google-signin/google-signin',
            { iosUrlScheme: `com.googleusercontent.apps.${iosClientId.replace('.apps.googleusercontent.com', '')}` },
          ] as [string, object],
        ]
      : []),
  ],
});

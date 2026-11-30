import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

// className is resolved by NativeWind on this plain Pressable; cssInterop on the animated component lost it on iOS.
function StyledPressable(props: PressableProps & { className?: string }) {
  return <Pressable {...props} />;
}
const AnimatedPressable = Animated.createAnimatedComponent(StyledPressable);
const spring = { damping: 15, stiffness: 400 };

type Props = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  className?: string;
  /** Tỉ lệ co lại khi đang chạm. */
  scaleTo?: number;
  entering?: React.ComponentProps<typeof AnimatedPressable>['entering'];
};

/** Pressable co nhẹ khi chạm rồi bật về bằng spring. */
export function PressableScale({ style, scaleTo = 0.96, onPressIn, onPressOut, entering, ...props }: Props) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const pressable = (
    <AnimatedPressable
      {...props}
      onPressIn={(e) => {
        scale.set(withSpring(scaleTo, spring));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, spring));
        onPressOut?.(e);
      }}
      style={[style, animatedStyle]}
    />
  );
  // The entering animation sits on a wrapper so it does not fight the press scale for `transform`.
  return entering ? <Animated.View entering={entering}>{pressable}</Animated.View> : pressable;
}

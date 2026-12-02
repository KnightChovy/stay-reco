import { Text as RNText, type TextProps } from 'react-native';
import { colors } from '@/constants/theme';

const variants = {
  // px, not rem: metro.config.js shrinks rem, these sizes are already the smaller scale.
  hero: 'text-[24px] leading-[32px] font-be-bold',
  h1: 'text-[21px] leading-[28px] font-be-bold',
  h2: 'text-[18px] leading-[24px] font-be-bold',
  h3: 'text-[15px] leading-[22px] font-be-semibold',
  body: 'text-[14px] leading-[20px] font-be-regular',
  label: 'text-[13px] leading-[18px] font-be-medium',
  small: 'text-[12px] leading-[17px] font-be-regular',
  caption: 'text-[11px] leading-[15px] font-be-regular',
  price: 'text-[18px] leading-[24px] font-be-bold tabular-nums',
};
const weights = { regular: 'font-be-regular', medium: 'font-be-medium', semibold: 'font-be-semibold', bold: 'font-be-bold' };

type Props = TextProps & {
  variant?: keyof typeof variants;
  weight?: keyof typeof weights;
  color?: string;
  center?: boolean;
  className?: string;
};

export function Text({ variant = 'body', weight, color = colors.onSurface, center, className = '', style, ...props }: Props) {
  // `weight` thay font của variant: bỏ font-be-* của variant để không có hai class cùng thuộc tính.
  const base = weight ? variants[variant].replace(/font-be-\w+/, weights[weight]) : variants[variant];
  return <RNText className={`${base} ${center ? 'text-center' : ''} ${className}`} style={[{ color }, style]} {...props} />;
}

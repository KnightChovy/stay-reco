import type { ComponentProps } from 'react';
import type { Chip } from '@/components/ui/chip';

export type Tone = NonNullable<ComponentProps<typeof Chip>['tone']>;

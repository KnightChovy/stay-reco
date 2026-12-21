'use client';

import { useRef, type ComponentProps, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  digitsBefore,
  formatMoneyInput,
  parseMoneyInput,
  positionAfterDigits,
} from '@/lib/money-input';

type MoneyInputProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'inputMode' | 'defaultValue'> & {
  /** The bare digits ("1500000"), "" when empty: what `Number()` and the zod schemas read. */
  value: string;
  onValueChange: (digits: string) => void;
  /** Lets the amount start with a minus, for a change that lowers a price. */
  allowNegative?: boolean;
  /** Shown inside the field on the right; `null` hides it. */
  suffix?: ReactNode;
  containerClassName?: string;
};

/**
 * A money field in whole dong that groups thousands while typing ("1500000" shows as "1.500.000 ₫"). The form keeps
 * the bare digits, so `toOptionalNumber`, `Number()` and `validateWith` work on it unchanged. Pasted amounts in any
 * grouping are read, and the caret stays after the digit it was after when the dots move.
 */
export function MoneyInput({
  value,
  onValueChange,
  allowNegative = false,
  suffix = '₫',
  containerClassName,
  className,
  onBlur,
  ref,
  ...props
}: MoneyInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  function setRefs(node: HTMLInputElement | null) {
    inputRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }

  return (
    <div className={cn('relative w-full min-w-0', containerClassName)}>
      <Input
        {...props}
        ref={setRefs}
        type="text"
        inputMode={allowNegative ? 'text' : 'numeric'}
        autoComplete="off"
        value={formatMoneyInput(value)}
        onChange={(event) => {
          const input = event.target;
          let caretDigits = digitsBefore(input.value, input.selectionStart ?? input.value.length);
          // Leading zeros are dropped, so the caret moves left by those of them that stood before it.
          const leadingZeros = /^0+(?=\d)/.exec(input.value.replace(/\D/g, ''))?.[0].length ?? 0;
          caretDigits -= Math.min(leadingZeros, caretDigits);
          let next = parseMoneyInput(input.value, { allowNegative });
          // Deleting only a dot would leave the digits as they were and the dot would come straight back: delete the
          // digit beside it instead, as the key meant.
          const inputType = (event.nativeEvent as InputEvent).inputType;
          if (next === parseMoneyInput(value, { allowNegative }) && inputType?.startsWith('delete')) {
            const sign = next.startsWith('-') ? '-' : '';
            const digits = next.slice(sign.length);
            const at = inputType === 'deleteContentForward' ? caretDigits : caretDigits - 1;
            if (at >= 0 && at < digits.length) {
              next = parseMoneyInput(sign + digits.slice(0, at) + digits.slice(at + 1), { allowNegative });
              caretDigits = Math.max(0, at - (digits.length - (next.length - sign.length) - 1));
            }
          }
          onValueChange(next);
          // Regrouping moves the dots, so the caret is put back after the same digit once React has rendered.
          requestAnimationFrame(() => {
            const node = inputRef.current;
            if (!node || document.activeElement !== node) return;
            const position = positionAfterDigits(node.value, caretDigits);
            node.setSelectionRange(position, position);
          });
        }}
        onBlur={(event) => {
          if (value.trim() === '-') onValueChange('');
          onBlur?.(event);
        }}
        className={cn('text-right tabular-nums', suffix != null && 'pr-7', className)}
      />
      {suffix != null && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted-foreground"
        >
          {suffix}
        </span>
      )}
    </div>
  );
}

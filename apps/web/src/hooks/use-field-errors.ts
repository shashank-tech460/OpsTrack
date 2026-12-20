import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

type Fields<Key extends string> = Partial<Record<Key, string>>;
type RejectedValues<Key extends string> = Partial<Record<Key, string | undefined>>;

export function useFieldErrors<Key extends string>(
  container: RefObject<HTMLElement | null>,
  ready = true,
) {
  const [errors, update] = useState<Fields<Key>>({});
  const focusRequested = useRef(false);
  const rejected = useRef<RejectedValues<Key>>({});

  function setErrors(next: Fields<Key>, rejectedValues: RejectedValues<Key> = {}) {
    rejected.current = rejectedValues;
    focusRequested.current = Object.keys(next).length > 0;
    update(next);
  }

  // Only submission requests focus. A catalog refresh can temporarily disable
  // the invalid select, so keep the request until a field is available.
  useEffect(() => {
    if (!focusRequested.current || !ready) return;
    const root = container.current;
    const selector = '[aria-invalid="true"]:not(:disabled)';
    const field = root?.matches(selector) ? root : root?.querySelector<HTMLElement>(selector);
    if (field) {
      focusRequested.current = false;
      field.focus();
    }
  });

  function revalidate(key: Key, value: string, valid: () => boolean) {
    if (!errors[key] || rejected.current[key] === value || !valid()) return;
    // Blur fires between pointerdown and click. Removing a message then can
    // shift the pressed button away from the pointer. Submit validates again.
    if (container.current?.closest('form')?.querySelector('button:active')) return;
    update((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  return { errors, setErrors, revalidate };
}

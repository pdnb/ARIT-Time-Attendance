'use client';

import { App } from 'antd';
import { useTransition } from 'react';
import type { Result } from '../app/actions.ts';

/** Runs a server action, shows its outcome, and returns the data only when it worked. */
export function useAction() {
  const { message } = App.useApp();
  const [pending, start] = useTransition();
  const run = <T,>(action: () => Promise<Result<T>>, success?: string, done?: (data: T) => void) =>
    start(async () => {
      try {
        const result = await action();
        if (!result) return; // redirected
        if (!result.ok) return void message.error(result.error);
        if (success) message.success(success);
        done?.(result.data);
      } catch (e) {
        if (String((e as { digest?: string }).digest).startsWith('NEXT_REDIRECT')) throw e;
        message.error('ติดต่อระบบไม่ได้ กรุณาลองใหม่');
      }
    });
  return { run, pending };
}

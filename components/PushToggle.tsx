'use client';

import { Switch } from 'antd';
import { useEffect, useState } from 'react';
import { pushState, subscribePush, unsubscribePush } from '../app/actions.ts';
import { useAction } from './useAction.ts';

type State = 'checking' | 'off' | 'on' | 'denied' | 'install' | 'unsupported';
const HELP: Partial<Record<State, string>> = {
  denied: 'เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ เปิดได้ในการตั้งค่าเว็บไซต์ของเบราว์เซอร์',
  install: 'บน iPhone/iPad ให้กดปุ่มแชร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" จากนั้นเปิดจากไอคอนนั้นเพื่อรับการแจ้งเตือน',
  unsupported: 'เบราว์เซอร์นี้รับการแจ้งเตือนไม่ได้',
};

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const register = () => navigator.serviceWorker.register(new URL('../lib/service-worker.js', import.meta.url), { scope: '/', updateViaCache: 'none' });

/** Stops this browser's notices. Called before signing out, so the next person here does not receive them. */
export async function forgetPush() {
  if (!('serviceWorker' in navigator)) return;
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager?.getSubscription();
  if (!sub) return;
  await unsubscribePush(sub.endpoint);
  await sub.unsubscribe();
}

export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>('checking');
  const { run, pending } = useAction();

  useEffect(() => {
    (async () => {
      if (!supported()) {
        // iPhones and iPads (which call themselves Macs) offer push only to sites on the home screen.
        const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);
        return setState(apple && !matchMedia('(display-mode: standalone)').matches ? 'install' : 'unsupported');
      }
      if (Notification.permission === 'denied') return setState('denied');
      const sub = await (await register()).pushManager.getSubscription();
      if (!sub) return setState('off');
      const mine = await pushState(sub.endpoint);
      if (mine.ok && !mine.data) await sub.unsubscribe(); // left by another account, or ended by a password reset
      setState(mine.ok && mine.data ? 'on' : 'off');
    })().catch(() => setState('unsupported'));
  }, []);

  const enable = () =>
    run(
      async () => {
        // Asked first: iPhones only allow this directly after the tap.
        if ((await Notification.requestPermission()) !== 'granted') {
          setState(Notification.permission === 'denied' ? 'denied' : 'off');
          return { ok: false, error: 'ยังไม่ได้อนุญาตการแจ้งเตือน' };
        }
        await register();
        const { pushManager } = await navigator.serviceWorker.ready;
        await (await pushManager.getSubscription())?.unsubscribe(); // one made with an older key cannot be reused
        const { endpoint, keys } = (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })).toJSON();
        const result = await subscribePush({ endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth });
        if (result.ok) setState('on');
        if (result.ok && !result.data) return { ok: false, error: 'เปิดแล้ว แต่ส่งข้อความทดสอบไม่สำเร็จ แจ้งผู้ดูแลระบบ' };
        return result;
      },
      'เปิดการแจ้งเตือนแล้ว',
    );
  const disable = () =>
    run(async () => {
      await forgetPush();
      setState('off');
      return { ok: true, data: undefined };
    }, 'ปิดการแจ้งเตือนแล้ว');

  return (
    <section className="panel push">
      <div>
        <label htmlFor="push">แจ้งเตือนบนเครื่องนี้</label>
        <p>{HELP[state] ?? 'เมื่อสแกนนิ้วแล้ว และเมื่อมีวันที่ต้องตรวจสอบ'}</p>
      </div>
      {!HELP[state] && <Switch id="push" checked={state === 'on'} loading={pending || state === 'checking'} onChange={(on) => (on ? enable() : disable())} />}
    </section>
  );
}

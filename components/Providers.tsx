'use client';

import { App, ConfigProvider } from 'antd';
import th from 'antd/locale/th_TH';
import dayjs from 'dayjs';
import 'dayjs/locale/th';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import type { ReactNode } from 'react';

dayjs.extend(buddhistEra);
dayjs.locale('th');

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider locale={th} theme={{ token: { colorPrimary: '#0b6e8f', borderRadius: 8, fontFamily: "'Anuphan Variable', 'Leelawadee UI', sans-serif", fontSize: 15 } }}>
      <App>{children}</App>
    </ConfigProvider>
  );
}

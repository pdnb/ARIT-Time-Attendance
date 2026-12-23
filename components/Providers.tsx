'use client';

import { App, ConfigProvider, type ThemeConfig } from 'antd';
import th from 'antd/locale/th_TH';
import dayjs from 'dayjs';
import 'dayjs/locale/th';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import type { ReactNode } from 'react';

// #1677ff is too light behind white text or as text on white, so those use the next steps of the same blue.
const BLUE = { base: '#0958d9', hover: '#003eb3', active: '#002c8c' };
// Tag text: the defaults fall below 4.5:1 on their own tints. antd writes both spellings to one CSS variable, so both are set.
const TAG_TEXT = { gold7: '#874d00', 'gold-7': '#874d00', orange7: '#ad4e00', 'orange-7': '#ad4e00', green7: '#237804', 'green-7': '#237804' };
const theme: ThemeConfig = {
  token: {
    fontFamily: "'Anuphan Variable', 'Leelawadee UI', sans-serif",
    colorPrimary: '#1677ff',
    colorLink: BLUE.base,
    colorLinkHover: BLUE.hover,
    colorLinkActive: BLUE.active,
    colorError: '#cf1322',
    colorBgLayout: '#f3f5f8',
    colorBorder: '#c9d0da',
    colorBorderSecondary: '#e1e5eb',
    colorTextPlaceholder: '#6b7280',
    colorTextDescription: 'rgba(0, 0, 0, 0.65)',
    ...TAG_TEXT,
    borderRadius: 8,
  },
  components: {
    Button: { colorPrimary: BLUE.base, colorPrimaryHover: BLUE.hover, colorPrimaryActive: BLUE.active, primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none' },
    Menu: { itemHoverColor: BLUE.base, horizontalItemSelectedColor: BLUE.base, horizontalItemHoverColor: BLUE.base },
    Tabs: { itemSelectedColor: BLUE.base, itemHoverColor: BLUE.base, itemActiveColor: BLUE.active },
    Table: { headerBg: '#f8f9fb', headerSplitColor: 'transparent', rowHoverBg: '#f5f9ff' },
  },
};

dayjs.extend(buddhistEra);
dayjs.locale('th');

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider locale={th} theme={theme}>
      <App>{children}</App>
    </ConfigProvider>
  );
}

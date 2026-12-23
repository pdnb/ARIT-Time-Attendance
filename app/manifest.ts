import type { MetadataRoute } from 'next';

// Lets phones add the site to the home screen, which iPhones require before they allow notices.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SRU TimeView',
    short_name: 'TimeView',
    start_url: '/',
    display: 'standalone',
    background_color: '#f3f5f8',
    theme_color: '#ffffff',
    icons: [192, 512].map((size) => ({ src: `/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })),
  };
}

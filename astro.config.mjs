import { defineConfig } from 'astro/config';
import wix from '@wix/astro';
import wixPages from '@wix/astro-pages';
import react from '@astrojs/react';
import wixHostingAdapter from '@wix/astro-wix-hosting-adapter';

export default defineConfig({
  integrations: [wix(), wixPages(), react()],
  security: {checkOrigin: false},
  adapter: wixHostingAdapter(),
  image: {domains: ['static.wixstatic.com']},
  output: 'server',
  devToolbar: {enabled: false}
});

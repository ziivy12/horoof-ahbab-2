import {defineConfig} from 'astro/config';
import react from '@astrojs/react';

// Static client shell. The Fastify service in server/ serves it and owns /api and /socket.io,
// so browsers talk to the game server directly on one origin with no proxy hop.
export default defineConfig({
  integrations: [react()],
  output: 'static',
  devToolbar: {enabled: false},
  vite: {server: {proxy: {'/api': 'http://localhost:3000', '/socket.io': {target: 'http://localhost:3000', ws: true}}}}
});

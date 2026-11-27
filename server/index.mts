import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mts';

const dataDirectory = fileURLToPath(new URL('./data/', import.meta.url));
mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
const databasePath = fileURLToPath(new URL('./data/merchant-portal.sqlite', import.meta.url));
const { app, store } = createApp(databasePath);
const server = app.listen(3000, '127.0.0.1', () => {
  console.log('Mock API listening at http://127.0.0.1:3000');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
  });
}

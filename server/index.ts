import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const staticDir = fileURLToPath(new URL('../dist', import.meta.url));
const port = Number(process.env.PORT ?? 8080);

createApp(staticDir).listen(port, () => {
  console.log(`humanutility listening on :${port}`);
});

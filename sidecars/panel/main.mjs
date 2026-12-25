import { readFileSync } from 'node:fs';
import { SidecarApp } from 'sidecar_sdk';
import { createPanelHandler } from '../../dist/server/index.mjs';

if (!process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN) throw new Error('Sidecar 未提供面板认证');
const app = new SidecarApp();
const html = readFileSync(new URL('../../dist/ui/index.html', import.meta.url), 'utf8');
const handle = createPanelHandler();

app.page('/', () => html);
app.api('/trace', ({ name, args }) => handle(name, args));
app.run();

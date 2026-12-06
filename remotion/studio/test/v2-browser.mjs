// Isolated headless Chromium Playwright + Vite harness for V2 Player verification.
import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ensureBrowser } from '@remotion/renderer';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export async function startV2PreviewBrowser(evidenceDir) {
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
  }
  const browserExecutable = (await ensureBrowser()).path;
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    esbuild: { jsx: 'automatic' },
    cacheDir: fileURLToPath(new URL('../../node_modules/.vite-v2-preview-test', import.meta.url)),
    optimizeDeps: {
      noDiscovery: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-dev-runtime',
        'remotion',
        '@remotion/player',
      ],
    },
    server: { middlewareMode: true, hmr: false },
    plugins: [
      {
        name: 'v2-preview-fixture',
        configureServer(server) {
          server.middlewares.use('/fixture-v2', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><style>body{margin:0}</style><div id="root"></div><script type="module" src="/test/v2-preview-fixture.tsx"></script>',
            );
          });
        },
      },
    ],
  });

  const http = createHttpServer(vite.middlewares);
  let browser;
  const close = async () => {
    try {
      await browser?.close();
    } finally {
      await vite.close();
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
    }
  };

  try {
    await new Promise((resolve, reject) =>
      http.once('error', reject).listen(0, '127.0.0.1', resolve),
    );
    browser = await chromium.launch({ executablePath: browserExecutable, args: ['--no-sandbox'] });
    const page = await browser.newPage({
      viewport: { width: 1100, height: 1100 },
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(`http://127.0.0.1:${http.address().port}/fixture-v2`);
    await page.waitForFunction(() => typeof window.show === 'function');

    const show = async (project, optionsOrFrame = 0, waitMode = 'auto') => {
      await page.evaluate(
        (args) => window.show(...args),
        [project, optionsOrFrame],
      );
      const effectiveMode =
        waitMode === 'auto'
          ? project?.style?.strategy === 'web-match'
            ? 'web-match'
            : 'lyric'
          : waitMode;
      if (effectiveMode === 'web-match') {
        await page.locator('iframe[data-web-match]').waitFor();
        await page.waitForFunction(() => {
          const frame = document.querySelector('iframe[data-web-match]');
          return frame?.contentDocument?.documentElement?.dataset?.webMatchFrame !== undefined;
        });
      } else if (effectiveMode === 'lyric') {
        await page.locator('[data-composable-line] [data-word-active]').first().waitFor();
      }
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      });
      assert.equal(await page.getByRole('alert').count(), 0, 'Scene V2 must not report alerts');
      assert.deepEqual(errors, [], 'Scene V2 must not emit runtime errors');
    };

    return { page, show, close, browserExecutable, errors };
  } catch (error) {
    await close();
    throw error;
  }
}

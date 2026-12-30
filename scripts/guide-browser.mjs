/* global document, URL */
import { makeBrowserCommander } from 'browser-commander';
import { LinkNetwork, LinkQuery, LinkType } from 'meta-language';
import { chromium } from 'playwright';

// Only turn public, absolute HTTPS anchors into source links. Keep the original
// href token and its relationship to the DOM attribute in the network.
export function parseLinks(hrefs) {
  const network = new LinkNetwork();
  for (const href of new Set(hrefs)) {
    if (!URL.canParse(href) || new URL(href).protocol !== 'https:') {
      continue;
    }
    const value = network.insertSourceToken('html', href);
    network.insertSyntaxNode('html', 'a.href', [value]);
  }
  return network
    .queryLinks(LinkQuery.byType(LinkType.Syntax).withTerm('a.href'))
    .map((node) => network.link(node.references()[0]).metadata().term);
}

export async function withBrowser(collect) {
  const browser = await chromium.launch({
    executablePath: process.env.GUIDE_CHROMIUM,
  });
  try {
    return await collect(browser);
  } finally {
    await browser.close();
  }
}

export async function visit(browser, url, fn, body) {
  const context = await browser.newContext({
    permissions: [],
    serviceWorkers: 'block',
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    let status;
    page.on('response', (response) => {
      if (
        response.request().isNavigationRequest() &&
        response.frame() === page.mainFrame()
      ) {
        status = response.status();
      }
    });
    await page.route('**/*', (route) => {
      const request = route.request();
      if (body !== undefined) {
        return request.url() === url
          ? route.fulfill({ contentType: 'text/html; charset=utf-8', body })
          : route.abort();
      }
      if (
        request.resourceType() === 'document' &&
        request.frame() === page.mainFrame() &&
        request.url().startsWith('https://')
      ) {
        return route.continue();
      }
      return route.abort();
    });
    const commander = makeBrowserCommander({
      page,
      enableNavigationManager: false,
      enableNetworkTracking: false,
    });
    try {
      const result = await commander.goto({
        url,
        waitForStableUrlBefore: false,
        waitForStableUrlAfter: false,
        waitForNetworkIdle: false,
        timeout: 20000,
      });
      if (!status || status >= 400) {
        throw new Error(`HTTP ${status} at ${url}`);
      }
      if (!result.verified) {
        throw new Error(`Navigation failed for ${url}: ${result.reason}`);
      }
      return await commander.evaluate({ fn });
    } finally {
      await commander.destroy();
    }
  } finally {
    await context.close();
  }
}

export function collectLinks(url) {
  return withBrowser(async (browser) =>
    parseLinks(
      await visit(browser, url, () =>
        Array.from(document.links, (link) => link.href)
      )
    )
  );
}

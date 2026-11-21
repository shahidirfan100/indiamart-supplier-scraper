import { Actor, log } from 'apify';
import { Impit } from 'impit';
import { CookieJar } from 'tough-cookie';

import { BASE_URL, buildItem, extractState, normalizeUrls } from './lib.js';

const RETRY_DELAYS_MS = [3000, 8000];
const MIN_NEW_ITEMS_PER_PAGE = 3;
const MAX_PAGES_WITHOUT_NEW_ITEMS = 2;

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const { urls, invalid } = normalizeUrls(input.urls);

if (!urls.length) {
    await Actor.fail(
        `No usable listing URL. ${invalid.length ? `Rejected: ${invalid.join(', ')}. ` : ''}` +
            `Provide a category listing URL such as ${BASE_URL}/impcat/industrial-valves.html`,
    );
}
if (invalid.length) {
    log.warning(`Ignoring ${invalid.length} URL(s) that are not IndiaMART listing pages: ${invalid.join(', ')}`);
}

const maxResults = Math.max(1, Number(input.maxResults) || 20);
const maxPages = Math.max(1, Number(input.maxPages) || 10);

const proxyConfiguration = await Actor.createProxyConfiguration(input.proxyConfiguration);
const proxyUrl = proxyConfiguration ? await proxyConfiguration.newUrl() : undefined;

const cookieJar = new CookieJar();
const client = new Impit({ browser: 'chrome', cookieJar, proxyUrl, timeout: 60_000 });

async function request(url) {
    let lastError;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        if (attempt) {
            await new Promise((resolve) => {
                setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]);
            });
        }
        try {
            const response = await client.fetch(url, {
                headers: { 'accept-language': 'en-IN,en;q=0.9', referer: `${BASE_URL}/` },
            });
            if ([429, 500, 502, 503, 504].includes(response.status) && attempt < RETRY_DELAYS_MS.length) {
                lastError = new Error(`HTTP ${response.status}`);
                continue;
            }
            return response;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

const seenIds = new Set();
const batch = [];
let saved = 0;

async function flush() {
    if (!batch.length) return;
    await Actor.pushData(batch.splice(0, batch.length));
}

async function addItems(items, sourceUrl) {
    let added = 0;
    for (const raw of items) {
        if (saved >= maxResults) break;
        const item = buildItem(raw, sourceUrl);
        if (!item.productId || seenIds.has(item.productId)) continue;
        seenIds.add(item.productId);
        batch.push(item);
        saved++;
        added++;
        if (batch.length >= 50) await flush();
    }
    return added;
}

for (const url of urls) {
    if (saved >= maxResults) break;

    let emptyPages = 0;
    for (let page = 1; page <= maxPages && saved < maxResults; page++) {
        let response;
        try {
            response = await request(`${url}?page=${page}`);
        } catch (error) {
            log.warning(`Stopped at page ${page}: ${error.message}`);
            break;
        }

        if (response.status === 403 || response.status === 429) {
            await Actor.fail(
                `IndiaMART refused the request (HTTP ${response.status}). ` +
                    'Use Apify Proxy with the RESIDENTIAL group, preferably an Indian exit.',
            );
        }
        if (!response.ok) {
            await Actor.fail(`IndiaMART returned HTTP ${response.status}.`);
        }

        const state = extractState(await response.text());
        if (!state?.data?.length) {
            log.warning(`No products found on this listing URL. Check that it is an IndiaMART category page.`);
            break;
        }

        if (page === 1) {
            log.info(
                `${state.title || 'Listing'}: ${state.prodsAvailable || state.totalResults} products in this category`,
            );
        }

        const added = await addItems(state.data, url);
        log.info(`Page ${page}: ${added} new products`);

        emptyPages = added < MIN_NEW_ITEMS_PER_PAGE ? emptyPages + 1 : 0;
        if (emptyPages >= MAX_PAGES_WITHOUT_NEW_ITEMS) {
            log.info(`No new products on the last ${emptyPages} page loads, moving on.`);
            break;
        }
    }
}

await flush();
log.info(`Finished with ${saved} product(s) saved.`);
await Actor.exit();

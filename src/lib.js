export const BASE_URL = 'https://dir.indiamart.com';

const LISTING_HOSTS = new Set(['indiamart.com', 'www.indiamart.com', 'dir.indiamart.com', 'm.indiamart.com']);

/**
 * Accepts the listing URL forms users paste and returns canonical dir.indiamart.com URLs.
 * Query strings are dropped: IndiaMART ignores them and they carry tracking parameters.
 */
export function normalizeUrls(input) {
    const list = Array.isArray(input) ? input : [input];
    const seen = new Set();
    const urls = [];
    const invalid = [];

    for (const raw of list) {
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const value = raw.trim();
        let parsed;
        try {
            parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
        } catch {
            invalid.push(value);
            continue;
        }
        if (!LISTING_HOSTS.has(parsed.hostname.toLowerCase()) || !/\.html$/i.test(parsed.pathname)) {
            invalid.push(value);
            continue;
        }
        if (seen.has(parsed.pathname)) continue;
        seen.add(parsed.pathname);
        urls.push(BASE_URL + parsed.pathname);
    }

    return { urls, invalid };
}

/** Reads the JSON snapshot the listing page embeds, brace matching through strings. */
export function extractState(html) {
    const marker = 'window.__INITIAL_STATE__';
    const at = html.indexOf(marker);
    if (at === -1) return null;
    const start = html.indexOf('{', at);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
        const char = html[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') inString = false;
        } else if (char === '"') {
            inString = true;
        } else if (char === '{') {
            depth++;
        } else if (char === '}') {
            depth--;
            if (depth === 0) {
                try {
                    return JSON.parse(html.slice(start, i + 1));
                } catch {
                    return null;
                }
            }
        }
    }
    return null;
}

function text(value) {
    if (typeof value !== 'string') return value ?? null;
    const trimmed = value.trim();
    return trimmed || null;
}

function parsePrice(item) {
    const raw = typeof item.pr === 'string' ? item.pr.trim() : '';
    const numeric = Number(item.prd_price);
    const match = raw.match(/₹\s*([\d,]+(?:\.\d+)?)/);
    const isRange = /₹\s*[\d,]+(?:\.\d+)?\s*[-–]\s*[\d,]+/.test(raw);
    let value = null;
    if (!isRange && Number.isFinite(numeric) && numeric > 0) value = numeric;
    else if (!isRange && match) value = Number(match[1].replace(/,/g, ''));
    const unit = raw.includes('/') ? raw.split('/').slice(1).join('/').trim() || null : null;
    return { price: raw || null, priceValue: value, priceUnit: unit };
}

export function buildItem(item, sourceUrl) {
    const years = Number.parseInt(item.m_sn, 10);
    const specifications = Object.fromEntries(
        (item.isq || [])
            .map((spec) => [spec.MASTER_DESC?.trim(), spec.OPTIONS_DESC?.trim()])
            .filter(([key, value]) => key && value),
    );

    return {
        productId: item.disp_id ?? null,
        productName: text(item.p_nm),
        productUrl: text(item.p_url),
        imageUrl: text(item.photo),
        ...parsePrice(item),
        supplierName: text(item.CMP),
        supplierUrl: text(item.s_url),
        city: text(item.city),
        yearsInBusiness: Number.isFinite(years) ? years : null,
        rating: item.wt_avg ?? null,
        reviewCount: item.tr_c ?? null,
        specifications: Object.keys(specifications).length ? specifications : null,
        sourceUrl: text(sourceUrl),
    };
}

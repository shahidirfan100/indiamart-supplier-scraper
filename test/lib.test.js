import { describe, expect, it } from 'vitest';

import { BASE_URL, buildItem, extractState, normalizeUrls } from '../src/lib.js';

describe('normalizeUrls', () => {
    it('canonicalizes host, scheme and tracking parameters', () => {
        const { urls, invalid } = normalizeUrls([
            'https://www.indiamart.com/impcat/industrial-valves.html?utm_source=newsletter',
            'http://dir.indiamart.com/impcat/industrial-valves.html#top',
            'dir.indiamart.com/delhi/industrial-valves.html',
        ]);
        expect(urls).toEqual([`${BASE_URL}/impcat/industrial-valves.html`, `${BASE_URL}/delhi/industrial-valves.html`]);
        expect(invalid).toEqual([]);
    });

    it('rejects other sites and non listing pages', () => {
        const { urls, invalid } = normalizeUrls([
            'https://example.com/impcat/valves.html',
            'https://dir.indiamart.com/search.mp?ss=valves',
            'not a url',
        ]);
        expect(urls).toEqual([]);
        expect(invalid).toHaveLength(3);
    });

    it('accepts a single string', () => {
        expect(normalizeUrls(`${BASE_URL}/impcat/valves.html`).urls).toHaveLength(1);
    });
});

describe('extractState', () => {
    it('parses embedded JSON with braces inside strings', () => {
        const html = '<script>window.__INITIAL_STATE__ = {"title":"Valves } {","data":[{"p_nm":"A"}]};</script>';
        expect(extractState(html)).toEqual({ title: 'Valves } {', data: [{ p_nm: 'A' }] });
    });

    it('returns null when the snapshot is missing', () => {
        expect(extractState('<html></html>')).toBeNull();
    });
});

describe('buildItem', () => {
    const raw = {
        p_nm: ' Industrial Valve ',
        p_url: 'https://www.indiamart.com/proddetail/test-1.html',
        photo: 'https://5.imimg.com/a.jpg',
        pr: '₹ 1,050/Piece',
        prd_price: '1050',
        CMP: 'Acme Valves',
        s_url: 'https://www.indiamart.com/acme/',
        city: 'Mumbai',
        m_sn: '15 yrs',
        wt_avg: 4.5,
        tr_c: 44,
        disp_id: 123,
        isq: [
            { MASTER_DESC: 'Valve Type', OPTIONS_DESC: ' Ball Valve' },
            { MASTER_DESC: '', OPTIONS_DESC: 'ignored' },
        ],
    };

    it('maps listing fields to dataset fields', () => {
        expect(buildItem(raw, `${BASE_URL}/impcat/industrial-valves.html`)).toEqual({
            productId: 123,
            productName: 'Industrial Valve',
            productUrl: 'https://www.indiamart.com/proddetail/test-1.html',
            imageUrl: 'https://5.imimg.com/a.jpg',
            price: '₹ 1,050/Piece',
            priceValue: 1050,
            priceUnit: 'Piece',
            supplierName: 'Acme Valves',
            supplierUrl: 'https://www.indiamart.com/acme/',
            city: 'Mumbai',
            yearsInBusiness: 15,
            rating: 4.5,
            reviewCount: 44,
            specifications: { 'Valve Type': 'Ball Valve' },
            sourceUrl: `${BASE_URL}/impcat/industrial-valves.html`,
        });
    });

    it('keeps missing values null instead of inventing them', () => {
        const item = buildItem({ disp_id: 9, p_nm: 'X', p_url: '', s_url: '  ', isq: [] });
        expect(item.price).toBeNull();
        expect(item.priceValue).toBeNull();
        expect(item.productUrl).toBeNull();
        expect(item.supplierUrl).toBeNull();
        expect(item.yearsInBusiness).toBeNull();
        expect(item.specifications).toBeNull();
    });

    it('leaves priceValue empty for a price range', () => {
        const item = buildItem({ disp_id: 10, p_nm: 'Y', pr: '₹ 1,000 - 5,000/Piece', prd_price: '1000' });
        expect(item.price).toBe('₹ 1,000 - 5,000/Piece');
        expect(item.priceValue).toBeNull();
        expect(item.priceUnit).toBe('Piece');
    });
});

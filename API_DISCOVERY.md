# API and data source discovery: IndiaMART Supplier Scraper

## Target

- Listing URL: `https://dir.indiamart.com/impcat/industrial-valves.html`
- City listing: `https://dir.indiamart.com/delhi/industrial-valves.html`
- Category listings return 28 products for the first page load, alongside supplier name, city, years on IndiaMART, rating and review count.

## Access constraints found

| Route                                       | Result                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Direct request from the development machine | HTTP 403, `via: 1.1 google` (Google Cloud Armor) for every IndiaMART host, browser TLS impersonation included |
| Apify datacenter proxy                      | HTTP 403                                                                                                      |
| Apify cloud, no proxy                       | HTTP 429                                                                                                      |
| Apify residential proxy, country IN         | HTTP 200 with the full Indian catalogue                                                                       |
| Apify residential proxy, other country      | HTTP 200, reduced export catalogue (28 products, no new products on reload)                                   |
| Non-Indian IP                               | Restricted export catalogue (`export.indiamart.com`), so the IN residential exit is required                  |

## Selected source

The listing page embeds its own state snapshot:

```
window.__INITIAL_STATE__ = { ... "data": [ 28 product objects ], "totalResults": "55121" ... }
```

`data[]` is the primary data source. Each object carries the fields below. No HTML selectors are used, so template changes do not break extraction.

| Dataset field     | Source path in `data[]`                  |
| ----------------- | ---------------------------------------- |
| `productId`       | `disp_id`                                |
| `productName`     | `p_nm`                                   |
| `productUrl`      | `p_url`                                  |
| `imageUrl`        | `photo`                                  |
| `price`           | `pr` (e.g. `₹ 1,050/Piece`)              |
| `priceValue`      | `prd_price`                              |
| `priceUnit`       | suffix of `pr` after `/`                 |
| `supplierName`    | `CMP`                                    |
| `supplierUrl`     | `s_url`                                  |
| `city`            | `city`                                   |
| `yearsInBusiness` | `m_sn` (e.g. `15 yrs`)                   |
| `rating`          | `wt_avg`                                 |
| `reviewCount`     | `tr_c`                                   |
| `specifications`  | `isq[]` as `{MASTER_DESC: OPTIONS_DESC}` |
| `sourceUrl`       | input URL                                |

Field fill rate on a 1,416-item run across 33 listings: every field present in 100% of items except `productUrl` 93%, `price`/`priceValue` 90%, `priceUnit` 81% and `specifications` 89%. `productUrl` is null when a supplier lists the product only in their own catalogue; `supplierUrl` is still populated.

## Pagination: what was tried

IndiaMART's React listing loads more products through:

```
GET /mcatAjaxRequest/listing/?flname=<category>&start=<n>&end=<n>&glid=<visitor>&cityid=&city=&optionid=&bizid=0&randomizer=<n>
```

Ranges taken from the shipped bundle (`mcat.bundle301.js`): page 2 `29-56`, page 3 `57-84`, page n `28*(n-3)+57`.

| Attempt                                                                                                           | Result                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Endpoint with empty `glid`                                                                                        | HTTP 401 `{"msg":"AK missing"}`                                                                                                |
| `glid`, `bizid`, `randomizer`, `referer`, `x-requested-with`, `sec-fetch-*`                                       | HTTP 401 `AK missing`                                                                                                          |
| `ak` and `AK` as query parameter or header                                                                        | HTTP 401 `AK missing`                                                                                                          |
| `ImeshVisitor` cookie with `glid` and `ak` values (raw and URL encoded)                                           | HTTP 401 `AK missing`                                                                                                          |
| `POST components.indiamart.com/ajaxrequest/component/user/identifyGaid`                                           | HTTP 200 `{"code":"204","message":"GLID not found"}`; the cookie it returns is only issued for a glid the site already created |
| Server-set visitor cookie on page load (with and without a `_ga` cookie)                                          | Only `r=g` is set; `ImeshVisitor` is written client side after a browser scroll event                                          |
| Path and query pagination guesses (`page-2.html`, `-2.html`, `?page=`, `?pg=`, `?start=`, `?pageno=`, `?pageNo=`) | All return page 1                                                                                                              |

The missing `AK` value is issued to a real browser session and is not derivable from the page, so the paginated endpoint is not used.

## Pagination: what the actor does instead

Each page load of a listing returns a fresh randomized selection of 28 products out of the category total (55,121 for Industrial Valves). The actor re-requests the listing up to `maxPages` times, deduplicates by `disp_id`, and stops early after two page loads that add fewer than three new products.

Measured on Industrial Valves: page loads add 28, 7, 4, 1, 2, then 0 new products, a total of about 44 unique products for that category. Overlap is heavy, so the practical ceiling per category URL is around 44-45 products. More coverage comes from more listing URLs: city listings (Delhi holds 2,032 Industrial Valve products) and related category listings.

## Rejected candidates

- `https://dir.indiamart.com/search.mp?ss=...` redirects foreign IPs to `export.indiamart.com`, a different catalogue with 10-20 verified exporters per page.
- Search result pages do not contain `window.__INITIAL_STATE__`.
- Product detail pages add nothing that the listing does not already contain.
- No public IndiaMART API exists.

## Failure log

| Symptom           | Cause                         | Handling                                                              |
| ----------------- | ----------------------------- | --------------------------------------------------------------------- |
| HTTP 403          | Datacenter or blocked network | Run fails with the proxy hint                                         |
| HTTP 429          | Unproxied cloud IP            | Three attempts with 3s and 8s backoff, then fails with the proxy hint |
| HTTP 404          | URL is not a listing page     | Run fails and names the URL                                           |
| 401 on pagination | `AK missing`                  | Not used, pagination replaced by re-sampling                          |

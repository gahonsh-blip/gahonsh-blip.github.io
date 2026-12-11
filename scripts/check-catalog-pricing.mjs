import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../catalog-pricing.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source, { window, Intl, Number, Math, Object });

const preview = window.GahonshCatalogPricing.calculateFeePreview(500);
assert.deepEqual(JSON.parse(JSON.stringify(preview)), {
    packagePrice: 500,
    clientFee: 0,
    clientTotal: 500,
    freelancerFee: 10,
    freelancerNet: 490,
    clientFeeRate: 0,
    freelancerFeeRate: 2
});

const cents = window.GahonshCatalogPricing.calculateFeePreview(19.99);
assert.equal(cents.packagePrice, 19.99);
assert.equal(cents.freelancerFee, 0.4);
assert.equal(cents.freelancerNet, 19.59);
assert.equal(window.GahonshCatalogPricing.calculateFeePreview(0), null);
assert.equal(window.GahonshCatalogPricing.calculateFeePreview(-1), null);
assert.equal(window.GahonshCatalogPricing.calculateFeePreview('not-a-price'), null);
assert.equal(window.GahonshCatalogPricing.formatMoney(19.99), '$19.99');

console.log('Catalog fee preview tests passed.');

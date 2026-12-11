(function attachGahonshCatalogPricing(root) {
    'use strict';

    const roundCents = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

    function calculateFeePreview(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount <= 0) return null;

        const packagePrice = roundCents(amount);
        const clientFee = 0;
        const freelancerFee = roundCents(packagePrice * 0.02);
        return Object.freeze({
            packagePrice,
            clientFee,
            clientTotal: roundCents(packagePrice + clientFee),
            freelancerFee,
            freelancerNet: roundCents(packagePrice - freelancerFee),
            clientFeeRate: 0,
            freelancerFeeRate: 2
        });
    }

    function formatMoney(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount)) return '$0.00';
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(amount);
    }

    root.GahonshCatalogPricing = Object.freeze({ calculateFeePreview, formatMoney });
})(window);

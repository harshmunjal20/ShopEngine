import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';

import Order from './Backend/Models/order.model.js';
import Product from './Backend/Models/product.model.js';
import { stripe } from './Backend/lib/stripe.js';

assert.match(process.env.STRIPE_SECRET_KEY ?? '', /^(sk|rk)_test_/);
assert.match(process.env.MONGO_URL ?? '', /^mongodb:\/\/mongo:27017\/shopengine(?:\?|$)/);
assert.ok(process.env.STRIPE_WEBHOOK_SECRET, 'Configure the localhost webhook signing secret');

const run = randomUUID();
const base = 'http://127.0.0.1:5000';
const userId = new mongoose.Types.ObjectId();
const deliveries = [];
const fixtureProducts = [];
const completionTimeout = 30_000;

async function upsertFixtureStock(label) {
    const product = await Product.create({
        name: label, description: 'Sandbox benchmark fixture',
        category: 'sandbox-benchmark-' + run, price: 25, image: '/shoes.jpg', stock: 1,
    });
    fixtureProducts.push(product._id);
    return product;
}

async function preparePayment(product, couponCode = '') {
    const key = randomUUID();
    const intent = await stripe.paymentIntents.create({
        amount: 2500,
        currency: 'usd',
        payment_method_types: ['card'],
        payment_method: 'pm_card_visa',
        confirm: true,
        metadata: { shopengine_benchmark: run, checkout_attempt: key },
        description: 'ShopEngine sandbox benchmark',
        shipping: {
            name: 'ShopEngine Sandbox Test',
            address: { line1: '1 Test Street', city: 'San Francisco', state: 'CA', postal_code: '94103', country: 'US' },
        },
    }, { idempotencyKey: 'shopengine-benchmark-' + key });
    assert.equal(intent.livemode, false);
    assert.equal(intent.status, 'succeeded');
    const sessionId = 'cs_test_benchmark_' + key.replaceAll('-', '');
    const delivery = {
        sessionId,
        intentId: intent.id,
        body: JSON.stringify({
            id: 'evt_benchmark_' + key.replaceAll('-', ''),
            livemode: false,
            type: 'checkout.session.completed',
            data: { object: {
                id: sessionId, amount_total: 2500, payment_status: 'paid', payment_intent: intent.id,
                metadata: {
                    userId: String(userId), couponCode,
                    products: JSON.stringify([{ id: product.id, quantity: 1, price: 25 }]),
                },
            } },
        }),
    };
    deliveries.push(delivery);
    return delivery;
}

async function deliver({ body }) {
    const signature = stripe.webhooks.generateTestHeaderString({
        payload: body, secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    const response = await fetch(base + '/api/payments/webhook', {
        method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature }, body,
    });
    assert.equal(response.status, 200);
}

async function terminalOrders(attempts) {
    const deadline = performance.now() + completionTimeout;
    while (performance.now() < deadline) {
        const orders = await Order.find({
            stripeSessionId: { $in: attempts.map(({ sessionId }) => sessionId) },
        }).lean();
        if (orders.length === attempts.length && orders.every(({ status }) => ['confirmed', 'refunded'].includes(status))) {
            return orders;
        }
        await delay(100);
    }
    throw new Error('Fulfillment did not reach a confirmed or refunded state');
}

async function verifyRefund(order) {
    const refunds = await stripe.refunds.list({ payment_intent: order.paymentIntentId });
    assert.equal(refunds.data.length, 1);
    const refund = refunds.data[0];
    assert.equal(refund.id, order.refundId);
    assert.equal(refund.amount, 2500);
    assert.equal(refund.status, 'succeeded');
}

try {
    await mongoose.connect(process.env.MONGO_URL);
    assert.equal(mongoose.connection.db.databaseName, 'shopengine');

    const exhaustion = [];
    for (let trial = 1; trial <= 3; trial++) {
        const product = await upsertFixtureStock('Sandbox last-unit test');
        const attempts = await Promise.all([preparePayment(product), preparePayment(product)]);
        const start = performance.now();
        await Promise.all(attempts.map(deliver));
        const orders = await terminalOrders(attempts);
        const elapsedMs = Math.round(performance.now() - start);
        assert.deepEqual(orders.map(({ status }) => status).sort(), ['confirmed', 'refunded']);
        const refunded = orders.find(({ status }) => status === 'refunded');
        assert.equal(refunded.fulfillmentFailure, 'Insufficient stock');
        await verifyRefund(refunded);
        const { stock } = await Product.findById(product._id);
        assert.equal(stock, 0);
        exhaustion.push({ trial, paidAttempts: 2, confirmed: 1, refunded: 1, finalStock: stock, elapsedMs });
    }

    const product = await upsertFixtureStock('Sandbox reservation-release test');
    const attempt = await preparePayment(product, 'UNAVAILABLE_BENCHMARK_COUPON');
    const start = performance.now();
    await deliver(attempt);
    const [order] = await terminalOrders([attempt]);
    const elapsedMs = Math.round(performance.now() - start);
    assert.equal(order.status, 'refunded');
    assert.equal(order.fulfillmentFailure, 'Coupon already used or replaced');
    assert.equal((await Product.findById(product._id)).stock, 1);
    await verifyRefund(order);

    async function chargeCount() {
        const counts = await Promise.all(deliveries.map(async ({ intentId }) => {
            const charges = await stripe.charges.list({ payment_intent: intentId });
            assert.ok(charges.data.every(({ livemode }) => !livemode));
            return charges.data.filter(({ status }) => status === 'succeeded').length;
        }));
        assert.ok(counts.every((count) => count === 1));
        return counts.reduce((total, count) => total + count, 0);
    }

    const beforeReplay = await chargeCount();
    const retriesPerEvent = 5;
    await Promise.all(deliveries.flatMap((event) =>
        Array.from({ length: retriesPerEvent }, () => deliver(event))));
    const afterReplay = await chargeCount();
    const replayedOrders = await terminalOrders(deliveries);
    for (const refunded of replayedOrders.filter(({ status }) => status === 'refunded')) {
        await verifyRefund(refunded);
    }

    console.log(JSON.stringify({
        checkoutEvents: 'simulated signed deliveries for genuine Stripe sandbox PaymentIntents',
        exhaustion,
        reservationRelease: { startingStock: 1, finalStock: 1, refund: 'succeeded', elapsedMs },
        refundsSucceeded: 4,
        paymentAttempts: deliveries.length,
        replayRequests: deliveries.length * retriesPerEvent,
        chargesBeforeReplay: beforeReplay,
        chargesAfterReplay: afterReplay,
        duplicateChargesForTestIntents: afterReplay - deliveries.length,
    }, null, 2));
} finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db.databaseName === 'shopengine') {
        if (deliveries.length) await Order.deleteMany({
            user: userId, stripeSessionId: { $in: deliveries.map(({ sessionId }) => sessionId) },
            status: { $in: ['confirmed', 'refunded'] },
        });
        if (fixtureProducts.length) {
            const pending = await Order.exists({
                user: userId, status: { $nin: ['confirmed', 'refunded'] },
            });
            if (!pending) await Product.deleteMany({ _id: { $in: fixtureProducts } });
        }
    }
    await mongoose.disconnect();
}

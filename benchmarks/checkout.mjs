import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

import mongoose from 'mongoose';

const baselineCommit = 'dc905d8';
const rounds = 5;
const measuredOrders = 240;
const warmupOrders = 40;
const concurrency = 24;
const retryGroups = 40;
const attemptsPerGroup = 5;
const productPrice = 25;
const database = 'shopengine_benchmark_' + randomUUID().replaceAll('-', '');

assert.ok(process.env.MONGO_URL, 'Run against a MongoDB replica set');
assert.ok(process.env.SHOPENGINE_BENCHMARK_BASELINE, 'Provide the baseline controller as base64');
process.env.STRIPE_SECRET_KEY = 'sk_test_benchmark_stub_no_network';

const { default: Order } = await import('./Backend/Models/order.model.js');
const { default: Product } = await import('./Backend/Models/product.model.js');
const { stripe } = await import('./Backend/lib/stripe.js');
const current = await import('./Backend/controllers/payment.controller.js');
const { enqueuePaidCheckout, startOrderWorker } = await import('./Backend/services/order.service.js');

const source = Buffer.from(process.env.SHOPENGINE_BENCHMARK_BASELINE, 'base64').toString('utf8');
const baseline = await import('data:text/javascript;base64,' + Buffer.from(
    source.replaceAll(/from ['"](..\/[^'"]+)['"]/g, (_, path) =>
        'from ' + JSON.stringify(new URL(path, new URL('./Backend/controllers/', import.meta.url)).href)),
).toString('base64'));

const userId = new mongoose.Types.ObjectId();
let product;
let sessionCounter = 0;
const checkouts = new Map();

function checkout(id) {
    return {
        id,
        payment_status: 'paid',
        amount_total: productPrice * 100,
        metadata: {
            userId: String(userId),
            products: JSON.stringify([{ id: product.id, quantity: 1, price: productPrice }]),
        },
    };
}

function response() {
    return {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
    };
}

async function runConcurrent(tasks) {
    let next = 0;
    async function work() {
        while (next < tasks.length) await tasks[next++]();
    }
    await Promise.all(Array.from({ length: concurrency }, work));
}

function processBaseline(session) {
    return async () => {
        const res = response();
        await baseline.checkoutSuccessController({ body: { sessionId: session.id } }, res);
        assert.equal(res.code, 200);
    };
}

async function waitForOrders(ids, mode) {
    const filter = { stripeSessionId: { $in: ids } };
    if (mode === 'saga') filter.status = 'confirmed';
    const cutoff = performance.now() + 60_000;
    while (await Order.countDocuments(filter) !== ids.length) {
        if (performance.now() > cutoff) throw new Error('Timed out waiting for ' + mode + ' fulfillment');
        await delay(20);
    }
}

function makeSessions(prefix, count) {
    const sessions = Array.from({ length: count }, (_, index) => checkout(prefix + '_' + index));
    for (const session of sessions) checkouts.set(session.id, session);
    return sessions;
}

async function throughput(mode, prefix, count) {
    const sessions = makeSessions(prefix, count);
    const before = performance.now();
    await runConcurrent(sessions.map((session) => mode === 'saga'
        ? () => enqueuePaidCheckout(session) : processBaseline(session)));
    const accepted = performance.now();
    await waitForOrders(sessions.map((session) => session.id), mode);
    const elapsed = performance.now() - before;
    return {
        elapsedMs: Math.round(elapsed),
        ordersPerSecond: Number((count * 1000 / elapsed).toFixed(2)),
        acceptancePerSecond: Number((count * 1000 / (accepted - before)).toFixed(2)),
    };
}

async function checkoutRetries(controller) {
    const providerKeys = new Map();
    let providerCreations = 0;
    stripe.checkout.sessions.create = async (params, options) => {
        const idempotencyKey = options?.idempotencyKey;
        if (idempotencyKey && providerKeys.has(idempotencyKey)) return providerKeys.get(idempotencyKey);
        providerCreations++;
        const session = {
            url: 'https://example.test/checkout/' + ++sessionCounter,
            amount_total: params.line_items[0].price_data.unit_amount * params.line_items[0].quantity,
        };
        if (idempotencyKey) providerKeys.set(idempotencyKey, session);
        return session;
    };
    const tasks = Array.from({ length: retryGroups * attemptsPerGroup }, (_, index) => async () => {
        const group = index % retryGroups;
        const res = response();
        await controller.createCheckoutSession({
            body: { products: [{ _id: product.id, name: product.name, price: productPrice, image: product.image, quantity: 1 }] },
            user: { _id: userId, id: String(userId) },
            get: (header) => header === 'Idempotency-Key' ? 'benchmark-attempt-' + group : undefined,
        }, res);
        assert.equal(res.code ?? 200, 200);
        assert.ok(res.body.url);
    });
    await runConcurrent(tasks);
    return { requests: tasks.length, uniqueAttempts: retryGroups, sessionsCreated: providerCreations, extraSessions: providerCreations - retryGroups };
}

async function orderRetries(mode) {
    const sessions = makeSessions(mode + '_retry', retryGroups);
    const ids = sessions.map((session) => session.id);
    const precedingStock = (await Product.findById(product.id)).stock;
    await runConcurrent(Array.from({ length: retryGroups * attemptsPerGroup }, (_, index) => {
        const session = sessions[index % retryGroups];
        return mode === 'saga' ? () => enqueuePaidCheckout(session) : processBaseline(session);
    }));
    await waitForOrders(ids, mode);
    const orders = await Order.countDocuments({ stripeSessionId: { $in: ids } });
    const stockChanges = precedingStock - (await Product.findById(product.id)).stock;
    if (mode === 'saga') assert.equal(stockChanges, retryGroups);
    return { requests: retryGroups * attemptsPerGroup, uniqueSessions: retryGroups, orders, duplicateOrders: orders - retryGroups, stockChanges };
}

try {
    await mongoose.connect(process.env.MONGO_URL, { dbName: database });
    await Order.init();
    await Product.init();
    product = await Product.create({
        name: 'Benchmark sneaker', description: 'Benchmark fixture', category: 'benchmark',
        price: productPrice, image: 'https://example.test/product.jpg', stock: 10_000,
    });
    stripe.checkout.sessions.retrieve = async (id) => {
        assert.ok(checkouts.has(id), 'All Stripe calls must use benchmark fixtures');
        return checkouts.get(id);
    };
    startOrderWorker();

    const sessionRetries = { baseline: await checkoutRetries(baseline), saga: await checkoutRetries(current) };
    const replay = { baseline: await orderRetries('baseline'), saga: await orderRetries('saga') };
    await throughput('baseline', 'baseline_warm', warmupOrders);
    await throughput('saga', 'saga_warm', warmupOrders);
    const trials = { baseline: [], saga: [] };
    for (let round = 0; round < rounds; round++) {
        const modes = round % 2 === 0 ? ['baseline', 'saga'] : ['saga', 'baseline'];
        for (const mode of modes) {
            trials[mode].push(await throughput(mode, mode + '_round_' + round, measuredOrders));
        }
    }
    console.log(JSON.stringify({ baselineCommit, rounds, measuredOrders, concurrency, warmupOrders, sessionRetries, replay, trials }, null, 2));
} finally {
    if (mongoose.connection.db?.databaseName === database) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
}

import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.STRIPE_SECRET_KEY = 'sk_test_shopengine_unit';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_shopengine_unit';

const { stripeWebhook, checkoutSuccessController, createCheckoutSession } = await import('../Backend/controllers/payment.controller.js');
const { stripe } = await import('../Backend/lib/stripe.js');
const { default: Order } = await import('../Backend/Models/order.model.js');
const { default: Product } = await import('../Backend/Models/product.model.js');

function response() {
    return {
        status(code) { this.code = code; return this; },
        sendStatus(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
    };
}

const checkout = {
    id: 'cs_test_shopengine',
    payment_status: 'paid',
    payment_intent: 'pi_shopengine',
    amount_total: 2500,
    metadata: {
        userId: '507f1f77bcf86cd799439011',
        products: JSON.stringify([{ id: '507f1f77bcf86cd799439012', quantity: 1, price: 25 }]),
    },
};

function webhookRequest(type, object) {
    const payload = JSON.stringify({ id: 'evt_test', type, data: { object } });
    const signature = stripe.webhooks.generateTestHeaderString({
        payload, secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    return { body: Buffer.from(payload), get: () => signature };
}

test('invalid webhook signatures cannot enqueue an order', async (context) => {
    const upsert = context.mock.method(Order, 'findOneAndUpdate');
    const res = response();
    await stripeWebhook({ body: Buffer.from('{}'), get: () => 'bad-signature' }, res);
    assert.equal(res.code, 400);
    assert.equal(upsert.mock.callCount(), 0);
});

test('paid checkout webhook variants use the same insert-only order key', async (context) => {
    const upsert = context.mock.method(Order, 'findOneAndUpdate', async () => ({}));
    const unpaid = response();
    await stripeWebhook(webhookRequest('checkout.session.completed', {
        ...checkout, payment_status: 'unpaid',
    }), unpaid);
    assert.equal(unpaid.code, 200);
    assert.equal(upsert.mock.callCount(), 0);

    for (const type of ['checkout.session.completed', 'checkout.session.async_payment_succeeded']) {
        const res = response();
        await stripeWebhook(webhookRequest(type, checkout), res);
        assert.equal(res.code, 200);
    }
    assert.equal(upsert.mock.callCount(), 2);
    for (const { arguments: [filter, update, options] } of upsert.mock.calls) {
        assert.deepEqual(filter, { stripeSessionId: checkout.id });
        assert.deepEqual(Object.keys(update), ['$setOnInsert']);
        assert.equal(update.$setOnInsert.status, 'queued');
        assert.equal(options.upsert, true);
    }
});

test('a signed-in customer cannot finalize another customer’s Checkout Session', async (context) => {
    context.mock.method(Order, 'findOne', async () => null);
    context.mock.method(stripe.checkout.sessions, 'retrieve', async () => checkout);
    const upsert = context.mock.method(Order, 'findOneAndUpdate');
    const res = response();
    await checkoutSuccessController({ body: { sessionId: checkout.id }, user: { id: 'other' } }, res);
    assert.equal(res.code, 404);
    assert.equal(upsert.mock.callCount(), 0);
});

test('checkout uses catalog prices and forwards a stable user-scoped retry key', async (context) => {
    const user = { id: checkout.metadata.userId };
    const product = { id: '507f1f77bcf86cd799439012', name: 'Test item', stock: 2, price: 25 };
    context.mock.method(Product, 'find', () => ({ sort: async () => [product] }));
    const create = context.mock.method(stripe.checkout.sessions, 'create', async () => ({
        url: 'https://example.com/checkout', amount_total: 5000,
    }));
    const req = {
        user,
        get: () => 'same-attempt',
        body: { products: [{ _id: product.id, quantity: 2, price: 0.01 }] },
    };
    await createCheckoutSession(req, response());
    await createCheckoutSession(req, response());
    assert.equal(create.mock.callCount(), 2);
    for (const { arguments: [params, options] } of create.mock.calls) {
        assert.equal(params.line_items[0].price_data.unit_amount, 2500);
        assert.equal(options.idempotencyKey, 'shopengine-checkout-' + user.id + '-same-attempt');
    }
});

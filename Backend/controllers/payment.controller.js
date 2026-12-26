import mongoose from 'mongoose';
import Coupon from '../Models/coupon.model.js';
import Order from '../Models/order.model.js';
import Product from '../Models/product.model.js';
import { stripe } from '../lib/stripe.js';
import { enqueuePaidCheckout } from '../services/order.service.js';

export async function createCheckoutSession(req, res) {
    try {
        const { products, couponCode } = req.body;
        const attempt = req.get('Idempotency-Key');
        if (attempt && !/^[a-zA-Z0-9_-]{1,80}$/.test(attempt)) {
            return res.status(400).json({ message: 'Invalid checkout attempt key' });
        }
        if (!Array.isArray(products) || !products.length || products.length > 100) {
            return res.status(400).json({ message: 'Invalid cart' });
        }
        if (couponCode != null && typeof couponCode !== 'string') {
            return res.status(400).json({ message: 'Invalid coupon code' });
        }
        const quantities = new Map();
        for (const item of products) {
            if (!mongoose.isObjectIdOrHexString(item?._id) ||
                !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
                return res.status(400).json({ message: 'Invalid cart item' });
            }
            const id = item._id.toLowerCase();
            const quantity = (quantities.get(id) ?? 0) + item.quantity;
            if (quantity > 999) return res.status(400).json({ message: 'Invalid item quantity' });
            quantities.set(id, quantity);
        }

        const items = await Product.find({ _id: { $in: [...quantities.keys()] } }).sort({ _id: 1 });
        const productsById = new Map(items.map((item) => [item.id, item]));
        const stockIssues = [];
        for (const [id, requested] of quantities) {
            const item = productsById.get(id);
            if (item && (item.stock == null || item.stock >= requested)) continue;
            const cartItem = req.user.cartItems?.find((entry) => String(entry.product ?? entry._id) === id);
            stockIssues.push({
                productId: id, name: item?.name ?? cartItem?.name ?? 'Unavailable product',
                requested, available: item?.stock ?? 0,
            });
        }
        if (stockIssues.length) {
            const message = stockIssues.map(({ name, available }) =>
                available > 0 ? name + ' has only ' + available + ' left' : name + ' is out of stock',
            ).join('. ');
            return res.status(409).json({ message, stockIssues });
        }

        const userId = req.user.id;
        const key = attempt && 'shopengine-checkout-' + userId + '-' + attempt;
        const coupon = couponCode && await Coupon.findOne({
            code: couponCode, userId, isActive: true, expirationDate: { $gt: new Date() },
        });
        if (couponCode && !coupon) return res.status(409).json({ message: 'This coupon is unavailable' });

        const metadata = {
            userId,
            couponCode: coupon?.code ?? '',
            products: JSON.stringify(items.map((item) => ({
                id: item.id, quantity: quantities.get(item.id), price: item.price,
            }))),
        };
        if (metadata.products.length > 500) {
            return res.status(400).json({ message: 'Too many distinct items for one checkout' });
        }

        const discounts = [];
        if (coupon) {
            const discount = await stripe.coupons.create({
                percent_off: coupon.discountPercentage,
                duration: 'once',
            }, key ? { idempotencyKey: key + '-coupon' } : undefined);
            discounts.push({ coupon: discount.id });
        }

        const checkout = await stripe.checkout.sessions.create({
            payment_method_types: ['card', 'amazon_pay'],
            line_items: items.map((item) => ({
                price_data: {
                    currency: 'usd',
                    product_data: { name: item.name, images: item.image ? [item.image] : [] },
                    unit_amount: Math.round(item.price * 100),
                },
                quantity: quantities.get(item.id),
            })),
            mode: 'payment',
            success_url: process.env.CLIENT_URL + '/purchase-success?session_id={CHECKOUT_SESSION_ID}',
            cancel_url: process.env.CLIENT_URL + '/purchase-cancel',
            discounts,
            metadata,
        }, key ? { idempotencyKey: key } : undefined);
        res.json({ url: checkout.url, totalAmount: checkout.amount_total / 100 });
    } catch (error) {
        console.error('Checkout creation', error.message);
        if (error.type === 'StripeIdempotencyError') {
            return res.status(409).json({ message: 'Checkout changed. Start a new checkout.' });
        }
        res.status(500).json({ message: 'Unable to start checkout' });
    }
}

export async function checkoutSuccessController(req, res) {
    const { sessionId } = req.body;
    if (typeof sessionId !== 'string' || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
        return res.status(400).json({ message: 'Invalid Checkout Session ID' });
    }
    try {
        let order = await Order.findOne({ stripeSessionId: sessionId, user: req.user.id });
        if (!order) {
            const checkout = await stripe.checkout.sessions.retrieve(sessionId);
            if (checkout.metadata?.userId !== req.user.id) {
                return res.status(404).json({ message: 'Checkout not found' });
            }
            order = await enqueuePaidCheckout(checkout);
        }
        if (!order) return res.status(202).json({ status: 'awaiting_payment' });
        const status = {
            stock_reserved: 'queued',
            release_pending: 'queued',
        }[order.status] ?? order.status ?? 'confirmed';
        const processing = ['queued', 'refund_pending'].includes(status);
        return res.status(processing ? 202 : 200).json({
            status, orderId: order.id, success: status === 'confirmed',
        });
    } catch (error) {
        console.error('Checkout status', error.message);
        res.status(500).json({ message: 'Unable to check order status' });
    }
}

export async function stripeWebhook(req, res) {
    if (!process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(503);
    let event;
    try {
        event = stripe.webhooks.constructEvent(
            req.body, req.get('Stripe-Signature'), process.env.STRIPE_WEBHOOK_SECRET,
        );
    } catch {
        return res.status(400).json({ message: 'Invalid webhook signature' });
    }
    try {
        if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
            await enqueuePaidCheckout(event.data.object);
        }
        return res.sendStatus(200);
    } catch (error) {
        console.error('Stripe webhook processing', error.message);
        return res.sendStatus(500);
    }
}

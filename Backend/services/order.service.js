import mongoose from 'mongoose';
import Order from '../Models/order.model.js';
import Product from '../Models/product.model.js';
import Coupon from '../Models/coupon.model.js';
import { stripe } from '../lib/stripe.js';

class FulfillmentConflict extends Error {}

export async function enqueuePaidCheckout(checkout) {
    if (!['paid', 'no_payment_required'].includes(checkout.payment_status)) return null;
    const { userId, products, couponCode } = checkout.metadata ?? {};
    if (!userId || !products) return null;

    const filter = { stripeSessionId: checkout.id };
    try {
        return await Order.findOneAndUpdate(filter, {
            $setOnInsert: {
                user: userId,
                products: JSON.parse(products).map(({ id, quantity, price }) => ({
                    product: id, quantity, price,
                })),
                totalAmount: checkout.amount_total / 100,
                paymentIntentId: checkout.payment_intent,
                couponCode,
                status: 'queued',
                nextAttemptAt: new Date(),
                createdAt: new Date(),
                updatedAt: new Date(),
            },
        }, { upsert: true, returnDocument: 'after', timestamps: false, setDefaultsOnInsert: false });
    } catch (error) {
        if (error.code !== 11000) throw error;
        const existing = await Order.findOne(filter);
        if (!existing) throw error;
        return existing;
    }
}

function refundOrCancel(order) {
    return order.paymentIntentId ? 'refund_pending' : 'cancelled';
}

async function reserveStock(order) {
    try {
        await mongoose.connection.transaction(async (session) => {
            const filter = { _id: order.id, status: 'queued' };
            const claimed = await Order.updateOne(filter, {
                $set: { status: 'stock_reserved', nextAttemptAt: new Date() },
            }, { session });
            if (!claimed.modifiedCount) return;

            const reservation = [];
            for (const item of order.products) {
                if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
                    throw new FulfillmentConflict('Invalid order quantity');
                }
                const allocated = await Product.updateOne(
                    { _id: item.product, stock: { $gte: item.quantity } },
                    { $inc: { stock: -item.quantity } },
                    { session },
                );
                if (allocated.modifiedCount) {
                    reservation.push({ product: item.product, quantity: item.quantity });
                    continue;
                }
                // Existing products can be sold without stock tracking until configured.
                const untracked = await Product.exists({ _id: item.product, stock: null }).session(session);
                if (!untracked) throw new FulfillmentConflict('Insufficient stock');
            }

            await Order.updateOne({ _id: order.id }, {
                $set: { reservedStock: reservation },
            }, { session });
        });
    } catch (error) {
        if (!(error instanceof FulfillmentConflict)) throw error;
        await Order.updateOne({ _id: order.id, status: 'queued' }, {
            $set: {
                status: refundOrCancel(order),
                fulfillmentFailure: error.message,
                nextAttemptAt: new Date(),
            },
        });
    }
}

async function confirmOrder(order) {
    try {
        await mongoose.connection.transaction(async (session) => {
            const claimed = await Order.updateOne({ _id: order.id, status: 'stock_reserved' }, {
                $set: { status: 'confirmed' },
                $unset: { reservedStock: 1, nextAttemptAt: 1 },
            }, { session });
            if (!claimed.modifiedCount) return;

            if (order.couponCode) {
                const consumed = await Coupon.updateOne(
                    { userId: order.user, code: order.couponCode, isActive: true },
                    { $set: { isActive: false } },
                    { session },
                );
                if (!consumed.modifiedCount) throw new FulfillmentConflict('Coupon already used or replaced');
            }

            if (order.totalAmount >= 200) {
                await Coupon.updateOne({ userId: order.user }, {
                    $setOnInsert: { userId: order.user },
                    $set: {
                        code: 'GIFT' + order.id.toUpperCase(),
                        discountPercentage: 30,
                        expirationDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
                        isActive: true,
                    },
                }, { upsert: true, session });
            }
        });
    } catch (error) {
        if (!(error instanceof FulfillmentConflict)) throw error;
        await Order.updateOne({ _id: order.id, status: 'stock_reserved' }, {
            $set: {
                status: 'release_pending',
                fulfillmentFailure: error.message,
                nextAttemptAt: new Date(),
            },
        });
    }
}

async function releaseStock(order) {
    await mongoose.connection.transaction(async (session) => {
        const claimed = await Order.updateOne({ _id: order.id, status: 'release_pending' }, {
            $set: { status: refundOrCancel(order), nextAttemptAt: new Date() },
            $unset: { reservedStock: 1 },
        }, { session });
        if (!claimed.modifiedCount) return;

        for (const item of order.reservedStock) {
            await Product.updateOne(
                { _id: item.product },
                { $inc: { stock: item.quantity } },
                { session },
            );
        }
    });
}

async function refundPayment(order) {
    let refund;
    if (order.refundId) {
        refund = await stripe.refunds.retrieve(order.refundId);
    } else {
        // Reconcile a refund created before a worker restart or failed database write.
        for await (const existing of stripe.refunds.list({ payment_intent: order.paymentIntentId })) {
            if (existing.metadata?.shopengine_order === order.id) {
                refund = existing;
                break;
            }
        }
        refund ??= await stripe.refunds.create({
            payment_intent: order.paymentIntentId,
            metadata: { shopengine_order: order.id },
        }, { idempotencyKey: 'shopengine-refund-' + order.id });
    }

    const status = {
        succeeded: 'refunded', failed: 'refund_review', canceled: 'refund_review',
        requires_action: 'refund_review',
    }[refund.status] ?? 'refund_pending';
    await Order.updateOne({ _id: order.id, status: 'refund_pending' }, {
        $set: { refundId: refund.id, status, nextAttemptAt: new Date(Date.now() + 60_000) },
    });
}

export function startOrderWorker() {
    async function tick() {
        try {
            const order = await Order.findOneAndUpdate({
                status: { $in: ['queued', 'stock_reserved', 'release_pending', 'refund_pending'] },
                nextAttemptAt: { $lte: new Date() },
            }, {
                $set: { nextAttemptAt: new Date(Date.now() + 60_000) },
            }, { returnDocument: 'after', sort: { nextAttemptAt: 1 }, timestamps: false });
            if (order?.status === 'queued') await reserveStock(order);
            if (order?.status === 'stock_reserved') await confirmOrder(order);
            if (order?.status === 'release_pending') await releaseStock(order);
            if (order?.status === 'refund_pending') {
                try {
                    await refundPayment(order);
                } catch (error) {
                    if (error.type !== 'StripeInvalidRequestError') throw error;
                    await Order.updateOne({ _id: order.id, status: 'refund_pending' }, {
                        $set: { status: 'refund_review' },
                    });
                    console.error('Stripe refund requires review', order.id, error.message);
                }
            }
            return order ? 0 : 1000;
        } catch (error) {
            console.error('Order worker', error.message);
            return 1000;
        }
    }

    async function run() {
        const delay = await tick();
        setTimeout(run, delay).unref();
    }
    void run();
}

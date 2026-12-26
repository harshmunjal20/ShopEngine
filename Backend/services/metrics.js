import Order from '../Models/order.model.js';

const responseCounts = new Map();
const orderStatuses = ['queued', 'stock_reserved', 'confirmed', 'release_pending', 'refund_pending', 'refunded', 'refund_review', 'cancelled'];

export function countApiResponses(req, res, next) {
    res.once('finish', () => {
        const status = res.statusCode;
        responseCounts.set(status, (responseCounts.get(status) ?? 0) + 1);
    });
    next();
}

export async function metrics(req, res) {
    const orders = await Order.aggregate([
        { $group: { _id: { $ifNull: ['$status', 'confirmed'] }, count: { $sum: 1 } } },
    ]);
    const byStatus = new Map(orders.map(({ _id, count }) => [_id, count]));
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8').send([
        '# HELP shopengine_http_responses_total Completed API responses by status code.',
        '# TYPE shopengine_http_responses_total counter',
        ...[...responseCounts].map(([status, count]) => 'shopengine_http_responses_total{status="' + status + '"} ' + count),
        '# HELP shopengine_orders Orders currently in each fulfillment state.',
        '# TYPE shopengine_orders gauge',
        ...orderStatuses.map((status) => 'shopengine_orders{status="' + status + '"} ' + (byStatus.get(status) ?? 0)),
        '',
    ].join('\n'));
};
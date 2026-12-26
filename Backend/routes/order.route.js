import express from 'express';
import Order from '../Models/order.model.js';
import { protectRoute } from '../middlewares/auth.middleware.js';

const router = express.Router();
const pageSize = 20;

router.get('/', protectRoute, async (req, res) => {
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(Number.MAX_SAFE_INTEGER / pageSize)) {
        return res.status(400).json({ message: 'Invalid order history page' });
    }

    const orders = await Order.find({ user: req.user._id })
        .select('products totalAmount status createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize + 1)
        .populate('products.product', 'name')
        .lean();

    res.set('Cache-Control', 'private, no-store').json({
        orders: orders.slice(0, pageSize),
        hasNext: orders.length > pageSize,
    });
});

export default router;

import mongoose from 'mongoose';
import Product from '../Models/product.model.js';
import User from '../Models/user.model.js';

const productIdOf = (item) => String(item.product ?? item._id);

export async function getCartProducts(req, res) {
    const items = req.user.cartItems;
    const products = await Product.find({ _id: { $in: items.map(productIdOf) } }).lean();
    const byId = new Map(products.map((product) => [String(product._id), product]));
    res.json(items.map((item) => {
        const id = productIdOf(item);
        const product = byId.get(id) ?? {
            _id: id, name: item.name ?? 'Unavailable product',
            price: 0, stock: 0, unavailable: true,
        };
        return { ...product, quantity: item.quantity };
    }));
}

async function changeCart(req, res, operation, productId, quantity) {
    if (operation !== 'clear' && !mongoose.isObjectIdOrHexString(productId)) {
        return res.status(400).json({ message: 'Invalid product ID' });
    }
    if (operation === 'set' && (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 999)) {
        return res.status(400).json({ message: 'Quantity must be a whole number from 0 to 999' });
    }

    const id = productId?.toLowerCase();
    const result = await mongoose.connection.transaction(async (session) => {
        const user = await User.findById(req.user._id).select('cartItems').session(session);
        if (!user) return { code: 404, body: { message: 'Cart not found' } };

        const existing = user.cartItems.find((item) => productIdOf(item) === id);
        if (operation === 'set' && !existing) {
            return { code: 404, body: { message: 'Item not found in your cart' } };
        }
        const nextQuantity = operation === 'add' ? (existing?.quantity ?? 0) + 1 : quantity;

        if (operation === 'clear') user.cartItems = [];
        else if (operation === 'remove' || nextQuantity === 0) {
            user.cartItems = user.cartItems.filter((item) => productIdOf(item) !== id);
        } else {
            let product;
            if (nextQuantity > (existing?.quantity ?? 0)) {
                product = await Product.findById(id).select('name stock').session(session);
                const name = product?.name ?? existing?.name ?? 'This product';
                if (!product || product.stock === 0) {
                    return { code: 409, body: { message: name + ' is out of stock', available: 0 } };
                }
                const limit = Math.min(product.stock ?? 999, 999);
                if (nextQuantity > limit) {
                    return { code: 409, body: { message: name + ' has a limit of ' + limit + ' per cart', available: limit } };
                }
            }

            if (existing) existing.quantity = nextQuantity;
            else user.cartItems.push({ product: id, name: product.name, quantity: nextQuantity });
        }

        await User.updateOne({ _id: user._id }, { $set: { cartItems: user.cartItems } }, { session });
        return { code: 200, body: user.cartItems };
    });
    return res.status(result.code).json(result.body);
}

export function addToCart(req, res) {
    return changeCart(req, res, 'add', req.body.productId);
}

export function removeAllFromCart(req, res) {
    const { productId } = req.body ?? {};
    return changeCart(req, res, productId == null ? 'clear' : 'remove', productId);
}

export function updateQuantity(req, res) {
    return changeCart(req, res, 'set', req.params.id, req.body.quantity);
}

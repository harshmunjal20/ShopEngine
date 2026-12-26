import Mongoose from 'mongoose';

const orderSchema = new Mongoose.Schema (
    {
        user : {
            type : Mongoose.Schema.Types.ObjectId,
            ref : "User",
            required : true
        }, // owner of this order is the user
        products : [
            {
                product : {
                    type : Mongoose.Schema.Types.ObjectId,
                    ref : 'Product',
                    required : true
                },
                quantity : {
                    type : Number,
                    required : true
                },
                price : {
                    type : Number,
                    required : true,
                    min : 0
                }
            }
        ], // array of products
        totalAmount : {
            type : Number,
            required : true,
            min : 0
        },
        stripeSessionId : {
            type : String,
            unique : true
        },
        status: {
            type: String,
            enum: ['queued', 'stock_reserved', 'confirmed', 'release_pending', 'refund_pending', 'refunded', 'refund_review', 'cancelled'],
        },
        nextAttemptAt: Date,
        paymentIntentId: String,
        refundId: String,
        couponCode: String,
        reservedStock: [{
            _id: false,
            product: Mongoose.Schema.Types.ObjectId,
            quantity: Number,
        }],
        fulfillmentFailure: String,
    },
    {timestamps : true}
);

orderSchema.index({ status: 1, nextAttemptAt: 1 });
orderSchema.index({ user: 1, createdAt: -1, _id: -1 });

const Order = Mongoose.model('Order', orderSchema); // first argument is the name of the model and second is the schema that we have created above
export default Order;

import {motion} from 'framer-motion';
import {Link} from 'react-router-dom';
import {useCartStore} from '../stores/useCartStore.js';
import {MoveRight} from 'lucide-react';
import {useRef, useState} from 'react';
import axios from '../lib/axios.js';

// const stripePromise = loadStripe("pk_test_51TCVZh2UJcHAIzHJtM8rI8MeqW1j3WhUfnKQmaYd2PJNg7pjkiZRUb5tayPvfk8JpPOSf60HKLBwIl4bh4nvDdl200VdiXrXW0");

const OrderSummary = () => {
   const {total, subTotal, coupon, isCouponApplied, cart, getCartItems} = useCartStore();
   const attempt = useRef(null);
   const submitting = useRef(false);
   const [checkoutError, setCheckoutError] = useState('');
   const [isSubmitting, setIsSubmitting] = useState(false);
   const stockIssues = cart.filter((item) => item.stock != null && item.quantity > item.stock);

   const savings = subTotal - total;
   const formattedSubTotal = subTotal.toFixed(2); // to two decimal points
   const formattedTotal = total.toFixed(2);
   const formattedSavings = savings.toFixed(2); 

   const handlePayment = async () => {
      if (submitting.current || stockIssues.length) return;
      submitting.current = true;
      setIsSubmitting(true);
      setCheckoutError('');
      const body = {
         products: cart.map(({ _id, quantity }) => ({ _id, quantity })),
         couponCode: isCouponApplied ? coupon?.code : null,
      };
      const fingerprint = JSON.stringify(body);
      if (attempt.current?.fingerprint !== fingerprint) {
         attempt.current = { fingerprint, key: crypto.randomUUID() };
      }
      try {
         const { data } = await axios.post('api/payments/create-checkout-session', body, {
            headers: { 'Idempotency-Key': attempt.current.key },
         });
         window.location.assign(data.url);
      }
      catch (error) {
         if (error.response?.status === 409) attempt.current = null;
         if (error.response?.data?.stockIssues?.length) {
            if (!await getCartItems()) setCheckoutError(error.response.data.message);
         } else {
            setCheckoutError(error.response?.data?.message ?? 'Unable to start checkout. Try again.');
         }
         submitting.current = false;
         setIsSubmitting(false);
      }
   }
   return (
      <motion.div
         className='space-y-4 rounded-lg border border-gray-700 bg-gray-800 p-4 shadow-sm sm:p-6'
         initial = {{opacity : 0, y : 20}}
         animate = {{opacity : 1, y : 0}}
         transition = {{duration : 0.5}}
         >
            <p className='text-xl font-semibold text-emerald-400'>Order Summary</p>

            <div className='space-y-4'>
               <div className='space-y-2'>
                  {/* we used dl, dt instead of div because => better accessibility (screen readers) , more semantic (better html meaning) */}
                  <dl className='flex items-center justify-between gap-4'>
                     <dt className='text-base font-normal text-gray-300'>Original price</dt>
                     <dd className='text-base font-medium text-white'>${formattedSubTotal}</dd>
                  </dl>

                 {savings > 0 &&  
                     (<dl className='flex items-center justify-between gap-4'>
                        <dt className='text-base font-normal text-gray-300'>Savings</dt>
                        <dd className='text-base font-medium text-emerald-400'>-${formattedSavings}</dd>
                     </dl>)
                  }

                  {/*Also we would like to show coupon if any coupon being applied */}
                  {coupon && isCouponApplied && (
                     <dl className='flex items-center justify-between gap-4'>
                        <dt className='text-base font-normal text-gray-300'>Coupon ({coupon.code}) </dt>
                        <dd className='text-base font-medium text-emerald-400'>-{coupon.discountPercentage}%</dd>
                     </dl>
                  )}

                  <dl className='flex items-center justify-between gap-4 border-t border-gray-600 pt-2'>
                     <dt className='text-base font-bold text-white'>Total</dt>
                     <dd className='text-base font-bold text-emerald-400'>${formattedTotal}</dd>
                  </dl>
               </div>

               <motion.button 
                  className='flex w-full items-center justify-center rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-50'
                  whileHover={{scale : 1.05}}
                  whileTap = {{scale : 0.95}}
                  onClick = {handlePayment}
                  disabled={isSubmitting || stockIssues.length > 0}
               >
                  {isSubmitting ? 'Starting checkout…' : 'Proceed to Checkout'}
               </motion.button>
               {checkoutError && <p role='alert' className='text-sm text-red-400'>{checkoutError}</p>}
               {stockIssues.length > 0 && (
                  <ul role='alert' className='space-y-1 text-sm text-red-400'>
                     {stockIssues.map((item) => (
                        <li key={item._id}>{item.name} {item.stock === 0 ? 'is out of stock.' : `has only ${item.stock} left.`}</li>
                     ))}
                  </ul>
               )}

               <div className='flex items-center justify-center gap-2'>
                  <span className='text-sm font-normal text-gray-400'>or</span>
                  <Link 
                     to ='/'
                     className='inline-flex items-center gap-2 text-sm font-medium text-emerald-400 underline hover:text-emerald-300 hover:no-underline'
                  >
                     Continue Shopping
                     <MoveRight size={16}/>
                  </Link>
               </div>
            </div>
      </motion.div>
   )
}

export default OrderSummary;

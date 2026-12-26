import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import Confetti from 'react-confetti';
import axios from '../lib/axios.js';
import { useCartStore } from '../stores/useCartStore.js';

const messages = {
   awaiting_payment: 'Waiting for payment confirmation.',
   queued: 'Payment received. Your order is being processed.',
   refund_pending: 'We could not fulfill your order. Your refund is being processed.',
   refunded: 'We could not fulfill your order. Your payment was refunded.',
   refund_review: 'Your refund needs review. Contact support with your order number.',
   cancelled: 'We could not fulfill your order.',
};

export default function PurchaseSuccessPage() {
   const [order, setOrder] = useState(null);
   const [error, setError] = useState(null);
   const [celebrating, setCelebrating] = useState(false);
   const clearCart = useCartStore((state) => state.clearCart);

   useEffect(() => {
      const sessionId = new URLSearchParams(window.location.search).get('session_id');
      const controller = new AbortController();
      let timer;

      async function checkOrder() {
         if (!sessionId) {
            setError('The checkout session was missing.');
            return;
         }
         try {
            const { data } = await axios.post('api/payments/checkout-success', { sessionId }, {
               signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setOrder(data);
            if (data.status === 'confirmed') {
               clearCart();
               if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                  let alreadyCelebrated = false;
                  try {
                     const key = `shopengine:celebrated:${data.orderId}`;
                     alreadyCelebrated = sessionStorage.getItem(key) === '1';
                     if (!alreadyCelebrated) sessionStorage.setItem(key, '1');
                  } catch {
                     // A session with storage disabled can still show the celebration.
                  }
                  if (!alreadyCelebrated) setCelebrating(true);
               }
            }
            if (['awaiting_payment', 'queued', 'refund_pending'].includes(data.status)) {
               timer = setTimeout(checkOrder, 2500);
            }
         } catch {
            if (!controller.signal.aborted) setError('Order status is unavailable. Reload to check again.');
         }
      }

      void checkOrder();
      return () => {
         controller.abort();
         clearTimeout(timer);
      };
   }, [clearCart]);

   const confirmed = order?.status === 'confirmed';

   return (
      <main className='flex min-h-screen items-center justify-center px-4'>
         {celebrating && confirmed && (
            <div aria-hidden='true' className='pointer-events-none fixed inset-0 z-50 overflow-hidden motion-reduce:hidden'>
               <Confetti
                  numberOfPieces={160}
                  recycle={false}
                  colors={['#34d399', '#6ee7b7', '#fbbf24', '#60a5fa', '#f9a8d4']}
                  onConfettiComplete={() => setCelebrating(false)}
               />
            </div>
         )}
         <div className='w-full max-w-md space-y-4 rounded-lg bg-gray-800 p-8 text-center'>
            {confirmed && (
               <div className='mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-400'>
                  <CircleCheck aria-hidden='true' className='size-9' />
               </div>
            )}
            <h1 className='text-2xl font-bold text-emerald-400'>
               {confirmed ? 'Order confirmed' : 'Order status'}
            </h1>
            <p role='status' className='text-gray-300'>
               {error ?? messages[order?.status] ?? (order ? 'Thank you for your purchase.' : 'Checking your order…')}
            </p>
            {order?.orderId && <p className='text-sm text-gray-400'>Order {order.orderId}</p>}
            <div className='flex flex-wrap justify-center gap-x-4 gap-y-2 text-emerald-400'>
               {confirmed && <Link to='/account' className='hover:underline'>View orders</Link>}
               <Link to='/' className='hover:underline'>Continue shopping</Link>
            </div>
         </div>
      </main>
   );
}

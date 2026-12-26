import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from '../lib/axios.js';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const statusLabels = {
   queued: 'Processing',
   stock_reserved: 'Processing',
   confirmed: 'Confirmed',
   release_pending: 'Cancellation in progress',
   cancelled: 'Cancelled',
   refund_pending: 'Refund pending',
   refunded: 'Refunded',
   refund_review: 'Refund under review',
};

export default function AccountPage({ email }) {
   const [page, setPage] = useState(1);
   const [result, setResult] = useState(null);
   const [failedPage, setFailedPage] = useState(null);
   const [retry, setRetry] = useState(0);

   useEffect(() => {
      const controller = new AbortController();
      axios.get('/api/orders', { params: { page }, signal: controller.signal })
         .then(({ data }) => {
            if (!controller.signal.aborted) setResult({ ...data, page });
         })
         .catch(() => {
            if (!controller.signal.aborted) setFailedPage(page);
         });

      return () => controller.abort();
   }, [page, retry]);

   return (
      <main className='mx-auto max-w-3xl space-y-8 px-4 pb-12 pt-8 sm:px-6'>
         <header>
            <h1 className='text-3xl font-bold text-emerald-400'>Account</h1>
            <p className='mt-2 break-all text-gray-300'>{email}</p>
         </header>

         <section aria-labelledby='order-history' className='space-y-4'>
            <h2 id='order-history' className='text-xl font-semibold'>Order history</h2>
            {failedPage === page ? (
               <div role='alert' className='rounded-lg bg-gray-800 p-5 text-gray-200'>
                  <p>Couldn’t load your orders.</p>
                  <button type='button' onClick={() => { setFailedPage(null); setRetry(retry + 1); }}
                     className='mt-2 text-emerald-400 hover:underline'>
                     Try again
                  </button>
               </div>
            ) : result?.page !== page ? (
               <p role='status' className='text-gray-400'>Loading orders…</p>
            ) : result.orders.length === 0 ? (
               <div className='rounded-lg bg-gray-800 p-5'>
                  <p className='text-gray-300'>{page === 1 ? 'You haven’t placed an order yet.' : 'No orders on this page.'}</p>
                  {page === 1 && <Link to='/' className='mt-2 inline-block text-emerald-400 hover:underline'>Start shopping</Link>}
               </div>
            ) : (
               <ul className='space-y-3'>
                  {result.orders.map((order) => (
                     <li key={order._id} className='rounded-lg border border-gray-700 bg-gray-800 p-4 sm:p-5'>
                        <div className='flex flex-wrap justify-between gap-x-4 gap-y-1'>
                           <h3 className='text-sm font-semibold'>Order #{order._id.slice(-8).toUpperCase()}</h3>
                           <span className='text-sm text-emerald-400'>{statusLabels[order.status ?? 'confirmed'] ?? 'Processing'}</span>
                        </div>
                        {order.createdAt && <time dateTime={order.createdAt} className='text-sm text-gray-400'>{date.format(new Date(order.createdAt))}</time>}
                        <ul className='mt-3 space-y-1 text-sm text-gray-300'>
                           {order.products.map((item) => (
                              <li key={item._id} className='flex justify-between gap-3'>
                                 <span>{item.product?.name ?? 'Product unavailable'} × {item.quantity}</span>
                                 <span className='shrink-0'>{money.format(item.price * item.quantity)}</span>
                              </li>
                           ))}
                        </ul>
                        <div className='mt-3 flex justify-between gap-3 border-t border-gray-700 pt-3 text-sm font-semibold'>
                           <span>Order total</span>
                           <span>{money.format(order.totalAmount)}</span>
                        </div>
                     </li>
                  ))}
               </ul>
            )}

            {(page > 1 || result?.hasNext) && (
               <nav aria-label='Order history pages' className='flex items-center justify-between gap-3 text-sm'>
                  <button type='button' disabled={page === 1 || (result?.page !== page && failedPage !== page)}
                     onClick={() => { setFailedPage(null); setPage(page - 1); }}
                     className='rounded-md bg-gray-700 px-3 py-2 disabled:opacity-50'>Previous</button>
                  <span className='text-gray-400'>Page {page}</span>
                  <button type='button' disabled={result?.page !== page || !result.hasNext}
                     onClick={() => { setFailedPage(null); setPage(page + 1); }}
                     className='rounded-md bg-gray-700 px-3 py-2 disabled:opacity-50'>Next</button>
               </nav>
            )}
         </section>
      </main>
   );
}

import toast from 'react-hot-toast';
import {ShoppingCart} from 'lucide-react';
import {useUserStore} from '../stores/useUserStore.js';
import { useCartStore } from '../stores/useCartStore.js';

const ProductCard = ({product}) => {
   const {addToCart} = useCartStore();
   const {user} = useUserStore();
   const outOfStock = product.stock === 0;

   const handleAddToCart = () => {
      if (!user) {
         toast.error("Please login to add products to cart", {id : "login"}); // to stop user from keep spamming the add to cart we used the {id : 'login'} => configuration object to control toast behaviour => uses "login" as a unique id
         return;
      }
      else {
         addToCart(product);
      }
   }

   return (
      <div className='flex w-full relative flex-col overflow-hidden rounded-lg border border-gray-700 shadow-lg'>

         <div className='relative mx-3 mt-3 flex aspect-[4/5] overflow-hidden rounded-xl transition-transform duration-300 ease-in-out hover:scale-110'>
            <img className={`object-cover w-full h-full ${outOfStock ? 'grayscale' : ''}`} src={product.image} alt={product.name}/>
            <div className='absolute inset-0 bg-black bg-opacity-20'/>
            {outOfStock && (
               <span className='absolute left-3 top-3 rounded-md bg-gray-950 px-2.5 py-1 text-xs font-semibold text-white'>
                  Out of stock
               </span>
            )}
         </div>

         <div className='mt-4 px-5 pb-5'>
            <h5 className='text-2xl font-semibold tracking-tight text-white'>{product.name} </h5> 
            <div className='mt-2 mb-5 flex items-center justify-between'>
               <p>
                  <span className='text-3xl font-bold text-emerald-400'>${product.price}</span>
               </p>
            </div>
            {/* button to be able to add to cart*/}
            <button disabled={outOfStock} className='flex items-center justify-center rounded-lg bg-emerald-600 px-5 py-2.5 text-center text-sm font-medium text-white hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-50'
            onClick={handleAddToCart}>
               <ShoppingCart size={22} className='mr-2'/>
               {outOfStock ? 'Out of stock' : 'Add to cart'}
            </button>
         </div>
      </div>
   )
}

export default ProductCard;

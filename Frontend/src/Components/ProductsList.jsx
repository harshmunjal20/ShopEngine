import {motion} from 'framer-motion';
import {Trash, Star} from 'lucide-react';
import {useProductStore} from '../stores/useProductStore.js';

const ProductsList = () => {
   const {deleteProduct, toggleFeaturedProduct, updateStock, products} = useProductStore();
   // major optimisation => we have to use useEffect in the admin page because using it here will lead to the loading state and delays and empty products array => you can see by console.log(products) and using the useEffect here
   return (
      <motion.div
         className='bg-gray-800 shadow-lg rounded-lg overflow-hidden max-w-4xl mx-auto'
         initial={{opacity : 0, y : 20}}
         animate={{ opacity : 1, y : 0 }}
         transition={{duration : 0.8}}
      >

         <table className=' min-w-full divide-y divide-gray-700'>
            <thead className='bg-gray-700'>
               <tr>
                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Product
                  </th>

                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Price
                  </th>

                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Category
                  </th>
                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Stock
                  </th>

                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Featured
                  </th>

                  <th scope='col' className='px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider'>
                     Actions
                  </th>

               </tr>
            </thead>

               <tbody className='bg-gray-800 divide-y divide-gray-700'>
                  {products?.map((product) => (
                     <tr key = {product._id} className='hover:bg-gray-700'>
                        <td className='px-6 py-4 whitespace-nowrap'>
                           <div className='flex items-center'>
                              <div className='flex shrink-0 h-10 w-10'>
                                 <img className='h-10 w-10 rounded-full object-cover'
                                    src = {product.image}
                                    alt = {product.name}
                                 />
                              </div>
                              <div className='ml-4'>
                                 <div className='text-sm font-medium text-white'>{product.name}</div>
                              </div>
                           </div>
                        </td>

                        <td className='px-6 py-4 whitespace-nowrap'>
								   <div className='text-sm text-gray-300'>${product.price.toFixed(2)}</div>
							   </td>
                        <td className='px-6 py-4 whitespace-nowrap'>
                           <div className='text-sm text-gray-300'>{product.category}</div>
                        </td>
                        <td className='px-6 py-4'>
                           <form className='flex items-center gap-2' key={product.stock ?? 'untracked'} onSubmit={(event) => {
                              event.preventDefault();
                              const stock = Number(new FormData(event.currentTarget).get('stock'));
                              void updateStock(product, stock);
                           }}>
                              <input type='number' name='stock' min='0' step='1' required
                                 aria-label={`Stock for ${product.name}`} defaultValue={product.stock ?? ''}
                                 placeholder='Untracked' className='w-24 rounded bg-gray-900 px-2 py-1 text-white' />
                              <button type='submit' className='text-sm text-emerald-400'>Save</button>
                           </form>
                        </td>
                        <td className='px-6 py-4 whitespace-nowrap'>
                           <button
                              onClick={() => toggleFeaturedProduct(product._id)}
                              className={`p-1 rounded-full ${
                                 product.isFeatured ? "bg-yellow-400 text-gray-900" : "bg-gray-600 text-gray-300"
                              } hover:bg-yellow-500 transition-colors duration-200`}
                           >
                              <Star className='h-5 w-5' />
                           </button>
                        </td>
                        <td className='px-6 py-4 whitespace-nowrap text-sm font-medium'>
                           <button
                              onClick={() => deleteProduct(product._id)}
                              className='text-red-400 hover:text-red-300'
                           >
                              <Trash className='h-5 w-5' />
                           </button>
                        </td>
                     </tr>
                  ))}
               </tbody>
         </table>

      </motion.div>
   )
}

export default ProductsList;

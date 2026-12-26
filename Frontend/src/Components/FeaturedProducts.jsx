import React from 'react'
import {useState, useEffect} from 'react';
import {ShoppingCart, ChevronLeft, ChevronRight} from 'lucide-react';
import {useCartStore} from '../stores/useCartStore.js';

const FeaturedProducts = ({featuredProducts}) => {
   // now we should have state to keep track of its index
   const [currentIndex, setCurrentIndex] = useState(0);
   const [itemsPerPage, setItemsPerPage] = useState(4);
   const {addToCart} = useCartStore();

   useEffect(() => {
      const handleResize = () => {
         if (window.innerWidth < 640) setItemsPerPage(1);
         else if (window.innerWidth < 1024) setItemsPerPage(2);
         else if (window.innerWidth < 1280) setItemsPerPage(3);
         else setItemsPerPage(4);
      };
      handleResize();
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize); // cleanup => when component goes away (unmounts) cleanup means that listener exists only when needed
   },[]);

   const nextSlide = () => {
      setCurrentIndex((prevIndex) => prevIndex + itemsPerPage);
   };

   const prevSlide = () => {
      setCurrentIndex((prevIndex) => prevIndex - itemsPerPage); // also we will create diabled and enabled below :)
   }

   const isStartDisabled = currentIndex === 0;
   const isEndDisabled = (currentIndex + itemsPerPage) >= (featuredProducts?.length || 0);

  return (
    <div className='py-12'>
      <div className='container mx-auto px-4'>
         <h2 className='text-center text-5xl sm:text-6xl font-bold text-emerald-400 mb-4'>Featured</h2>
         <div className='relative'>
            <div className='overflow-hidden'>
               <div className='flex transition-transform duration-300 ease-in-out'
                  style={{transform : `translateX(-${currentIndex * (100 / itemsPerPage)}%)`}}
               > 
                  {/*(100 / itemsPerPage) is the width of one item */}
                  {featuredProducts?.map((product) => (
                     <div key ={product._id} className='w-full sm:w-1/2 lg:w-1/3 xl:w-1/4 flex-shrink-0 px-2'>
                        <div className='bg-white bg-opacity-10 backdrop-blur-sm rounded-lg shadow-lg overflow-hidden h-full transition-all duration-300 hover:shadow-xl border border-emerald-500/30'>
										<div className='relative overflow-hidden'>
											<img
												src={product.image}
												alt={product.name}
												className={`w-full aspect-[4/5] object-cover transition-transform duration-300 ease-in-out hover:scale-110 ${product.stock === 0 ? 'grayscale' : ''}`}
											/>
                                            {product.stock === 0 && (
                                                <span className='absolute left-3 top-3 rounded-md bg-gray-950 px-2.5 py-1 text-xs font-semibold text-white'>
                                                    Out of stock
                                                </span>
                                            )}
										</div>
										<div className='p-4'>
											<h3 className='text-lg font-semibold mb-2 text-white'>{product.name}</h3>
											<p className='text-emerald-300 font-medium mb-4'>
												${product.price.toFixed(2)}
											</p>
											<button
                                                disabled={product.stock === 0}
												onClick={() => addToCart(product)}
												className='w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2 px-4 rounded transition-colors duration-300 
												flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-50'
											>
												<ShoppingCart className='w-5 h-5 mr-2' />
												{product.stock === 0 ? 'Out of stock' : 'Add to Cart'}
											</button>
										</div>
									</div>
                     </div>
                  ))}
               </div>
            </div>

            <button 
               onClick={prevSlide}
               disabled={isStartDisabled}
               className={`absolute top-1/2 -left-4 transform -translate-y-1/2 p-2 rounded-full transition-colors duration-300 ${isStartDisabled ? "bg-gray-400 cursor-not-allowed " : "bg-emerald-600 hover:bg-emerald-500"}`}
            >
               <ChevronLeft className='w-6 h-6'/>
            </button>

            <button 
               onClick={nextSlide}
               disabled={isEndDisabled}
               className={`absolute top-1/2 -right-4 transform -translate-y-1/2 p-2 rounded-full transition-colors duration-300 ${isEndDisabled ? "bg-gray-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-500"}`}
            >
               <ChevronRight className='w-6 h-6' />
            </button>
         </div>
      </div>
    </div>
  )
}

export default FeaturedProducts;

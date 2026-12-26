import {create} from 'zustand';
import axios from '../lib/axios.js';
import {toast} from 'react-hot-toast';

export const useCartStore = create((set, get) => ({
   cart : [],
   coupon : null,
   total : 0,
   subTotal : 0,
   isCouponApplied : false,

   getMyCoupon : async() => {
      try {
         const response = await axios.get(`/api/coupons`);
         set({coupon : response.data})
      }
      catch (error) {
         console.error("Error fetching coupon", error);
      }
   },

   applyCoupon : async (code) => {
      try {
         const response = await axios.post(`api/coupons/validate`, {code});
         set({coupon : response.data, isCouponApplied : true});
         get().calculateTotals();
         toast.success("Coupon applied successfully");
      }
      catch (error) {
         toast.error(error.response?.data?.message  || 'Failed to apply coupon');
      }
   },

   removeCoupon : async () => {
      set({coupon : null, isCouponApplied : false});
      get().calculateTotals();
      toast.success("Coupon removed");
   },

   getCartItems : async () => {
      try {
         const res = await axios.get(`api/cart`); 
         set({cart : res.data});
         get().calculateTotals();
         return true;
      }
      catch (error) {
         toast.error(error.response?.data?.message || 'Unable to load your cart');
         return false;
      }
   }, // it's gonna give us all the different items in the cart by calling at the api endpoint

   removeFromCart : async (productId) => {
      await axios.delete(`api/cart`, {data : {productId}});
      set(prevState => ({cart : prevState.cart.filter((item) => item._id !== productId)}));
      get().calculateTotals();
   },
   // remove the coupon , delete the cart, reset the total amount
   clearCart : async () => {
      set({cart : [], total : 0, subTotal : 0, coupon : null, isCouponApplied : false})
   },

   updateQuantity : async (productId, quantity) => {
      try {
         await axios.put(`api/cart/${productId}`, { quantity });
         await get().getCartItems();
      } catch (error) {
         toast.error(error.response?.data?.message || 'Unable to update your cart');
         if (error.response?.status === 409) await get().getCartItems();
      }
   },

   addToCart : async (product) => {
      try {
         await axios.post(`api/cart`, {productId : product._id});
         await get().getCartItems();
         toast.success('Product added to cart');
      }
      catch (error) {
         toast.error(error.response?.data?.message || 'Unable to add this product');
         if (error.response?.status === 409) await get().getCartItems();
      }
   },

   calculateTotals : () => {
      const {cart, coupon} = get(); // get() will give us all the prevState details like cart, coupon etc.
      const subTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);// sum is accumulator and 0 is used to set sum = 0 initially
      let total = subTotal;

      if (coupon && get().isCouponApplied) {
         const discount = Math.round(total * (coupon.discountPercentage / 100));
         total -= discount;
      }

      set({ subTotal, total });
   }, // whenever we add something to the cart, we can call this function
}));

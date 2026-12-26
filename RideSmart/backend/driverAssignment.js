import {fail,pricingForRide} from './bookingRules.js';
import {originalEstimate,requestedFare} from './fareNegotiation.js';

// One driver can have only one accepted / in-progress booking.
export const activeDriverStatuses=['accepted','in_progress'];
export const activeDriverQuery=driver=>({driver,status:{$in:activeDriverStatuses}});

// Keep the existing per-booking lock in server.js. This extra lock protects
// two customers accepting the same driver's offers on different bookings.
export async function acceptDriverOffer({Ride,User,withRideLock,ride,customer,driver,expectedAmount}){
  const offer=ride.offers.find(o=>o.driver===driver);
  if(!offer)throw fail(400,'That offer is no longer available. Refresh bookings.');
  if(expectedAmount!==undefined&&offer.amount!==expectedAmount)throw fail(409,'The driver changed the offer. Review the new amount before accepting.');
  return withRideLock('driver:'+driver,async()=>{
    const account=await User.findOne({_id:driver,role:'driver',approved:true,online:true});
    if(!account)throw fail(409,'This driver is offline or unavailable. Choose another offer.');
    if(await Ride.exists(activeDriverQuery(driver)))
      throw fail(409,'This driver already has an active trip. Choose another offer or wait until the driver is free.');
    const price=await pricingForRide(Ride,ride,customer,offer.amount);
    const accepted=await Ride.findOneAndUpdate(
      {_id:ride._id,status:'requested',offers:{$elemMatch:{driver,amount:offer.amount}}},
      {$set:{driver,estimatedFare:originalEstimate(ride),requestedFare:requestedFare(ride),fare:offer.amount,status:'accepted',...price,payment:'unpaid'}},
      {new:true}
    );
    if(!accepted)throw fail(409,'Booking changed. Refresh and try again.');
    return accepted;
  });
}

import {validFare,pricingForRide,fail} from './bookingRules.js';

// Existing bookings did not have an estimate field. For a pending legacy
// booking, the original requested fare is the only known estimate.
export const originalEstimate=ride=>validFare(ride.estimatedFare)?ride.estimatedFare:
  ride.status==='requested'&&validFare(ride.fare)?ride.fare:null;
export const requestedFare=ride=>validFare(ride.requestedFare)?ride.requestedFare:
  ride.status==='requested'&&validFare(ride.fare)?ride.fare:null;

export function bookingFareFields(fare,estimatedFare){
  if(estimatedFare!==undefined&&!validFare(estimatedFare))throw fail(400,'Invalid estimated fare.');
  return {requestedFare:fare,estimatedFare:estimatedFare??fare};
}

// Only the booking owner receives the driver names and server-derived
// discount previews. The final discount is recalculated when accepting.
export async function offerDetails(rides,user,{Ride,User}){
  const owner=String(user._id);
  const pending=rides.filter(r=>r.owner===owner&&r.status==='requested'&&r.offers?.length);
  const ids=[...new Set(pending.flatMap(r=>r.offers.map(o=>o.driver)))];
  if(!ids.length)return new Map();
  const people=await User.find({_id:{$in:ids},role:'driver',approved:true}).select('name').lean();
  const names=new Map(people.map(p=>[String(p._id),p.name]));
  return new Map(await Promise.all(pending.map(async ride=>[
    String(ride._id),await Promise.all(ride.offers.map(async offer=>({
      driver:offer.driver,amount:offer.amount,driverName:names.get(offer.driver)||'Driver',
      ...await pricingForRide(Ride,ride,user,offer.amount)
    })))
  ])));
}

// The same validation used by the old offer route; no new negotiation limits.
export async function sendDriverOffer(Ride,ride,user,amount){
  const driver=String(user._id);
  if(user.role!=='driver'||ride.status!=='requested')throw fail(403,'Only a driver can offer on a pending booking.');
  if(!validFare(amount))throw fail(400,'Enter a positive offer fare (₹1–₹100,000, max two decimals).');
  if(!user.online)throw fail(409,'Go online before sending an offer.');
  if(await Ride.exists({driver,status:{$in:['accepted','in_progress']}}))
    throw fail(409,'You already have an assigned trip. Complete or cancel it before sending another offer.');
  if(ride.offers.some(o=>o.driver===driver&&o.amount===amount)&&!(ride.declineReports?.get?.(driver)||ride.declineReports?.[driver]))return {ride,changed:false};
  const offers=ride.offers.filter(o=>o.driver!==driver);
  offers.push({driver,amount});
  const updated=await Ride.findOneAndUpdate({_id:ride._id,status:'requested',__v:ride.__v===undefined?{$exists:false}:ride.__v},
    {$set:{offers},$inc:{__v:1},$unset:{['declineReports.'+driver]:''}},{new:true});
  if(!updated)throw fail(409,'Booking changed. Refresh and try again.');
  return {ride:updated,changed:true};
}

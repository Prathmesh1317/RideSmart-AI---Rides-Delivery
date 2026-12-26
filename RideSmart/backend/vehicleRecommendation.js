import {fail} from './bookingRules.js';
import {activeDriverStatuses} from './driverAssignment.js';

// Only use the server's own route distances and traffic when available.
export function recommendationInput(body,route){
  const {passengers,rain,budget,scenario,hour,weekday}=body;
  const trafficLevels=['Unknown','Low','Medium','High'];
  if(!Number.isInteger(passengers)||passengers<1||passengers>4||
    !['unknown','heavy'].includes(rain)||!['normal','low'].includes(budget)||
    !trafficLevels.includes(scenario)||!Number.isInteger(hour)||hour<0||hour>23||
    !Number.isInteger(weekday)||weekday<0||weekday>6)
    throw fail(400,'Invalid travel preferences. Check passengers, weather and traffic.');
  const traffic=trafficLevels.includes(route.trafficLevel)&&route.trafficLevel!=='Unknown'?route.trafficLevel:scenario;
  return {passengers,rain,budget,traffic,hour,weekday,distance:route.distanceKm,duration:route.durationMinutes};
}

// Existing driver accounts have no registered vehicle type. Only report
// a network-wide count, never invented Bike/Auto/Car availability.
export async function driverAvailabilitySnapshot(User,Ride){
  try{
    const busy=await Ride.distinct('driver',{status:{$in:activeDriverStatuses}});
    const free=await User.countDocuments({role:'driver',approved:true,online:true,_id:{$nin:busy.filter(Boolean)}});
    return {onlineFreeDrivers:free,scope:'network-wide',vehicleTypesKnown:false};
  }catch{return null;}
}

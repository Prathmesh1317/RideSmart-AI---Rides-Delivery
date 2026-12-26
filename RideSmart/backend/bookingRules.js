// All monetary calculations are made in integer paise, on the server.
export const methods=['cash','prepaid_upi','upi','card'];
export const paise=amount=>Math.round(Number(amount)*100);
export const rupees=amount=>amount/100;
export const indiaPhone=value=>{
  const digits=typeof value==='string'?value.trim().replace(/[ -]/g,''):'';
  const local=digits.startsWith('+91')?digits.slice(3):digits;
  return /^[6-9][0-9]{9}$/.test(local)?'+91'+local:null;
};
export const validFare=value=>typeof value==='number'&&Number.isFinite(value)&&value>=1&&value<=100000&&Math.abs(value*100-paise(value))<.00001;
export const fail=(status,message)=>Object.assign(new Error(message),{status});

// One best eligible offer, no stacking. Eligibility comes from DB, not the browser.
export function calculateDiscount(fare,method,eligibility={},date=new Date()){
  const amount=paise(fare);
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const hour=Number(time.find(p=>p.type==='hour').value);
  const day=time.find(p=>p.type==='weekday').value;
  const offers=[];
  function add(name,percent,cap){offers.push({name,discountPaise:Math.min(Math.floor(amount*percent/100),cap*100,Math.max(0,amount-100))});}
  if(method==='prepaid_upi')add('Prepaid UPI',10,50);
  if(eligibility.firstRide)add('First ride',20,100);
  if(eligibility.commuter)add('Daily commuter',5,30);
  if(eligibility.student)add('Verified student',10,40);
  if(hour>=11&&hour<16)add('Off-peak (11 AM–4 PM IST)',5,30);
  if(['Sat','Sun'].includes(day))add('Weekend',5,30);
  offers.sort((a,b)=>b.discountPaise-a.discountPaise);
  const best=offers[0];
  const discount=best?.discountPaise||0;
  return {discount:rupees(discount),discountName:discount?best.name:'',amountDue:rupees(amount-discount)};
}

export async function pricingForRide(Ride,ride,customer,fare){
  if(ride.kind!=='taxi'||!ride.paymentMethod)return {discount:0,discountName:'',amountDue:fare};
  const query={owner:ride.owner,kind:'taxi',_id:{$ne:ride._id}};
  const prior=await Ride.countDocuments({...query,status:{$in:['accepted','in_progress','completed']}});
  const recent=await Ride.countDocuments({...query,status:'completed',completedAt:{$gte:new Date(Date.now()-30*86400000)}});
  return calculateDiscount(fare,ride.paymentMethod,{firstRide:prior===0,commuter:recent>=5,student:customer.studentVerified===true});
}

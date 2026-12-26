// Compare in paise so ₹139.09 and ₹139.090 are treated as equal.
export const validOffer=value=>String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=1&&Number(value)<=100000&&Math.abs(Number(value)*100-Math.round(Number(value)*100))<.00001;
export const money=amount=>'₹'+Number(amount).toFixed(2);
export const estimateOf=ride=>ride.estimatedFare??(ride.status==='requested'?ride.fare:null);
export function fareComparison(estimate,offer){
  if(estimate===null||!validOffer(estimate)||!validOffer(offer))return null;
  const base=Math.round(Number(estimate)*100),difference=Math.round(Number(offer)*100)-base;
  const percent=difference/base*100;
  const label=percent<=-10?'Great deal':percent<0?'Good deal':percent===0?'Fair price':percent<10?'Above estimated fare':'High price';
  return {difference:difference/100,percent,label,tone:percent<=0?'good':percent<10?'above':'high'};
}

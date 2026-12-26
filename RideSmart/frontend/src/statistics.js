// Pure data helpers: no artificial chart values and no extra chart library.
export const statuses=[
  {key:'requested',label:'Pending',color:'#d49c25'},
  {key:'accepted',label:'Driver assigned',color:'#5791c5'},
  {key:'in_progress',label:'In progress',color:'#9b78d4'},
  {key:'completed',label:'Completed',color:'#16836d'},
  {key:'cancelled',label:'Cancelled',color:'#da7060'}
];
const dayStart=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const addDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const bookingDate=r=>{if(!r.createdAt)return null;const date=new Date(r.createdAt);return Number.isFinite(date.getTime())?date:null;};
export function periodRange(period,now=new Date()){
  const today=dayStart(now);
  if(period==='week'){
    const start=addDays(today,-((today.getDay()+6)%7));return {start,end:addDays(start,7)};
  }
  if(period==='month')return {start:new Date(today.getFullYear(),today.getMonth(),1),end:new Date(today.getFullYear(),today.getMonth()+1,1)};
  return null;
}
const within=(date,range)=>date&&date>=range.start&&date<range.end;
export function roleBookings(rides,user){
  if(user.role==='admin')return rides;
  return rides.filter(r=>user.role==='driver'?r.driver===user.id:r.owner===user.id);
}
export function bookingStats(rides,user,period='all',kind='all',now=new Date()){
  const owned=roleBookings(rides,user).filter(r=>kind==='all'||r.kind===kind);
  const range=periodRange(period,now);
  const list=range?owned.filter(r=>within(bookingDate(r),range)):owned;
  const counts=Object.fromEntries(statuses.map(s=>[s.key,list.filter(r=>r.status===s.key).length]));
  const paid=list.filter(r=>r.status==='completed'&&r.payment==='paid');
  const paidFare=paid.reduce((sum,r)=>sum+Math.max(0,Number(r.paidAmount??r.amountDue??r.fare)||0),0);
  const ratings=list.filter(r=>r.status==='completed'&&Number.isFinite(r.rating)&&r.rating>=1&&r.rating<=5);
  const buckets=[];
  const bucket=(label,start,end)=>buckets.push({label,count:list.filter(r=>within(bookingDate(r),{start,end})).length});
  if(period==='week'){
    for(let i=0;i<7;i++){const start=addDays(range.start,i);bucket(start.toLocaleDateString('en-IN',{weekday:'short'}),start,addDays(start,1));}
  }else if(period==='month'){
    const last=new Date(range.end.getTime()-1).getDate();
    for(let d=1;d<=last;d+=7)bucket(d+'–'+Math.min(d+6,last),addDays(range.start,d-1),addDays(range.start,Math.min(d+6,last)));
  }else{
    for(let i=5;i>=0;i--){
      const start=new Date(now.getFullYear(),now.getMonth()-i,1),end=new Date(start.getFullYear(),start.getMonth()+1,1);
      bucket(start.toLocaleDateString('en-IN',{month:'short',year:'2-digit'}),start,end);
    }
  }
  return {list,counts,total:list.length,paidFare,ratings:ratings.length?ratings.reduce((sum,r)=>sum+r.rating,0)/ratings.length:null,
    rides:list.filter(r=>r.kind==='taxi').length,parcels:list.filter(r=>r.kind==='parcel').length,
    buckets,undated:owned.filter(r=>!bookingDate(r)).length,other:list.length-Object.values(counts).reduce((a,b)=>a+b,0)};
}

// The same real status counts power both bar and pie views.
export function bookingStatusSlices(counts,other=0){
  const rows=[...statuses,...(other>0?[{key:'other',label:'Other',color:'#87929a'}]:[])];
  const values=rows.map(row=>({...row,count:Math.max(0,Number(row.key==='other'?other:counts[row.key])||0)}));
  const total=values.reduce((sum,row)=>sum+row.count,0);
  let start=0;
  return values.map(row=>{
    const percent=total?row.count/total*100:0;
    const slice={...row,percent,start,end:start+percent};
    start=slice.end;
    return slice;
  });
}

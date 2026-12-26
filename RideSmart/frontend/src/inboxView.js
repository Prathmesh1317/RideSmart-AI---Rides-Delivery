export const latestActivity=ride=>ride.chatLatestAt||ride.chatPreviewAt||ride.updatedAt||ride.createdAt;
const timestamp=value=>new Date(value||0).getTime()||0;
export const byLatest=(a,b)=>timestamp(b.createdAt)-timestamp(a.createdAt)||String(b.id).localeCompare(String(a.id));
export const uniqueBy=(rows,key)=>[...new Map(rows.map(row=>[String(row[key]),row])).values()];
export const pastRide=ride=>['completed','cancelled'].includes(ride.status);
export function sortedConversations(rides){
  return uniqueBy(rides,'_id').sort((a,b)=>timestamp(latestActivity(b))-timestamp(latestActivity(a)));
}
export function dayGroup(value,now=new Date()){
  const today=new Date(now);today.setHours(0,0,0,0);
  const yesterday=new Date(today);yesterday.setDate(yesterday.getDate()-1);
  const date=new Date(value);
  return date>=today?'Today':date>=yesterday?'Yesterday':'Earlier';
}
export const addressSummary=value=>String(value||'—').split(',').slice(0,2).join(',').trim();

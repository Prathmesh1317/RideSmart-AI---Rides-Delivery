import {fail} from './bookingRules.js';

export const chatStatuses=['accepted','in_progress','completed','cancelled'];
const activeStatuses=['accepted','in_progress'];
const validId=id=>typeof id==='string'&&/^[a-f0-9]{24}$/i.test(id);
const idOf=user=>String(user._id);
export function canReadChat(ride,user){
  if(!ride||!user?.approved||!ride.driver||!chatStatuses.includes(ride.status))return false;
  return user.role==='driver'?ride.driver===idOf(user):
    ['rider','vendor','dispatch'].includes(user.role)&&ride.owner===idOf(user);
}
export const canSendChat=(ride,user)=>canReadChat(ride,user)&&activeStatuses.includes(ride.status);
const counterpart=(ride,user)=>ride.owner===idOf(user)?ride.driver:ride.owner;
const validPoint=point=>point&&Number.isFinite(point.lat)&&Number.isFinite(point.lng)&&Math.abs(point.lat)<=90&&Math.abs(point.lng)<=180;
export const safetyFlag=text=>/\b(?:idiot|stupid|shut up|kill you|hurt you|threaten|abuse)\b/i.test(text)||/(मारून टाक|मार दूंगा|बेवकूफ)/u.test(text);
const viewMessage=m=>({_id:String(m._id),senderId:m.senderId,text:m.text,type:m.type,point:['pickup','location'].includes(m.type)?m.point:undefined,flagged:!!m.flagged,createdAt:m.createdAt,deliveredAt:m.deliveredAt,readAt:m.readAt});
const translationReady=()=>Boolean(process.env.GOOGLE_TRANSLATE_API_KEY);
const reportReasons=['Abusive language','Threat or harassment','Unsafe pickup request','Other safety concern'];

// Extra metadata is added only to authorized booking participants' list responses.
export async function chatBookingDetails(rideList,user,{RideMessage,User,Ride}){
  if(!['rider','driver','vendor','dispatch'].includes(user.role))return new Map();
  const eligible=rideList.filter(r=>canReadChat(r,user));
  if(!eligible.length)return new Map();
  const ids=eligible.map(r=>String(r._id)),others=[...new Set(eligible.map(r=>counterpart(r,user)))];
  const [unread,latest,people,driverStats]=await Promise.all([
    RideMessage.aggregate([{$match:{rideId:{$in:ids},recipientId:idOf(user),readAt:null}},{$sort:{createdAt:-1,_id:-1}},{$group:{_id:'$rideId',count:{$sum:1},preview:{$first:'$text'},time:{$first:'$createdAt'}}}]),
    RideMessage.aggregate([{$match:{rideId:{$in:ids}}},{$sort:{createdAt:-1,_id:-1}},{$group:{_id:'$rideId',preview:{$first:'$text'},time:{$first:'$createdAt'}}}]),
    User.find({_id:{$in:others}}).select('name').lean(),
    user.role==='driver'?[]:Ride.aggregate([{$match:{driver:{$in:others},status:'completed'}},{$group:{_id:'$driver',trips:{$sum:1},rating:{$avg:{$cond:[{$and:[{$gte:['$rating',1]},{$lte:['$rating',5]}]},'$rating',null]}}}}])
  ]);
  const counts=new Map(unread.map(r=>[r._id,r])),names=new Map(people.map(u=>[String(u._id),u.name]));
  const stats=new Map(driverStats.map(s=>[s._id,s])),recent=new Map(latest.map(m=>[m._id,m]));
  return new Map(eligible.map(r=>{
    const other=counterpart(r,user),stat=stats.get(other);
    return [String(r._id),{chatUnread:counts.get(String(r._id))?.count||0,chatPreview:counts.get(String(r._id))?.preview||'',chatPreviewAt:counts.get(String(r._id))?.time||null,chatLatest:recent.get(String(r._id))?.preview||'',chatLatestAt:recent.get(String(r._id))?.time||null,chatPerson:{name:names.get(other)||(user.role==='driver'?'Customer':'Assigned driver'),...(stat?{trips:stat.trips,rating:stat.rating}:{})}}];
  }));
}

export const bookingRoom=id=>'ride:'+id;
export function emitChatRefresh(io,ride){
  // User-room invalidations update the global inbox; thread-room invalidations
  // update the conversation only for authorized subscribers. No message text
  // is broadcast; it is retrieved through JWT-protected endpoints.
  const event={rideId:String(ride._id)};
  io.to(ride.owner).emit('ride-chat',event);
  if(ride.driver)io.to(ride.driver).emit('ride-chat',event);
  io.to(bookingRoom(event.rideId)).emit('ride-chat:thread',event);
}

export function installRideChat(app,{Ride,User,RideMessage,ChatReport,auth,wrap,io,verify,withRideLock}){
  async function eligible(id,user,write=false){
    if(!validId(id))throw fail(404,'Booking not found.');
    const ride=await Ride.findById(id);
    if(!canReadChat(ride,user))throw fail(403,'Chat is unavailable for this booking.');
    if(write&&!canSendChat(ride,user))throw fail(409,'This conversation is read-only.');
    return ride;
  }
  // The socket carries only an update notification. The authorized REST API returns the text.
  const notify=ride=>emitChatRefresh(io,ride);
  const online=id=>Boolean(io.sockets.adapter.rooms.get(id)?.size);
  app.get('/api/rides/:id/chat',auth,wrap(async(q,s)=>{
    const ride=await eligible(q.params.id,q.user);
    const filter={rideId:String(ride._id)};
    if(q.query.before){if(!validId(q.query.before))throw fail(400,'Invalid message cursor.');filter._id={$lt:q.query.before};}
    const rows=await RideMessage.find(filter).sort({_id:-1}).limit(51).lean();
    const other=counterpart(ride,q.user);
    const person=await User.findById(other).select('name').lean();
    s.json({messages:rows.slice(0,50).reverse().map(viewMessage),hasMore:rows.length>50,canSend:canSendChat(ride,q.user),
      otherName:person?.name||(q.user.role==='driver'?'Customer':'Assigned driver'),online:online(other),translationEnabled:translationReady()});
  }));
  app.post('/api/rides/:id/chat',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
    const ride=await eligible(q.params.id,q.user),senderId=idOf(q.user);
    const clientMessageId=q.body.clientMessageId;
    if(clientMessageId!==undefined){
      if(typeof clientMessageId!=='string'||!/^[a-zA-Z0-9_-]{12,100}$/.test(clientMessageId))throw fail(400,'Invalid message ID.');
      const existing=await RideMessage.findOne({rideId:String(ride._id),senderId,clientMessageId});
      if(existing)return s.json(viewMessage(existing));
    }
    if(!canSendChat(ride,q.user))throw fail(409,'This conversation is read-only.');
    const type=q.body.type||'text';
    if(!['text','pickup','location'].includes(type))throw fail(400,'Unsupported message type.');
    let text='',point;
    if(type==='pickup'){
      if(ride.owner!==senderId||!validPoint(ride.pickupPoint))throw fail(400,'A saved pickup location is required.');
      point={lat:ride.pickupPoint.lat,lng:ride.pickupPoint.lng};text='Shared booking pickup location';
    }else if(type==='location'){
      if(ride.owner!==senderId||!validPoint(q.body.point))throw fail(400,'Invalid shared location.');
      point={lat:q.body.point.lat,lng:q.body.point.lng};text='Shared current location';
    }else{
      text=typeof q.body.text==='string'?q.body.text.trim():'';
      if(!text||text.length>500)throw fail(400,'Enter a message of 1–500 characters.');
    }
    const count=await RideMessage.countDocuments({rideId:String(ride._id),senderId,createdAt:{$gte:new Date(Date.now()-60000)}});
    if(count>=20)throw fail(429,'Too many messages. Please wait a minute.');
    // A message is sent only after the database saves it.
    let message;try{message=await RideMessage.create({rideId:String(ride._id),senderId,recipientId:counterpart(ride,q.user),text,type,point,...(clientMessageId?{clientMessageId}:{}),flagged:safetyFlag(text)});
    }catch(e){
      if(e.code!==11000||!clientMessageId)throw e;
      message=await RideMessage.findOne({rideId:String(ride._id),senderId,clientMessageId});
      if(!message)throw e;
      return s.json(viewMessage(message));
    }
    notify(ride);s.status(201).json(viewMessage(message));
  })));
  app.post('/api/rides/:id/chat/receipts',auth,wrap(async(q,s)=>{
    const ride=await eligible(q.params.id,q.user);
    const ids=q.body.ids;
    if(!Array.isArray(ids)||ids.length>100||!ids.every(validId)||typeof q.body.read!=='boolean')throw fail(400,'Invalid receipt.');
    const filter={_id:{$in:ids},rideId:String(ride._id),recipientId:idOf(q.user)};
    const delivered=await RideMessage.updateMany({...filter,deliveredAt:null},{$set:{deliveredAt:new Date()}});
    const read=q.body.read?await RideMessage.updateMany({...filter,readAt:null},{$set:{readAt:new Date()}}):{modifiedCount:0};
    if(delivered.modifiedCount||read.modifiedCount)notify(ride);
    s.json({ok:true,changed:read.modifiedCount});
  }));
  // Typing is temporary, never stored. Each event verifies the current booking and account.
  io.on('connection',socket=>{
    let lastTyping=0;
    async function socketRide(id,write=false){
      const claims=verify(socket.handshake.auth.token);
      const user=await User.findById(claims.id);
      return {user,ride:await eligible(id,user,write)};
    }
    socket.on('ride-chat:join',async(data,ack)=>{
      try{const {ride}=await socketRide(data?.rideId);await socket.join(bookingRoom(String(ride._id)));if(typeof ack==='function')ack({ok:true});}
      catch{if(typeof ack==='function')ack({ok:false});}
    });
    socket.on('ride-chat:leave',data=>{if(validId(data?.rideId))socket.leave(bookingRoom(data.rideId));});
    socket.on('ride-chat:typing',async data=>{
      if(!validId(data?.rideId)||Date.now()-lastTyping<1200)return;
      lastTyping=Date.now();
      try{
        const {ride,user}=await socketRide(data.rideId,true);
        const room=bookingRoom(String(ride._id));
        if(socket.rooms.has(room))socket.to(room).emit('ride-chat:typing',{rideId:String(ride._id),senderId:idOf(user)});
      }catch{/* Only the current, authorized participants can type. */}
    });
  });
  app.post('/api/rides/:id/chat/report',auth,wrap(async(q,s)=>{
    const ride=await eligible(q.params.id,q.user);
    if(!reportReasons.includes(q.body.reason))throw fail(400,'Choose a report reason.');
    let messageText='';
    if(q.body.messageId){
      if(!validId(q.body.messageId))throw fail(400,'Invalid message.');
      const message=await RideMessage.findOne({_id:q.body.messageId,rideId:String(ride._id),recipientId:idOf(q.user)});
      if(!message)throw fail(400,'Only a received message can be reported.');
      messageText=message.text;
    }
    try{await ChatReport.create({rideId:String(ride._id),reporterId:idOf(q.user),reportedId:counterpart(ride,q.user),reason:q.body.reason,messageText});}
    catch(e){if(e.code===11000)throw fail(409,'You already reported this conversation.');throw e;}
    io.emit('refresh-list');s.status(201).json({message:'Report submitted to the administrator.'});
  }));
  app.get('/api/chat/reports',auth,wrap(async(q,s)=>{
    if(q.user.role!=='admin')throw fail(403,'Administrator access required.');
    const reports=await ChatReport.find().sort({createdAt:-1}).limit(100).lean();
    s.json(reports);
  }));
  app.post('/api/chat/reports/:id/review',auth,wrap(async(q,s)=>{
    if(q.user.role!=='admin')throw fail(403,'Administrator access required.');
    if(!validId(q.params.id))throw fail(404,'Report not found.');
    const report=await ChatReport.findByIdAndUpdate(q.params.id,{$set:{reviewed:true}},{new:true});
    if(!report)throw fail(404,'Report not found.');
    s.json({ok:true});
  }));
  // Optional real NLP suggestions from the existing FastAPI service.
  app.get('/api/rides/:id/chat/suggestions',auth,wrap(async(q,s)=>{
    const ride=await eligible(q.params.id,q.user,true);
    const last=await RideMessage.findOne({rideId:String(ride._id),recipientId:idOf(q.user),type:'text'}).sort({_id:-1}).lean();
    if(!last)return s.json({replies:[],algorithm:'TF-IDF'});
    try{
      const result=await fetch((process.env.ML_URL||'http://127.0.0.1:8000')+'/chat-assist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:last.text,role:q.user.role==='driver'?'driver':'rider'}),signal:AbortSignal.timeout(5000)});
      if(!result.ok)throw Error('ML unavailable');
      const data=await result.json();
      s.json({replies:Array.isArray(data.replies)?data.replies.filter(x=>typeof x==='string'&&x.length<=500).slice(0,3):[],algorithm:'TF-IDF'});
    }catch{s.json({replies:[],unavailable:true});}
  }));
  // Translation is optional and explicitly requested by the recipient. Cache each result.
  const translationBudget=new Map();
  app.post('/api/rides/:id/chat/translate',auth,wrap(async(q,s)=>{
    const ride=await eligible(q.params.id,q.user);
    if(!translationReady())throw fail(503,'Translation needs GOOGLE_TRANSLATE_API_KEY on the backend.');
    const {messageId,target}=q.body;
    if(!validId(messageId)||!['en','mr','hi'].includes(target))throw fail(400,'Choose a valid message and language.');
    const message=await RideMessage.findOne({_id:messageId,rideId:String(ride._id),recipientId:idOf(q.user),type:'text'});
    if(!message)throw fail(404,'Received text message not found.');
    const cached=message.translations?.get(target);
    if(cached)return s.json({text:cached});
    const key=idOf(q.user),now=Date.now(),previous=translationBudget.get(key);
    const budget=previous&&now-previous.started<60000?previous:{started:now,count:0};
    if(budget.count>=12)throw fail(429,'Translation limit reached. Try again in a minute.');
    budget.count++;translationBudget.set(key,budget);
    // Expire rate-limit entries without retaining user IDs indefinitely.
    for(const [k,v] of translationBudget)if(now-v.started>=60000)translationBudget.delete(k);
    try{
      const response=await fetch('https://translation.googleapis.com/language/translate/v2',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':process.env.GOOGLE_TRANSLATE_API_KEY},
        body:JSON.stringify({q:message.text,target,format:'text'}),signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('Translation service failed.');
      const data=await response.json(),translated=data.data?.translations?.[0]?.translatedText;
      if(typeof translated!=='string'||!translated.trim()||translated.length>3000)throw Error('Invalid translation.');
      await RideMessage.updateOne({_id:message._id},{$set:{['translations.'+target]:translated}});
      s.json({text:translated});
    }catch{throw fail(503,'Translation service is unavailable. The original message is still visible.');}
  }));
}

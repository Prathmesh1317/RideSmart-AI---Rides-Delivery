import React,{useEffect,useRef,useState} from 'react';
import {MessageCircle,X,Send,MapPin,RefreshCw,Check,CheckCheck,Flag,Languages,Sparkles,ShieldAlert,Minus,Maximize2} from 'lucide-react';

const activeStatuses=['accepted','in_progress'];
export function canChat(ride,user){
  if(!ride?.driver||!['accepted','in_progress','completed','cancelled'].includes(ride.status))return false;
  return user.role==='driver'?ride.driver===user.id:['rider','vendor','dispatch'].includes(user.role)&&ride.owner===user.id;
}
const active=ride=>activeStatuses.includes(ride?.status);
const closed=ride=>['completed','cancelled'].includes(ride?.status);
const formattedTime=value=>new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const quickMessages={
  rider:["I'm at the pickup point.","Please check the pickup location.","Please let me know when you arrive."],
  driver:["I'm on my way.","I've reached the pickup location.","Please share a nearby landmark."]
};
const translatedQuick={
  hi:{rider:['मैं पिकअप स्थान पर हूँ।','कृपया पिकअप स्थान देखें।','पहुँचने पर बताइए।'],driver:['मैं रास्ते में हूँ।','मैं पिकअप स्थान पर पहुँच गया हूँ।','कृपया नज़दीकी पहचान बताइए।']},
  mr:{rider:['मी पिकअप ठिकाणी आहे.','कृपया पिकअप ठिकाण तपासा.','पोहोचल्यावर कळवा.'],driver:['मी वाटेत आहे.','मी पिकअप ठिकाणी पोहोचलो आहे.','कृपया जवळची खूण सांगा.']}
};
export function AssignedChatCard({ride,user,onOpen}){
  if(!canChat(ride,user))return null;
  const person=ride.chatPerson;
  const name=person?.name||(user.role==='driver'?'Customer':'Assigned driver');
  const count=ride.chatUnread||0;
  return <div className="assigned-chat-card">
    <span className="assigned-avatar" aria-hidden="true">{name.slice(0,1).toUpperCase()}</span>
    <div className="assigned-person"><span>{user.role==='driver'?'Assigned customer':'Driver assigned'}</span><strong>{name}</strong>
      {user.role!=='driver'&&<small>{person?.rating!=null?'★ '+Number(person.rating).toFixed(1)+' · ':''}{person?.trips!=null?person.trips+' completed trips · ':''}{ride.vehicle||'Vehicle not specified'}</small>}
      <small>{closed(ride)?(ride.status==='cancelled'?'Cancelled':'Completed')+' · conversation read-only':ride.status==='accepted'?'Assigned · before pickup':'Trip in progress'}</small>
    </div>
    <div className="assigned-chat-action"><button type="button" className="teal-button assigned-chat-button" onClick={()=>onOpen(ride)}>
      <MessageCircle size={17}/>{closed(ride)?'Chat history':user.role==='driver'?'Chat with customer':'Chat with driver'}{count>0&&<span className="chat-unread tabular-nums select-none" aria-label={count+' unread messages'}>{count>99?'99+':count}</span>}
    </button>{count>0&&ride.chatPreview&&<p className="assigned-preview"><MessageCircle size={13}/><span>{ride.chatPreview}</span></p>}</div>
  </div>;
}

export default function RideChat({ride,user,api,socket,onClose,onUpdated,minimized=false,onMinimize,onRestore}){
  const [messages,setMessages]=useState([]),[meta,setMeta]=useState(null),[text,setText]=useState('');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [hasMore,setHasMore]=useState(false),[typing,setTyping]=useState(false),[suggestions,setSuggestions]=useState([]);
  const [reportOpen,setReportOpen]=useState(false),[reason,setReason]=useState('Abusive language'),[includeMessage,setIncludeMessage]=useState(false),[reportNote,setReportNote]=useState('');
  const [language,setLanguage]=useState(()=>{try{return localStorage.getItem('ridesmart:chat-language:'+user.id)||'mr';}catch{return 'mr';}});
  const [quickLanguage,setQuickLanguage]=useState('en');
  const [autoTranslate,setAutoTranslate]=useState(false),[translations,setTranslations]=useState({});
  const dialog=useRef(null),thread=useRef(null),apiRef=useRef(api),refreshRef=useRef(onUpdated),sendBusy=useRef(false),alive=useRef(false),olderLoaded=useRef(false);
  const requestSeq=useRef(0),translationPending=useRef(new Set()),lastType=useRef(0),typingTimer=useRef(null);
  const minimizedRef=useRef(minimized),retryMessage=useRef(null);
  apiRef.current=api;refreshRef.current=onUpdated;minimizedRef.current=minimized;
  const path='rides/'+ride._id+'/chat';
  const readOnly=!active(ride)||meta?.canSend!==true;
  // Merge by MongoDB ID so simultaneous notifications never duplicate messages.
  const merge=rows=>setMessages(previous=>[...new Map([...previous,...rows].map(m=>[m._id,m])).values()].sort((a,b)=>a._id.localeCompare(b._id)));
  async function load(before){
    const serial=before?null:++requestSeq.current;
    try{
      const data=await apiRef.current(path+(before?'?before='+encodeURIComponent(before):''));
      if(!alive.current||(!before&&serial!==requestSeq.current))return;
      setMeta(data);merge(data.messages||[]);
      if(before||!olderLoaded.current)setHasMore(data.hasMore===true);
      if(before)olderLoaded.current=true;
      setError('');setLoading(false);
      // The client acknowledges only messages it fetched. A visible chat can mark them read.
      const visible=document.visibilityState==='visible'&&!minimizedRef.current&&dialog.current?.open;
      const ids=(data.messages||[]).filter(m=>m.senderId!==user.id&&(!m.deliveredAt||(visible&&!m.readAt))).map(m=>m._id);
      if(ids.length){
        const result=await apiRef.current(path+'/receipts',{ids,read:Boolean(visible)});
        if(result.changed&&alive.current)refreshRef.current?.().catch(()=>{});
      }
    }catch(e){if(alive.current){setError(e.message);setLoading(false);}}
  }
  useEffect(()=>{
    alive.current=true;load();
    const event=data=>{if(data.rideId===ride._id)load();};
    const typingEvent=data=>{if(data.rideId!==ride._id)return;setTyping(true);clearTimeout(typingTimer.current);typingTimer.current=setTimeout(()=>setTyping(false),3300);};
    const refresh=()=>load();
    const join=()=>{socket?.emit('ride-chat:join',{rideId:ride._id});load();};
    if(socket?.connected)socket.emit('ride-chat:join',{rideId:ride._id});
    socket?.on('ride-chat:thread',event);socket?.on('ride-chat:typing',typingEvent);socket?.on('connect',join);
    document.addEventListener('visibilitychange',refresh);
    const timer=setInterval(refresh,9000); // Presence/reconnection fallback; messages use sockets.
    return()=>{alive.current=false;clearInterval(timer);clearTimeout(typingTimer.current);socket?.off('ride-chat:thread',event);socket?.off('ride-chat:typing',typingEvent);socket?.off('connect',join);if(socket?.connected)socket.emit('ride-chat:leave',{rideId:ride._id});document.removeEventListener('visibilitychange',refresh);};
  },[ride._id,socket]);
  useEffect(()=>{
    if(!minimized){load();requestAnimationFrame(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;});}
  },[minimized,active(ride)]);
  const latestId=messages.at(-1)?._id;
  useEffect(()=>{
    // Scroll for new messages, not when loading an older page.
    if(thread.current&&!minimized)thread.current.scrollTop=thread.current.scrollHeight;
  },[latestId,minimized,typing]);
  const latestReceived=[...messages].reverse().find(m=>m.senderId!==user.id&&m.type==='text');
  useEffect(()=>{
    let current=true;setSuggestions([]);
    if(latestReceived&&!readOnly)apiRef.current(path+'/suggestions').then(data=>{if(current)setSuggestions(data.replies||[]);}).catch(()=>{});
    return()=>{current=false;};
  },[latestReceived?._id,readOnly]);
  const translate=async(message)=>{
    if(!meta?.translationEnabled)return;
    const key=message._id+':'+language;
    if(translations[key]||translationPending.current.has(key))return;
    translationPending.current.add(key);
    try{const result=await apiRef.current(path+'/translate',{messageId:message._id,target:language});if(alive.current)setTranslations(old=>({...old,[key]:result.text}));}
    catch(e){if(alive.current)setError(e.message);}
    finally{translationPending.current.delete(key);}
  };
  useEffect(()=>{if(autoTranslate&&latestReceived&&meta?.translationEnabled)translate(latestReceived);},[autoTranslate,latestReceived?._id,language,meta?.translationEnabled]);

  async function send(body,clearDraft=false){
    if(readOnly||sendBusy.current)return;
    sendBusy.current=true;setBusy(true);setError('');
    try{
      const signature=JSON.stringify(body);
      if(retryMessage.current?.signature!==signature){
        const id=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-msg';
        retryMessage.current={signature,id};
      }
      const message=await apiRef.current(path,{...body,clientMessageId:retryMessage.current.id});
      retryMessage.current=null;
      if(alive.current){merge([message]);if(clearDraft)setText('');requestAnimationFrame(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;});}
    }catch(e){if(alive.current)setError(e.message);}
    finally{sendBusy.current=false;if(alive.current)setBusy(false);}
  }
  function changeText(value){
    setText(value);
    if(value.trim()&&socket?.connected&&Date.now()-lastType.current>1500){lastType.current=Date.now();socket.emit('ride-chat:typing',{rideId:ride._id});}
  }
  async function shareGps(){
    if(!window.confirm('Share your current location once with the assigned driver?'))return;
    if(!navigator.geolocation){setError('GPS is unavailable. Send a nearby landmark instead.');return;}
    navigator.geolocation.getCurrentPosition(p=>send({type:'location',point:{lat:p.coords.latitude,lng:p.coords.longitude}}),()=>setError('Location unavailable. Send a nearby landmark instead.'),{timeout:10000,enableHighAccuracy:true});
  }
  async function report(){
    if(!window.confirm('Submit this conversation report to the admin?'))return;
    try{const data=await apiRef.current(path+'/report',{reason,...(includeMessage&&latestReceived?{messageId:latestReceived._id}:{})});setReportNote(data.message);setReportOpen(false);}
    catch(e){setError(e.message);}
  }
  function changeLanguage(value){setLanguage(value);try{localStorage.setItem('ridesmart:chat-language:'+user.id,value);}catch{}}
  return <>{minimized&&<button type="button" className="chat-minimized teal-button" onClick={onRestore}><Maximize2 size={16}/> Resume chat {ride.chatUnread>0&&<span className="chat-unread tabular-nums select-none">{ride.chatUnread}</span>}</button>}
  <dialog open={!minimized} ref={dialog} className="ride-chat-dialog" aria-labelledby="ride-chat-title" onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
    <header className="ride-chat-header"><div className="section-title"><span className="section-icon"><MessageCircle size={22}/></span><div><h2 id="ride-chat-title">{meta?.otherName||ride.chatPerson?.name||(user.role==='driver'?'Customer':'Driver')}</h2><small>{closed(ride)?(ride.status==='cancelled'?'Cancelled':'Completed')+' · read-only':meta?meta.online?'● Connected now':'○ Not connected':'Connecting…'} · Booking {String(ride._id).slice(-8).toUpperCase()}</small></div></div>
      <div className="chat-window-actions"><button type="button" aria-label="Minimize conversation" onClick={onMinimize}><Minus size={20}/></button><button type="button" aria-label="Close conversation" onClick={onClose}><X size={20}/></button></div></header>
    <div className="ride-chat-tools"><button type="button" onClick={()=>load()}><RefreshCw size={14}/> Refresh</button><button type="button" onClick={()=>setReportOpen(v=>!v)}><Flag size={14}/> Report</button>
      <label><Languages size={16}/><select aria-label="Translation language" value={language} onChange={e=>changeLanguage(e.target.value)}><option value="mr">Marathi</option><option value="hi">Hindi</option><option value="en">English</option></select></label>
    </div>
    {meta?.translationEnabled?<label className="chat-translation-option"><input type="checkbox" checked={autoTranslate} onChange={e=>setAutoTranslate(e.target.checked)}/> Auto-translate new received text using Google Cloud (shared with translation service)</label>:<p className="route-note">Optional translation requires a configured Google Cloud Translation key.</p>}
    {reportOpen&&<div className="chat-report-form"><strong>Report conversation</strong><label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}>{['Abusive language','Threat or harassment','Unsafe pickup request','Other safety concern'].map(v=><option key={v}>{v}</option>)}</select></label>
      {latestReceived&&<label className="chat-translation-option"><input type="checkbox" checked={includeMessage} onChange={e=>setIncludeMessage(e.target.checked)}/> Include last received text for admin review</label>}
      <button type="button" className="danger-button" onClick={report}>Submit report</button></div>}
    {reportNote&&<p role="status" className="chat-report-note">{reportNote}</p>}
    <div className="ride-chat-thread" ref={thread} aria-label="Ride conversation" role="log">
      {hasMore&&messages.length>0&&<button type="button" className="chat-load-earlier" onClick={()=>load(messages[0]._id)}>Load earlier messages</button>}
      {loading?<p>Loading conversation…</p>:!messages.length?<div className="chat-empty"><MessageCircle size={34}/><p>No messages yet. Use a quick message to start.</p></div>:messages.map(m=>{
        const mine=m.senderId===user.id,translation=translations[m._id+':'+language];
        return <div key={m._id} className={'ride-chat-row '+(mine?'mine':'')}><div className="ride-chat-bubble">
          {m.flagged&&!mine&&<span className="chat-safety"><ShieldAlert size={14}/> Potentially unsafe language · rule-based flag</span>}
          <p>{m.text}</p>
          {m.point&&Number.isFinite(m.point.lat)&&Number.isFinite(m.point.lng)&&<a className="chat-map-link" href={'https://www.openstreetmap.org/?mlat='+m.point.lat+'&mlon='+m.point.lng+'#map=17/'+m.point.lat+'/'+m.point.lng} target="_blank" rel="noopener noreferrer"><MapPin size={15}/> Open location on map</a>}
          {!mine&&m.type==='text'&&meta?.translationEnabled&&(translation?<div className="chat-translated"><small>Machine translation</small><p>{translation}</p></div>:<button type="button" className="chat-translate-button" onClick={()=>translate(m)} title="Send this text to Google Cloud Translation">Translate</button>)}
          <div className="ride-chat-time"><span>{formattedTime(m.createdAt)}</span>{mine&&<span className={m.readAt?'read-tick':''} aria-label={m.readAt?'Seen':m.deliveredAt?'Delivered':'Sent'} title={m.readAt?'Seen':m.deliveredAt?'Delivered':'Sent'}>{m.readAt||m.deliveredAt?<CheckCheck size={15}/>:<Check size={15}/>}</span>}</div>
        </div></div>;
      })}
      {typing&&!readOnly&&<p className="chat-typing-text" role="status">Typing…</p>}
    </div>
    {error&&<p role="alert" className="field-error">{error}</p>}
    {!readOnly?<><div className="ride-chat-quick"><div className="quick-reply-heading"><strong>Quick messages</strong><select aria-label="Quick reply language" value={quickLanguage} onChange={e=>setQuickLanguage(e.target.value)}><option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option></select></div><div>{(quickLanguage==='en'?quickMessages:translatedQuick[quickLanguage])[user.role==='driver'?'driver':'rider'].map(t=><button type="button" disabled={busy} key={t} onClick={()=>send({text:t})}>{t}</button>)}</div></div>
      {!!suggestions.length&&<div className="ride-chat-quick"><strong><Sparkles size={14}/> NLP suggested replies</strong><div>{suggestions.map(t=><button type="button" disabled={busy} key={t} onClick={()=>send({text:t})}>{t}</button>)}</div></div>}
      {ride.owner===user.id&&<div className="ride-chat-location"><button type="button" disabled={busy||!ride.pickupPoint} onClick={()=>send({type:'pickup'})}><MapPin size={15}/> Share booked pickup</button><button type="button" disabled={busy} onClick={shareGps}><MapPin size={15}/> Share my GPS once</button></div>}
      <form className="ride-chat-compose" onSubmit={e=>{e.preventDefault();if(text.trim())send({text:text.trim()},true);}}><input aria-label="Chat message" maxLength={500} value={text} onChange={e=>changeText(e.target.value)} placeholder="Type a message or landmark…"/><button className="primary" type="submit" disabled={busy||!text.trim()}><Send size={17}/> Send</button></form><p className="route-note">Do not share payment PINs or passwords. Drivers should message only when safely stopped.</p></>:<p className="chat-readonly">{closed(ride)?(ride.status==='cancelled'?'Booking cancelled.':'Trip completed.')+' This conversation is read-only.':loading?'Please wait…':'Sending is unavailable.'}</p>}
  </dialog></>;
}

export function SafetyReports({api,onReportReviewed}){
  const [reports,setReports]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const apiRef=useRef(api);apiRef.current=api;
  const load=async()=>{try{setReports(await apiRef.current('chat/reports'));setError('');}catch(e){setError(e.message);}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const review=async r=>{try{await apiRef.current('chat/reports/'+r._id+'/review',{});await load();onReportReviewed?.();}catch(e){setError(e.message);}};
  return <section className="panel section-panel"><div className="section-heading"><div className="section-title"><span className="section-icon"><ShieldAlert size={20}/></span><h2>Conversation safety reports</h2></div><button onClick={load}><RefreshCw size={15}/> Refresh</button></div>
    {error&&<p role="alert" className="field-error">{error}</p>}{loading?<p>Loading reports…</p>:!reports.length?<p>No reports submitted.</p>:reports.map(r=><div key={r._id} className="chat-admin-report"><div><strong>{r.reason}</strong> · <span className="status">{r.reviewed?'Reviewed':'Open'}</span><p>Booking {String(r.rideId).slice(-8).toUpperCase()} · {formattedTime(r.createdAt)}</p><small>Reporter: {r.reporterId} · Reported account: {r.reportedId}</small>{r.messageText&&<p className="chat-evidence">Reported text: {r.messageText}</p>}</div>{!r.reviewed&&<button type="button" className="teal-button" onClick={()=>review(r)}>Mark reviewed</button>}</div>)}
    <p className="route-note">Only submitted report details and voluntarily included text are shown; full private conversations are not visible here.</p>
  </section>;
}

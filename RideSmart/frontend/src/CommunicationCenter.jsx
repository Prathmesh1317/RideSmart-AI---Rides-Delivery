import React,{useEffect,useRef,useState} from 'react';
import {Bell,MessageCircle,Volume2,VolumeX,X,CheckCheck,Car,Wallet,CheckCircle2,UserCheck,Tag,XCircle,Search} from 'lucide-react';
import {canChat} from './RideChat';
import './communication.css';
import {latestActivity,byLatest,uniqueBy,pastRide,sortedConversations,dayGroup,addressSummary} from './inboxView';
import {bookingId} from './PaymentDashboard';

const time=value=>value?new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
const countLabel=n=>n>99?'99+':n;
const emptyInbox={items:[],unread:0,messageUnread:0,total:0,limit:40};

function InboxRow({item,onClick}){
  const key=item.eventKey||'';
  const title=item.title.toLowerCase();
  const Icon=item.kind==='message'?MessageCircle:
    key.startsWith('payment:')||/payment|refund/.test(title)?Wallet:
    key==='completed'||/completed/.test(title)?CheckCircle2:
    key==='assigned'||/assigned/.test(title)?UserCheck:
    key.startsWith('offer:')||/offer/.test(title)?Tag:
    key==='cancelled'||/cancelled/.test(title)?XCircle:Car;
  return <button type="button" className={'communication-row '+(!item.readAt?'unread':'')} onClick={onClick}>
    <span className="inbox-item-icon"><Icon size={19}/></span><div className="inbox-copy min-w-0"><strong>{item.title}</strong><p>{item.text}</p><small>{time(item.createdAt)} · {bookingId({_id:item.rideId})}</small></div>
    {!item.readAt&&<span className="communication-dot" aria-label="Unread"/>}
  </button>;
}

// The inbox is mounted in the header, independently of the current portal page.
export default function CommunicationCenter({user,rides,api,socket,chatId,chatMinimized,onOpenChat,onOpenBooking,onUpdated}){
  const [inbox,setInbox]=useState(emptyInbox),[menu,setMenu]=useState(''),[toasts,setToasts]=useState([]),[error,setError]=useState('');
  const [muted,setMuted]=useState(()=>{try{return localStorage.getItem('ridesmart:notifications-sound:'+user.id)!=='on';}catch{return true;}});
  const [busy,setBusy]=useState(false);
  const [notificationFilter,setNotificationFilter]=useState('all'),[messageFilter,setMessageFilter]=useState('all');
  const [search,setSearch]=useState(''),[showAllNotifications,setShowAllNotifications]=useState(false),[showAllMessages,setShowAllMessages]=useState(false);
  const [unreadFeed,setUnreadFeed]=useState(emptyInbox);
  const filterRef=useRef('all');
  const apiRef=useRef(api),scope=useRef({chatId,chatMinimized,muted}),widget=useRef(null),audio=useRef(null);
  const seen=useRef(new Set()),initial=useRef(true),sequence=useRef(0),alive=useRef(false),limit=useRef(40),timers=useRef(new Map());
  apiRef.current=api;scope.current={chatId,chatMinimized,muted};
  function dismiss(id){
    clearTimeout(timers.current.get(id));timers.current.delete(id);
    setToasts(rows=>rows.filter(r=>r.id!==id));
  }
  function sound(){
    if(scope.current.muted||document.visibilityState!=='visible'||audio.current?.state!=='running')return;
    try{
      const context=audio.current,osc=context.createOscillator(),gain=context.createGain();
      osc.frequency.value=660;gain.gain.setValueAtTime(.04,context.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001,context.currentTime+.18);
      osc.connect(gain);gain.connect(context.destination);osc.start();osc.stop(context.currentTime+.19);
    }catch{/* Audio is optional. */}
  }
  function prepareAudio(){
    try{const Audio=window.AudioContext||window.webkitAudioContext;if(Audio){if(!audio.current)audio.current=new Audio();return audio.current.resume();}}catch{}
    return Promise.resolve();
  }
  function toggleSound(){
    const next=!muted;setMuted(next);scope.current.muted=next;
    try{localStorage.setItem('ridesmart:notifications-sound:'+user.id,next?'off':'on');}catch{}
    if(!next){
      prepareAudio().then(sound).catch(()=>{});
    }
  }
  // Browsers require a user gesture for audio, including after a reload.
  useEffect(()=>{
    if(muted)return;
    const unlock=()=>prepareAudio().catch(()=>{});
    document.addEventListener('pointerdown',unlock,{once:true});
    document.addEventListener('keydown',unlock,{once:true});
    return()=>{document.removeEventListener('pointerdown',unlock);document.removeEventListener('keydown',unlock);};
  },[muted]);
  async function load(quiet=false){
    const serial=++sequence.current;
    try{
      const path='notifications?limit='+limit.current;
      const [data,unread]=await Promise.all([apiRef.current(path),filterRef.current==='unread'?apiRef.current(path+'&unread=true'):null]);
      if(!alive.current||serial!==sequence.current||!Array.isArray(data?.items))return;
      const fresh=data.items.filter(n=>!n.readAt&&!seen.current.has(n.id));
      for(const n of data.items)seen.current.add(n.id);
      setInbox(data);if(unread)setUnreadFeed(unread);setError('');
      if(!initial.current&&!quiet){
        const incoming=fresh.filter(n=>n.kind!=='message'||scope.current.chatMinimized||scope.current.chatId!==n.rideId||document.visibilityState!=='visible').slice(0,3);
        if(incoming.length){
          setToasts(old=>[...incoming,...old.filter(r=>!incoming.some(n=>n.id===r.id))].slice(0,3));
          for(const n of incoming){clearTimeout(timers.current.get(n.id));timers.current.set(n.id,setTimeout(()=>dismiss(n.id),6000));}
          sound();
        }
      }
      initial.current=false;
    }catch(e){if(alive.current&&serial===sequence.current)setError(e.message);}
  }
  useEffect(()=>{
    alive.current=true;load();
    const refresh=()=>load();
    socket?.on('ride-chat',refresh);socket?.on('notifications:refresh',refresh);socket?.on('connect',refresh);
    const timer=setInterval(refresh,10000);
    document.addEventListener('visibilitychange',refresh);
    return()=>{alive.current=false;sequence.current++;clearInterval(timer);socket?.off('ride-chat',refresh);socket?.off('notifications:refresh',refresh);socket?.off('connect',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[socket]);
  useEffect(()=>()=>{for(const timer of timers.current.values())clearTimeout(timer);audio.current?.close().catch(()=>{});},[]);
  useEffect(()=>{
    const outside=e=>{if(!widget.current?.contains(e.target))setMenu('');};
    const escape=e=>{if(e.key==='Escape')setMenu('');};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[]);
  async function mark(body){
    if(busy)return;setBusy(true);
    try{await apiRef.current('notifications/read',body);await load(true);await onUpdated?.();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function open(item){
    dismiss(item.id);setMenu('');
    if(!item.readAt)await mark({id:item.id});
    if(item.kind==='message')onOpenChat(item.rideId);
    else onOpenBooking(item.rideId);
  }
  const conversations=sortedConversations(rides.filter(r=>canChat(r,user)));
  const chatUnread=conversations.reduce((n,r)=>n+(r.chatUnread||0),0);
  const nameOf=r=>r.chatPerson?.name||(user.role==='driver'?'Assigned customer':'Assigned driver');
  const matching=conversations.filter(r=>(messageFilter==='all'||(messageFilter==='past'?pastRide(r):!pastRide(r)))&&
    [nameOf(r),bookingId(r),r.pickup,r.destination,r.chatLatest,r.chatPreview].some(v=>String(v||'').toLowerCase().includes(search.trim().toLowerCase())));
  const shownMessages=showAllMessages?matching:matching.slice(0,5);
  const feed=notificationFilter==='unread'?unreadFeed:inbox;
  const filteredNotifications=uniqueBy(feed.items,'id').filter(n=>notificationFilter!=='unread'||!n.readAt).sort(byLatest);
  const shownNotifications=showAllNotifications?filteredNotifications:filteredNotifications.slice(0,5);
  function openMenu(value){
    if(menu!==value){if(value==='messages')setShowAllMessages(false);else setShowAllNotifications(false);}
    setMenu(old=>old===value?'':value);
    load();
  }
  function changeNotificationFilter(value){
    filterRef.current=value;setNotificationFilter(value);setShowAllNotifications(false);
    if(value==='unread')setUnreadFeed({...emptyInbox,items:inbox.items.filter(n=>!n.readAt),total:inbox.unread});
    load(true);
  }
  function conversationRow(r){
    const name=nameOf(r);
    return <button type="button" key={r._id} className={'communication-row conversation-row '+(r.chatUnread?'unread':'')} onClick={()=>{setMenu('');onOpenChat(r._id);}}>
      <span className="inbox-avatar" aria-hidden="true">{name.slice(0,1).toUpperCase()}</span>
      <div className="inbox-copy min-w-0">
        <div className="inbox-row-title"><strong>{name}</strong><small>{time(latestActivity(r))}</small></div>
        <small>{bookingId(r)} · {pastRide(r)?(r.status==='cancelled'?'Cancelled · Read-only':'Completed · Read-only'):'Active ride'}</small>
        <p className="inbox-route">{addressSummary(r.pickup)} → {addressSummary(r.destination)}</p>
        <p>{r.chatLatest||r.chatPreview||(pastRide(r)?'Read-only conversation':'No messages yet')}</p>
      </div>
      {!!r.chatUnread&&<span className="inbox-unread-count">{countLabel(r.chatUnread)}</span>}
    </button>;
  }
  const dropdown=menu&&<section className="communication-dropdown" aria-label={menu==='messages'?'Messages inbox':'Notification inbox'}>
    <div className="communication-top shrink-0">
      <div className="communication-heading"><h2>{menu==='messages'?'Messages':'Notifications'}</h2>
        {menu==='notifications'&&<button type="button" disabled={busy||!inbox.unread} onClick={()=>mark({all:true})}><CheckCheck size={15}/> Mark all as read</button>}
      </div>
      {menu==='messages'&&<label className="inbox-search"><Search size={17}/><input type="search" aria-label="Search conversations" value={search} onChange={e=>{setSearch(e.target.value);setShowAllMessages(false);}} placeholder="Search conversations"/></label>}
      <div className="inbox-filters" aria-label={menu==='messages'?'Conversation filters':'Notification filters'}>
        {(menu==='messages'?[['all','All'],['active','Active Rides'],['past','Past Rides']]:[['all','All'],['unread','Unread']]).map(([value,label])=><button type="button" key={value} aria-pressed={(menu==='messages'?messageFilter:notificationFilter)===value} onClick={()=>menu==='messages'?(setMessageFilter(value),setShowAllMessages(false)):changeNotificationFilter(value)}>{label}</button>)}
      </div>
      {error&&<p role="alert" className="field-error">{error}</p>}
    </div>
    <div className="communication-list">
      {menu==='messages'?(shownMessages.length?
        [['Active conversations',false],['Past conversations',true]].map(([label,past])=>{const rows=shownMessages.filter(r=>pastRide(r)===past);return rows.length>0&&<div className="inbox-group" key={label}><h3>{label}</h3>{rows.map(conversationRow)}</div>;}):
        <p className="communication-empty">No matching conversations.</p>):
        shownNotifications.length?['Today','Yesterday','Earlier'].map(label=>{const rows=shownNotifications.filter(n=>dayGroup(n.createdAt)===label);return rows.length>0&&<div className="inbox-group" key={label}><h3>{label}</h3>{rows.map(n=><InboxRow key={n.id} item={n} onClick={()=>open(n)}/>)}</div>;}):
        <p className="communication-empty">{notificationFilter==='unread'?'No unread notifications.':'No notifications yet.'}</p>}
    </div>
    <div className="communication-footer shrink-0">
      <button type="button" onClick={toggleSound}>{muted?<VolumeX size={16}/>:<Volume2 size={16}/>} {muted?'Sound off':'Sound on'}</button>
      {menu==='messages'&&matching.length>5&&<button type="button" onClick={()=>setShowAllMessages(v=>!v)}>{showAllMessages?'Show latest five':'View All Messages'}</button>}
      {menu==='notifications'&&!showAllNotifications&&feed.total>5&&<button type="button" onClick={()=>setShowAllNotifications(true)}>View All Notifications</button>}
      {menu==='notifications'&&showAllNotifications&&<><button type="button" onClick={()=>setShowAllNotifications(false)}>Show latest five</button>
        {feed.total>feed.items.length&&limit.current<200&&<button type="button" onClick={()=>{limit.current=Math.min(200,limit.current+40);load(true);}}>Load more</button>}
        {feed.total>feed.items.length&&limit.current>=200&&<small>Latest 200 shown</small>}</>}
    </div>
  </section>;
  return <div className="communication-center" ref={widget}>
    <div className="communication-trigger"><button type="button" className="communication-icon" aria-label="Messages" aria-expanded={menu==='messages'} onClick={()=>openMenu('messages')}><MessageCircle size={20}/>{chatUnread>0&&<span className="communication-badge tabular-nums select-none" aria-label={chatUnread+' unread messages'}>{countLabel(chatUnread)}</span>}</button>{menu==='messages'&&dropdown}</div>
    <div className="communication-trigger"><button type="button" className="communication-icon" aria-label="Notifications" aria-expanded={menu==='notifications'} onClick={()=>openMenu('notifications')}><Bell size={20}/>{inbox.unread>0&&<span className="communication-badge tabular-nums select-none" aria-label={inbox.unread+' unread notifications'}>{countLabel(inbox.unread)}</span>}</button>{menu==='notifications'&&dropdown}</div>
    <div className="communication-toasts" aria-label="Live notifications" aria-live="polite">
      {toasts.map(n=><div key={n.id} className="communication-toast"><InboxRow item={n} onClick={()=>open(n)}/><button type="button" aria-label="Dismiss notification popup" onClick={()=>dismiss(n.id)}><X size={17}/></button></div>)}
    </div>
  </div>;
}

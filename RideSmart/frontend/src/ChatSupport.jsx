import React,{useEffect,useRef,useState} from 'react';
import {Bot,Mic,Send,RotateCcw,MessageCircle,ArrowUpRight} from 'lucide-react';

// Three useful questions are selected from the current portal's help topics.
const commonQuestions=[
  'Why is my estimated distance not showing?',
  'What if AI fare is not working?',
  'How do I pay for my ride?',
  'How do I clear completed rides?',
  'How can I track my parcel?',
  'How do I cancel my booking?',
  'My current location is not working'
];
const roleQuestions={
  rider:['How do I book a taxi?','How do I accept a driver offer?','Why have I not received a driver offer?',...commonQuestions],
  driver:['How do I send a counter offer?','How do I complete a ride as a driver?','How do I share GPS?','Why is my driver account not approved?','How do I clear completed rides?'],
  admin:['How do I approve driver accounts?','What is the Command Center?','How can admin see all rides?','Why is the AI service offline?'],
  vendor:['How do I send a parcel?','What details do I need for a parcel?',...commonQuestions],
  dispatch:['How do I book a cab?','How do I choose a vehicle?',...commonQuestions]
};
const relatedQuestions={
  ride:['How do I select a destination?','Why is my estimated distance not showing?','How do I accept a driver offer?'],
  parcel:['How can I track my parcel?','How do I cancel my booking?','What if AI fare is not working?'],
  address:['My current location is not working','Why is my estimated distance not showing?','How do I book a taxi?'],
  route:['What if AI fare is not working?','My current location is not working','How do I choose a vehicle?'],
  gps:['Why is the route not showing?','How do I track my ride?','How do I select an address?'],
  fare:['Why is AI demand not working?','Why is the ML connection not confirmed?','How do I pay for my ride?'],
  demand:['Why is the ML connection not confirmed?','What if AI fare is not working?','How do I book a taxi?'],
  offers:['How do I track my ride?','How do I cancel my booking?','How do I choose a vehicle?'],
  tracking:['My current location is not working','How do I cancel my booking?','How do I rate my driver?'],
  history:['How do I restore cleared rides?','How do I pay for my ride?','How do I rate my driver?'],
  payment:['How do I see completed bookings?','How do I rate my driver?','How do I clear completed rides?']
};
const welcome={from:'bot',text:"Hi! I'm your RideSmart support assistant. Ask me about using the app, booking a ride, delivery, maps, AI estimates or any trouble you're having. You can ask in English or try common Marathi questions."};
function chooseQuestions(role,intent,previous=[]){
  const pool=[...new Set([...(relatedQuestions[intent]||[]),...(roleQuestions[role]||commonQuestions)])];
  // Pick without replacement, excluding the user's most recent question.
  const available=pool.filter(q=>!previous.includes(q));
  const source=available.length>=3?available:pool;
  const copy=[...source];
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy.slice(0,3);
}

export default function ChatSupport({api,role,active=true}){
  const [messages,setMessages]=useState([welcome]);
  const [question,setQuestion]=useState('');
  const [suggestions,setSuggestions]=useState(()=>chooseQuestions(role));
  const [intent,setIntent]=useState(null);
  const [busy,setBusy]=useState(false);
  const [listening,setListening]=useState(false);
  const [voiceLanguage,setVoiceLanguage]=useState('en-IN');
  const [voiceNotice,setVoiceNotice]=useState('');
  const thread=useRef(null);
  const requestBusy=useRef(false);
  const mounted=useRef(true);
  const recognition=useRef(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;recognition.current?.abort();};},[]);
  useEffect(()=>{if(active&&thread.current)thread.current.scrollTop=thread.current.scrollHeight;},[messages,busy,active]);

  async function send(text){
    const value=String(text).trim();
    if(!value||requestBusy.current||value.length>1000)return;
    requestBusy.current=true;
    setQuestion('');setVoiceNotice('');setBusy(true);
    setMessages(old=>[...old,{from:'user',text:value}]);
    try{
      const result=await api('ml/support',{text:value,last_intent:intent});
      if(!mounted.current)return;
      if(typeof result?.reply!=='string')throw Error('Invalid assistant response.');
      setMessages(old=>[...old,{from:'bot',text:result.reply}]);
      setIntent(result.matched!==false&&result.intent!=='unknown'?result.intent:null);
      setSuggestions(chooseQuestions(role,result.intent,[value]));
    }catch(error){
      if(mounted.current){
        setMessages(old=>[...old,{from:'bot',text:'I could not reach the AI support service. Check your connection and try again. If this is your local project, make sure the backend and Python ML server are running.\n\n'+error.message,error:true}]);
        setQuestion(value);
      }
    }finally{
      requestBusy.current=false;
      if(mounted.current)setBusy(false);
    }
  }

  function newChat(){
    if(requestBusy.current)return;
    recognition.current?.abort();
    setMessages([welcome]);setIntent(null);setQuestion('');setVoiceNotice('');
    setSuggestions(chooseQuestions(role));setListening(false);
  }

  function speak(){
    if(listening||busy)return;
    setVoiceNotice('');
    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Speech){setVoiceNotice('Voice input is unavailable in this browser. Please type your question.');return;}
    try{
      const rec=new Speech();recognition.current=rec;
      rec.lang=voiceLanguage;rec.interimResults=false;rec.maxAlternatives=1;
      rec.onresult=e=>{if(mounted.current)setQuestion(e.results[0][0].transcript.slice(0,1000));};
      rec.onerror=e=>{if(mounted.current&&e.error!=='aborted')setVoiceNotice('Microphone could not be used. Check permission or type your question.');};
      rec.onend=()=>{if(mounted.current)setListening(false);recognition.current=null;};
      setListening(true);rec.start();
    }catch{setListening(false);setVoiceNotice('Unable to start the microphone. Type your question instead.');}
  }

  return <section className="panel section-panel support-chat" aria-label="RideSmart AI Support">
    <div className="chat-header">
      <div className="section-title">
        <span className="chat-assistant-icon"><Bot size={23}/></span>
        <div><h2>RideSmart AI Support</h2><p>App help & troubleshooting</p></div>
      </div>
      <button type="button" className="chat-reset" onClick={newChat} disabled={busy} aria-label="Start new chat"><RotateCcw size={16}/> New chat</button>
    </div>
    <div className="chat-thread" ref={thread} role="log" aria-label="Support conversation" aria-live="polite" aria-relevant="additions text">
      {messages.map((message,index)=><div key={index} className={'chat-row chat-'+message.from}>
        {message.from==='bot'&&<span className="chat-avatar"><Bot size={17}/></span>}
        <div className={'chat-bubble'+(message.error?' chat-error':'')}>
          <span className="chat-sender">{message.from==='bot'?'RideSmart assistant':'You'}</span>
          <p>{message.text}</p>
        </div>
      </div>)}
      {busy&&<div className="chat-row chat-bot"><span className="chat-avatar"><Bot size={17}/></span><div className="chat-bubble chat-typing" role="status"><span/><span/><span/><span className="sr-only">Finding an answer…</span></div></div>}
    </div>
    <div className="chat-suggestions">
      <span>Suggested questions</span>
      <div>{suggestions.map(q=><button type="button" key={q} disabled={busy||listening} onClick={()=>send(q)}><MessageCircle size={15}/>{q}<ArrowUpRight size={14} className="chat-suggestion-arrow"/></button>)}</div>
    </div>
    <form className="chat-composer" onSubmit={e=>{e.preventDefault();send(question);}}>
      <label htmlFor="support-question" className="sr-only">Ask a question</label>
      <input id="support-question" type="text" aria-label="Support question" value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Type your question about RideSmart…" autoComplete="off" maxLength={1000} disabled={busy||listening}/>
      <button className="primary chat-send" type="submit" disabled={busy||listening||!question.trim()}><Send size={17}/> Send</button>
    </form>
    <div className="chat-options">
      <div className="chat-voice">
        <button type="button" onClick={speak} disabled={busy||listening}><Mic size={15}/>{listening?'Listening…':'Speak'}</button>
        <label className="sr-only" htmlFor="support-voice-language">Voice language</label>
        <select id="support-voice-language" value={voiceLanguage} onChange={e=>setVoiceLanguage(e.target.value)} disabled={listening||busy}>
          <option value="en-IN">English</option><option value="mr-IN">Marathi</option>
        </select>
      </div>
      <small>Do not share passwords, OTPs or payment details.</small>
    </div>
    {voiceNotice&&<p className="field-error" role="status">{voiceNotice}</p>}
  </section>;
}

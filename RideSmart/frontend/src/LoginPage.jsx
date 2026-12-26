import React,{useEffect,useRef,useState} from 'react';
import {Route,CarFront,Package,IndianRupee,MapPin,Headphones,ShieldCheck,Wallet,Globe,ArrowRight,Eye,EyeOff,Menu,X,Sun,Moon,Mail,LockKeyhole,AlertCircle,LoaderCircle,CheckCircle2,Navigation} from 'lucide-react';
import {LOGIN_COPY} from './loginCopy';
import './login.css';

const EMAIL_KEY='ridesmart:remember-email';
const LANGUAGE_KEY='ridesmart:login-language';
const asset=path=>import.meta.env.BASE_URL+path;
const entries={rider:'rider',driver:'driver',parcel:'rider',business:'dispatch'};
const featureIcons=[CarFront,Package,IndianRupee,MapPin,Headphones];
const trustIcons=[IndianRupee,ShieldCheck,Navigation,Headphones,Wallet];

function readPreference(key,fallback=''){
  try{return localStorage.getItem(key)||fallback;}catch{return fallback;}
}
function savePreference(key,value){
  try{if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);}catch{/* Browser storage is optional. */}
}

function PublicBrand(){
  return <a className="rs-public-brand" href={import.meta.env.BASE_URL} aria-label="RideSmart AI">
    <span className="rs-brand-mark"><Route size={24} strokeWidth={2.25}/></span>
    <span>RideSmart<span className="rs-brand-ai"> AI</span></span>
  </a>;
}

function PublicNavigation({copy,language,setLanguage,dark,toggleTheme,entry,selectEntry,openInfo,busy}){
  const [menu,setMenu]=useState(false);
  const links=['rider','driver','parcel','business','about','help'];
  function activate(key){
    setMenu(false);
    if(key==='about'||key==='help')openInfo(key);
    else selectEntry(key);
  }
  return <header className="rs-public-header">
    <div className="rs-public-nav-wrap">
      <PublicBrand/>
      <nav id="rs-public-nav" className={'rs-public-nav'+(menu?' rs-menu-open':'')} aria-label="Main navigation">
        {links.map((key,index)=><button key={key} type="button" onClick={()=>activate(key)} disabled={busy} aria-current={key===entry?'page':undefined}>{copy.nav[index]}</button>)}
      </nav>
      <div className="rs-nav-tools">
        <label className="rs-lang-select">
          <Globe size={17} aria-hidden="true"/>
          <span className="sr-only">{copy.language}</span>
          <select aria-label={copy.language} value={language} onChange={e=>setLanguage(e.target.value)}>
            <option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option>
          </select>
        </label>
        <button type="button" className="rs-icon-button" onClick={toggleTheme} aria-label={dark?copy.light:copy.dark} title={dark?copy.light:copy.dark}>{dark?<Sun size={20}/>:<Moon size={20}/>}</button>
        <button className="rs-icon-button rs-menu-toggle" type="button" onClick={()=>setMenu(!menu)} aria-expanded={menu} aria-controls="rs-public-nav" aria-label={copy.navMenu}>{menu?<X size={21}/>:<Menu size={21}/>}</button>
      </div>
    </div>
  </header>;
}

function PublicHero({copy}){
  return <section className="rs-public-hero" aria-labelledby="rs-hero-title">
    <h1 id="rs-hero-title">{copy.heading[0]} <span>{copy.heading[1]}</span></h1>
    <p className="rs-hero-description">{copy.subheading}</p>
    <div className="rs-hero-image">
      <img src={asset('images/login-city-ride.webp')} alt={copy.heroAlt} width="1440" height="960" fetchPriority="high"/>
    </div>
    <div className="rs-service-features">
      {copy.features.map(([title,description],i)=>{const Icon=featureIcons[i];return <div key={i} className="rs-feature">
        <span className="rs-feature-icon"><Icon size={19} strokeWidth={1.9}/></span><strong>{title}</strong><small>{description}</small>
      </div>;})}
    </div>
  </section>;
}

function PublicInfo({topic,copy,onClose}){
  const ref=useRef(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(topic&&!dialog.open)dialog.showModal();
    else if(!topic&&dialog.open)dialog.close();
  },[topic]);
  const info=topic?copy.info[topic]:null;
  return <dialog ref={ref} onClose={onClose} className="rs-info-dialog" aria-labelledby="rs-info-title">
    {info&&<><div className="rs-info-header"><h2 id="rs-info-title">{info[0]}</h2><button type="button" className="rs-icon-button" onClick={()=>ref.current.close()} aria-label={copy.close}><X size={21}/></button></div>
      {['privacy','terms'].includes(topic)&&<span className="rs-info-status">{copy.notPublished}</span>}
      <p>{info[1]}</p>
      <button className="rs-info-close" type="button" onClick={()=>ref.current.close()}>{copy.close}</button></>}
  </dialog>;
}

function PublicFooter({copy,openInfo,selectEntry,busy}){
  return <footer className="rs-public-footer">
    <div className="rs-footer-inner">
      <div className="rs-footer-brand"><PublicBrand/><p>{copy.tagline}</p></div>
      <nav className="rs-footer-links" aria-label="Footer">
        {Object.entries(copy.footer).map(([key,label])=><button type="button" key={key} disabled={busy} onClick={()=>key==='drive'?selectEntry('driver'):key==='business'?selectEntry('business'):openInfo(key)}>{label}</button>)}
      </nav>
    </div>
    <div className="rs-copyright">{copy.copyright}</div>
  </footer>;
}

export default function LoginPage({onAuthenticate,dark,toggleTheme}){
  const [language,setLanguage]=useState(()=>{
    const saved=readPreference(LANGUAGE_KEY,'en');
    return Object.hasOwn(LOGIN_COPY,saved)?saved:'en';
  });
  const copy=LOGIN_COPY[language];
  const [email,setEmail]=useState(()=>readPreference(EMAIL_KEY));
  const [remember,setRemember]=useState(()=>Boolean(readPreference(EMAIL_KEY)));
  const [password,setPassword]=useState('');
  const [name,setName]=useState('');
  const [role,setRole]=useState('rider');
  const [entry,setEntry]=useState('rider');
  const [register,setRegister]=useState(false);
  const [showPassword,setShowPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [fields,setFields]=useState({});
  const [notice,setNotice]=useState(null);
  const [topic,setTopic]=useState(null);
  const submitting=useRef(false);
  const card=useRef(null);
  const form=useRef(null);

  function changeLanguage(value){
    setLanguage(value);savePreference(LANGUAGE_KEY,value);
  }
  function clearMessage(field){
    setFields(previous=>({...previous,[field]:undefined}));setNotice(null);
  }
  function updateMode(next){
    if(submitting.current)return;
    setRegister(next);setPassword('');setShowPassword(false);setFields({});setNotice(null);
    setRole(entries[entry]);
  }
  function selectEntry(next){
    if(submitting.current)return;
    setEntry(next);setRole(entries[next]);setRegister(false);setFields({});setNotice(null);setPassword('');setShowPassword(false);
    card.current?.scrollIntoView({block:'nearest',behavior:'auto'});
    form.current?.elements.email?.focus({preventScroll:true});
  }
  function changeRemember(checked){
    setRemember(checked);
    if(!checked)savePreference(EMAIL_KEY,'');
  }

  async function submit(event){
    event.preventDefault();
    if(submitting.current)return;
    const problems={};
    if(register&&!name.trim())problems.name='name';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))problems.email='email';
    if(!password)problems.password='password';
    else if(register&&password.length<8)problems.password='length';
    setFields(problems);setNotice(null);
    if(Object.keys(problems).length){
      form.current?.elements[Object.keys(problems)[0]]?.focus();
      return;
    }
    submitting.current=true;setBusy(true);
    try{
      await onAuthenticate({register,name:name.trim(),email:email.trim(),password,role});
      if(remember)savePreference(EMAIL_KEY,email.trim());
      else savePreference(EMAIL_KEY,'');
      setPassword('');setShowPassword(false);
      if(register){
        setRegister(false);
        setNotice({success:true,key:role==='rider'?'success':'approval'});
      }
    }catch(error){
      // Only predefined safe messages are rendered. Never show API payloads,
      // database errors, stack traces, tokens or other implementation details.
      const key=register?'register':error.status===401?'invalid':error.status===403?'pending':'unavailable';
      setNotice({success:false,key});
    }finally{
      submitting.current=false;setBusy(false);
    }
  }
  const errorText=field=>fields[field]?<span className="rs-field-error" id={'rs-error-'+field} role="alert">{copy.errors[fields[field]]}</span>:null;
  const described=field=>fields[field]?'rs-error-'+field:undefined;

  return <div className="rs-public" lang={language}>
    <PublicNavigation copy={copy} language={language} setLanguage={changeLanguage} dark={dark} toggleTheme={toggleTheme} entry={entry} selectEntry={selectEntry} openInfo={setTopic} busy={busy}/>
    <main className="rs-public-main">
      <div className="rs-public-grid">
        <PublicHero copy={copy}/>
        <section className="rs-login-card" ref={card} aria-labelledby="rs-login-title">
          <div className="rs-form-heading">
            <h2 id="rs-login-title">{register?copy.registerTitle:copy.title}</h2>
            <p>{register?copy.registerSub:copy.sub}</p>
            {entry!=='rider'&&!register&&<p className="rs-entry-context">{copy.entry[entry]}</p>}
          </div>
          <form ref={form} noValidate onSubmit={submit} aria-busy={busy}>
            {register&&<>
              <label htmlFor="rs-name">{copy.fullName}</label>
              <input id="rs-name" name="name" value={name} maxLength={100} autoComplete="name" placeholder={copy.nameHint} onChange={e=>{setName(e.target.value);clearMessage('name');}} aria-invalid={Boolean(fields.name)} aria-describedby={described('name')} required disabled={busy}/>
              {errorText('name')}
              <label htmlFor="rs-role">{copy.account}</label>
              <select id="rs-role" value={role} onChange={e=>setRole(e.target.value)} disabled={busy}>
                {Object.entries(copy.roles).map(([key,label])=><option key={key} value={key}>{label}</option>)}
              </select>
              {role!=='rider'&&<p className="rs-approval-note">{copy.approvalNote}</p>}
            </>}
            <label htmlFor="rs-email">{copy.email}</label>
            <div className="rs-field-wrap"><Mail size={18} className="rs-field-icon" aria-hidden="true"/>
              <input id="rs-email" name="email" type="email" inputMode="email" autoComplete="username" value={email} maxLength={254} onChange={e=>{setEmail(e.target.value);clearMessage('email');}} placeholder={copy.emailHint} aria-invalid={Boolean(fields.email)} aria-describedby={described('email')} required disabled={busy}/>
            </div>{errorText('email')}
            <label htmlFor="rs-password">{copy.password}</label>
            <div className="rs-field-wrap rs-password-wrap"><LockKeyhole size={18} className="rs-field-icon" aria-hidden="true"/>
              <input id="rs-password" name="password" type={showPassword?'text':'password'} autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>{setPassword(e.target.value);clearMessage('password');}} placeholder={copy.passwordHint} aria-invalid={Boolean(fields.password)} aria-describedby={described('password')} required disabled={busy}/>
              <button type="button" className="rs-password-toggle" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?copy.hide:copy.show} aria-pressed={showPassword} title={showPassword?copy.hide:copy.show} disabled={busy}>{showPassword?<EyeOff size={19}/>:<Eye size={19}/>}</button>
            </div>{errorText('password')}
            {!register&&<div className="rs-form-options">
              <label className="rs-remember" title={copy.rememberHelp}><input type="checkbox" checked={remember} onChange={e=>changeRemember(e.target.checked)} disabled={busy}/><span>{copy.remember}</span></label>
              <button className="rs-text-button" type="button" onClick={()=>setTopic('forgot')} disabled={busy}>{copy.forgot}</button>
            </div>}
            {notice&&<div className={'rs-auth-notice'+(notice.success?' rs-notice-success':'')} role={notice.success?'status':'alert'}>{notice.success?<CheckCircle2 size={18}/>:<AlertCircle size={18}/>}<span>{notice.success?copy[notice.key]:copy.errors[notice.key]}</span></div>}
            <button type="submit" className="rs-submit" disabled={busy}>{busy?<><LoaderCircle size={20} className="rs-spinner"/>{copy.loading}</>:<>{register?copy.create:copy.signIn}<ArrowRight size={20}/></>}</button>
          </form>
          <div className="rs-account-switch"><span>{register?copy.existing:copy.newHere}</span><button type="button" className="rs-text-button" onClick={()=>updateMode(!register)} disabled={busy}>{register?copy.back:copy.create}</button></div>
          {!register&&<div className="rs-partner-links"><button type="button" onClick={()=>selectEntry('driver')} disabled={busy}><CarFront size={16}/>{copy.footer.drive}</button><button type="button" onClick={()=>selectEntry('business')} disabled={busy}>{copy.footer.business}<ArrowRight size={15}/></button></div>}
        </section>
      </div>
      <section className="rs-trust-strip" aria-label={copy.tagline}>
        {copy.trust.map(([title,description],i)=>{const Icon=trustIcons[i];return <div key={i} className="rs-trust-item"><Icon size={20} strokeWidth={1.9}/><div><strong>{title}</strong><small>{description}</small></div></div>;})}
      </section>
    </main>
    <PublicFooter copy={copy} openInfo={setTopic} selectEntry={selectEntry} busy={busy}/>
    <PublicInfo topic={topic} copy={copy} onClose={()=>setTopic(null)}/>
  </div>;
}

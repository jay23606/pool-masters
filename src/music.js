// Pool Masters Radio streams real, actually-licensed tracks (CC BY / BY-SA,
// fetched from Jamendo through the Openverse API) rather than shipping a fixed
// playlist. The presets below are the offline/failure fallback: each one is a
// tiny score rather than a downloaded recording, which keeps the Pages build
// small and lets the fallback still offer a large, offline-friendly catalogue
// when the network is down or nothing licensable turns up.
const roots=[48,50,52,53,55,57,59,60]
const scales={minor:[0,3,7,10],dorian:[0,3,5,7,10],major:[0,4,7,9],blues:[0,3,5,6,7,10],pentatonic:[0,3,5,7,10]}
const moods=[
 ['Green Felt','dorian',82,'triangle','ooh'],['Corner Lounge','minor',74,'sine','piano'],['Neon Break','blues',100,'square','bell'],
 ['Blue Chalk','pentatonic',88,'triangle','ooh'],['Last Call','minor',68,'sine','bass'],['Rail Runner','major',108,'triangle','bell'],
 ['Quiet Pocket','dorian',76,'sine','ooh'],['Side Spin','blues',96,'square','bass'],['Lucky Eight','minor',90,'triangle','piano'],
 ['Midnight Rack','pentatonic',72,'sine','ooh'],['Cue Ball Waltz','major',84,'triangle','piano'],['After Hours','dorian',78,'sine','bell']
]
const hooks={
 'Green Felt':'“Green felt, slow night, make the corner light.”',
 'Corner Lounge':'“Meet me where the corner pockets glow.”',
 'Neon Break':'“Neon on the rail, let the good roll find us.”',
 'Blue Chalk':'“Blue chalk on my hand, steady on the line.”',
 'Last Call':'“One more rack before the lights come up.”',
 'Rail Runner':'“Run that rail, let the whole room sing.”',
 'Quiet Pocket':'“Keep it low, keep it close, let the table talk.”',
 'Side Spin':'“A little side spin, a little luck tonight.”',
 'Lucky Eight':'“Lucky eight, stay in sight.”',
 'Midnight Rack':'“Midnight rack, moonlight on the cue.”',
 'Cue Ball Waltz':'“Round and round, the cue ball knows the way.”',
 'After Hours':'“After hours, every pocket has a story.”'
}
// Four variations per mood make 48 distinct stations without copying a song.
export const MUSIC_PRESETS=moods.flatMap(([name,scale,bpm,wave,lead])=>[0,1,2,3].map(variation=>({
 name:`${name} ${['I','II','III','IV'][variation]}`,lyric:hooks[name],scale,bpm:bpm+variation*3,wave,lead,root:roots[(moods.findIndex(m=>m[0]===name)+variation*2)%roots.length],variation
})))

// A SomaFM .pls playlist names its live stream on the first line: File1=https://...
export function firstPlsStream(text){
  const match=String(text).match(/^File1=(.+)$/m)
  return match?match[1].trim():null
}

export function createMusic({source:firstSource='somafm'}={}){
 let ctx,master,limiter,enabled=false,volume=1,index=Math.floor(Math.random()*MUSIC_PRESETS.length),timer,step=0
 let stream=null,streamSource=null,streamGain=null,loading=false,remoteTitle='',remoteCredit='',remoteCreator='',remoteLicense='',lastCreator='',duckTimer
 // SomaFM is the default source: a random station, with its artist and song shown as they change. Openverse is the fallback.
 let source=firstSource,somaChannels=null,somaTimer=null,somaActive=false,somaStation=null,lastStation=''
 const played=[],playedSet=new Set();let searchBag=[]
 const listeners=new Set()
 // Jamendo's music collection provides actual tracks; general Openverse audio
 // results also include pets, ambience, and sound effects.
 const searches=['indie rock','folk','hip hop','electronic','soul','jazz','latin','pop','vocal','ambient','funk','piano','blues','reggae','rock','acoustic','lofi','house','synthwave','classical','country','r&b','disco','world','chillout','trip hop','swing','bossa nova','punk','metal','techno','gospel','ska','dub','singer songwriter','instrumental','chill','dance','new age','celtic','flamenco','indie pop','alternative','post rock','downtempo','soundtrack','cinematic','folk rock','electro swing','breakbeat','hip-hop instrumental','jazz fusion','world music','experimental','bluegrass','trance','drum and bass','soft rock','psychedelic']
 const shuffled=items=>{const out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out}
 const nextSearch=()=>{if(!searchBag.length)searchBag=shuffled(searches);return searchBag.pop()}
 const remember=track=>{const id=track.foreign_landing_url||track.url;if(playedSet.has(id))return;played.push(id);playedSet.add(id);if(played.length>80)playedSet.delete(played.shift())}
 const current=()=>MUSIC_PRESETS[index]
 // Some phones (iPhones) ignore an audio element's volume: it stays at the device's level whatever is set.
 // The slider is only honest when the setting sticks, so it is tested once and reported.
 let elementVolume=null
 const elementVolumeWorks=()=>{
  if(elementVolume!=null)return elementVolume
  try{if(typeof Audio!=='function')return true;const a=new Audio();a.volume=.5;elementVolume=a.volume===.5}catch{elementVolume=true}
  return elementVolume
 }
 const context=()=>{
  if(ctx)return ctx
  const C=window.AudioContext||window.webkitAudioContext
  if(!C)return null
  ctx=new C();master=ctx.createGain();master.gain.value=0
  // Keep the full-volume setting musical when a bass, chord, and lead overlap.
  limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-10;limiter.knee.value=12;limiter.ratio.value=12;limiter.attack.value=.004;limiter.release.value=.16
  master.connect(limiter);limiter.connect(ctx.destination);return ctx
 }
 // iOS deliberately ignores HTMLMediaElement.volume.  When a radio stream is
 // CORS-safe, place it in the same Web Audio graph as the fallback music so
 // the in-game slider controls it there too.  A stream that cannot join that
 // graph still plays directly and keeps the browser's normal volume behavior.
 const attachStreamGain=audio=>{
  try{
   const c=context()
   if(!c?.createMediaElementSource)return false
   c.resume?.().catch?.(()=>{})
   const source=c.createMediaElementSource(audio),gain=c.createGain()
   // Use one audible control whenever the graph is available.  Browser PWAs
   // can route media differently from a normal tab, so relying on the
   // element's own volume here left some desktop installs unchanged.
   gain.gain.value=volume;source.connect(gain);gain.connect(limiter)
   streamSource=source;streamGain=gain
   return true
  }catch{return false}
 }
 const setStreamVolume=value=>{
  // A stream connected to Web Audio is governed only by this gain.  Otherwise
  // use the browser's media-element control as the direct-playback fallback.
  if(stream&&!streamGain)stream.volume=value
  if(streamGain?.gain){streamGain.gain.cancelScheduledValues?.(ctx.currentTime);streamGain.gain.linearRampToValueAtTime(value,ctx.currentTime+.08)}
 }
 const note=(at,duration,hz,gain,type,detune=0)=>{
  const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=hz;o.detune.value=detune
  g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(gain,at+.018);g.gain.exponentialRampToValueAtTime(.0001,at+duration)
  o.connect(g);g.connect(master);o.start(at);o.stop(at+duration+.03)
 }
 const vocal=(at,duration,pitch,gain)=>{
  // Two moving formants turn a pair of sine waves into a light, wordless ooh.
  // It is deliberately quiet: this is pool-hall atmosphere, not a vocal lead.
  for(const [ratio,formant] of [[1,510],[1.006,780]]){
   const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();o.type='sine';o.frequency.value=pitch*ratio
   f.type='bandpass';f.frequency.value=formant;f.Q.value=5;g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(gain,at+.08);g.gain.exponentialRampToValueAtTime(.0001,at+duration)
   o.connect(f);f.connect(g);g.connect(master);o.start(at);o.stop(at+duration+.04)
  }
 }
 const lead=(at,duration,pitch,gain,preset)=>{
  if(preset.lead==='ooh')return vocal(at,duration,pitch,gain*.55)
  if(preset.lead==='bass')return note(at,duration*1.25,pitch/2,gain*.95,'sine')
  if(preset.lead==='bell'){
   note(at,duration*.72,pitch,gain*.72,'sine')
   return note(at,duration*.42,pitch*2.76,gain*.27,'sine')
  }
  // The second, quieter partial gives the piano station a felt-hammer edge.
  note(at,duration,pitch,gain*.82,'sine')
  note(at,duration*.36,pitch*2,gain*.18,'triangle')
 }
 const hz=n=>440*Math.pow(2,(n-69)/12)
 function schedule(){
  if(!enabled||!ctx||ctx.state!=='running')return
  const p=current(),beat=60/p.bpm,at=ctx.currentTime+.04,scale=scales[p.scale]
  // A quiet bass pulse, lounge chord tones, and a sparse melody make the music
  // feel like background atmosphere instead of competing with a shot.
  const chord=(Math.floor(step/4)+p.variation)%scale.length
  note(at,beat*.8,hz(p.root-12+(step%8===0?7:0)),.065,'sine')
  if(step%2===0){note(at,beat*.92,hz(p.root+scale[chord]),.035,p.wave);note(at,beat*.92,hz(p.root+scale[(chord+2)%scale.length]),.028,p.wave)}
  const melody=(step*3+p.variation*5)%11
  if(melody<6){const pitch=hz(p.root+12+scale[melody%scale.length]);if(p.lead!=='ooh'||step%4===1)lead(at+beat*.48,beat*.42,pitch,.048,p)}
  step=(step+1)%64
  timer=setTimeout(schedule,Math.max(80,beat*1000-20))
 }
 const startSynth=()=>{if(!enabled)return;scheduleRetry();const c=context();if(!c)return;c.resume().then(()=>{if(!enabled||timer)return;master.gain.cancelScheduledValues(c.currentTime);master.gain.linearRampToValueAtTime(volume,c.currentTime+.16);schedule()}).catch(()=>{})}
 // The synth is a stopgap for when no real track can be had, not a destination: try
 // the radio again now and then, so one failed request does not leave a whole game
 // on the same twelve pool-themed loops.
 let retryTimer=null
 const scheduleRetry=()=>{clearTimeout(retryTimer);retryTimer=setTimeout(()=>{if(!enabled||stream||loading)return;stopSynth();startRadio()},40000);retryTimer.unref?.()}
 const stopSynth=()=>{clearTimeout(timer);timer=null;if(ctx)master.gain.linearRampToValueAtTime(.0001,ctx.currentTime+.12)}
 const stop=()=>{
  clearTimeout(retryTimer);retryTimer=null;abortWait?.abort();abortWait=null
  clearInterval(somaTimer);somaActive=false
  stopSynth()
  if(stream){
   const old=stream;stream=null
   streamSource?.disconnect?.();streamGain?.disconnect?.();streamSource=null;streamGain=null
   // Clearing src can emit an error. Detach the callbacks first so replacing a
   // track never starts an extra song in the background.
   old.onended=null;old.onerror=null;old.pause();old.removeAttribute('src');old.load()
  }
 }
 // Browsers refuse to start sound before the player has touched the page. That is not
 // a failure of the track: wait for the first touch and play it then.
 let abortWait=null
 const playAfterGesture=track=>{
  if(abortWait||typeof addEventListener!=='function')return startSynth()
  abortWait=new AbortController()
  const go=()=>{abortWait?.abort();abortWait=null;if(enabled&&!stream)playTrack(track)}
  for(const type of['pointerdown','keydown','touchend'])addEventListener(type,go,{signal:abortWait.signal})
 }
 const playTrack=track=>{
  if(!enabled||!track)return
  clearInterval(somaTimer);somaActive=false
  // One of this function's two callers (a queue already holding a fetched
  // track) sits outside startRadio()'s try/catch, so a synchronous failure
  // here -- disabled media, a locked-down CSP -- has to be handled locally
  // rather than relying on that catch to still be in scope.
  try{
   const audio=new Audio()
   // Jamendo serves the licensed playback files with CORS enabled.  Setting
   // this before src lets supported browsers feed the track through the gain
   // node; if a particular host does not allow it, the normal media fallback
   // below remains available.
   audio.src=track.url;stream=audio;audio.volume=Math.min(1,volume);audio.preload='auto'
   // SomaFM streams are not sent with CORS headers the browser needs for Web Audio, so they play directly at the element's volume.
   if(!track.soma){audio.crossOrigin='anonymous';if(attachStreamGain(audio))audio.volume=1}
   remember(track)
   remoteTitle=track.title||'Pool Masters Radio';remoteCreator=track.creator||'Unknown artist';remoteLicense=track.label||`CC ${track.license?.toUpperCase()}`;remoteCredit=`${remoteCreator} · ${remoteLicense}`
   listeners.forEach(listener=>listener({title:remoteTitle,creator:remoteCreator,license:remoteLicense,url:track.foreign_landing_url||track.url}))
   // A failed SomaFM station waits a few seconds before the next one, so an unreachable service is not retried in a tight loop.
   audio.onended=()=>{if(stream!==audio||!enabled)return;stream=null;startRadio()}
   audio.onerror=()=>{if(stream!==audio||!enabled)return;stream=null;if(track.soma)setTimeout(()=>{if(enabled&&!stream)startRadio()},3000);else startRadio()}
   audio.play().catch(err=>{if(stream!==audio)return;stream=null;if(err?.name==='NotAllowedError')playAfterGesture(track);else startSynth()})
  }catch{stream=null;startSynth()}
 }
 const SOMA_CHANNELS='https://somafm.com/channels.json'
 const loadSomaChannels=async()=>{
  if(somaChannels)return somaChannels
  const response=await fetch(SOMA_CHANNELS)
  if(!response.ok)throw new Error('SomaFM channel list unavailable')
  const data=await response.json()
  const list=(data.channels||[]).map(c=>{const mp3=(c.playlists||[]).find(p=>p.format==='mp3')||c.playlists?.[0];return mp3?{id:c.id,title:c.title,playlist:mp3.url,page:`https://somafm.com/${c.id}/`}:null}).filter(Boolean)
  if(!list.length)throw new Error('SomaFM has no channels')
  somaChannels=list
  return list
 }
 const somaStreamUrl=async playlist=>{
  const response=await fetch(playlist)
  if(!response.ok)throw new Error('SomaFM playlist unavailable')
  const url=firstPlsStream(await response.text())
  if(!url)throw new Error('SomaFM playlist has no stream')
  return url
 }
 const somaNowPlaying=async station=>{
  const response=await fetch(`https://somafm.com/songs/${station.id}.json`)
  if(!response.ok)return null
  return (await response.json()).songs?.[0]||null
 }
 const announce=(title,creator,label,url)=>{
  remoteTitle=title;remoteCreator=creator;remoteLicense=label;remoteCredit=`${creator} · ${label}`
  listeners.forEach(listener=>listener({title,creator,license:label,url}))
 }
 // The song feed is read every 30 seconds, so the page shows the artist and song that are playing now.
 const followSong=station=>{
  clearInterval(somaTimer);somaActive=true
  const refresh=async()=>{
   if(!somaActive||somaStation!==station||!stream)return
   const song=await somaNowPlaying(station).catch(()=>null)
   if(song?.title&&(song.title!==remoteTitle||song.artist!==remoteCreator)&&somaActive&&somaStation===station)announce(song.title,song.artist||'SomaFM',"SomaFM",station.page)
  }
  refresh()
  somaTimer=setInterval(refresh,30000)
 }
 const startSoma=async()=>{
  const channels=await loadSomaChannels()
  const choices=channels.filter(c=>c.id!==lastStation)
  const station=shuffled(choices.length?choices:channels)[0]
  const url=await somaStreamUrl(station.playlist)
  lastStation=station.id;somaStation=station
  playTrack({url,title:station.title,creator:'SomaFM',license:'soma',label:'SomaFM',foreign_landing_url:station.page,soma:true})
  followSong(station)
 }

 async function startRadio(){
  if(!enabled||stream||loading)return
  loading=true
  try{
   if(source==='somafm'){try{await startSoma();return}catch{/* SomaFM unreachable: use the Openverse catalogue below */}}
   // A different genre each time, and a random page of it, so the catalogue is a few
   // thousand tracks rather than the first twenty of a dozen searches. An empty or
   // failed page is retried on another genre before giving up.
   let candidates=[]
   for(let attempt=0;attempt<3&&!candidates.length;attempt++){
    try{
     const page=attempt?1:1+Math.floor(Math.random()*6)
     const response=await fetch(`https://api.openverse.org/v1/audio/?q=${encodeURIComponent(nextSearch())}&source=jamendo&license=by,by-sa&page_size=20&page=${page}`)
     if(response.ok===false)continue
     const data=await response.json()
     candidates=(data.results||[]).filter(track=>track.source==='jamendo'&&track.url?.startsWith('https://')&&track.duration>=90000&&['by','by-sa'].includes(track.license))
    }catch{/* try the next genre */}
   }
   // One song from each fresh search, never the rest of that page: playing a whole page in a row is
   // twenty songs of one genre, which sounds like a small mix. Not a song heard in the last 80, and not
   // the artist who has just played, unless that leaves nothing.
   const unheard=candidates.filter(track=>!playedSet.has(track.foreign_landing_url||track.url))
   const fresh=unheard.filter(track=>track.creator!==lastCreator)
   const pick=shuffled(fresh.length?fresh:unheard.length?unheard:candidates)[0]
   if(pick){lastCreator=pick.creator;playTrack(pick)}else startSynth()
  }catch{startSynth()}finally{loading=false}
 }
 return {
  get enabled(){return enabled},get title(){return remoteTitle||current().name},get credit(){return remoteCredit},get lyric(){return current().lyric},get volume(){return volume},get volumeAdjustable(){return !stream||Boolean(streamGain)||elementVolumeWorks()},
  onTrack(listener){listeners.add(listener);return()=>listeners.delete(listener)},
  setEnabled(value){enabled=!!value;if(enabled)startRadio();else stop()},
  setVolume(value){volume=Math.max(.1,Math.min(1,Number(value)||1));setStreamVolume(volume);if(enabled&&ctx)master.gain.linearRampToValueAtTime(volume,ctx.currentTime+.08)},
  duck(ms=1200){
   if(!enabled)return
   clearTimeout(duckTimer)
   setStreamVolume(Math.min(.22,volume))
   if(ctx)master.gain.linearRampToValueAtTime(Math.min(.22,volume),ctx.currentTime+.04)
   duckTimer=setTimeout(()=>{setStreamVolume(volume);if(ctx)master.gain.linearRampToValueAtTime(volume,ctx.currentTime+.12)},ms)
  },
  resume(){if(enabled)startRadio()},
  shuffle(){if(source==='somafm'){remoteTitle='';remoteCredit='';remoteCreator='';remoteLicense='';if(enabled){stop();startRadio()}return 'a random SomaFM station'}index=(index+1+Math.floor(Math.random()*(MUSIC_PRESETS.length-1)))%MUSIC_PRESETS.length;step=0;remoteTitle='';remoteCredit='';remoteCreator='';remoteLicense='';if(enabled){stop();startRadio()}return current().name},
  destroy(){enabled=false;stop();ctx?.close().catch(()=>{})}
 }
}

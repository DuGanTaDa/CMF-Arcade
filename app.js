import {connect} from './channel.js'
import {install,validate} from './transfer.js'
import {simulation} from './demo.js'
const el=id=>document.getElementById(id)
const fixedFour=new URLSearchParams(location.search).get('mode')==='force4'
const main=el('primary'), secondary=el('secondary')
let state='home', game, available=false, session, abort, demo, generation=0
const mb=n=>(n/1000000).toFixed(2)+' MB'
async function get(path, signal) {
  const response=await fetch(path,{signal,cache:'no-store',redirect:'error'})
  if(!response.ok) throw Error('Pack unavailable. Use the demo to preview the installer.')
  return response
}
function show(next, label, second, notice='') {
  state=next
  el('action').textContent=label
  main.disabled=next==='busy' || next==='sending'
  secondary.textContent=second
  secondary.hidden=!second
  el('notice').textContent=notice
}
function home(message='') {
  generation++
  abort?.abort()
  session?.link.close()
  demo=session=null
  el('device').className=''
  el('connection').textContent='Watch disconnected'
  el('edition').textContent=available?(fixedFour?'FIXED 4':'V4.1'):'DEMO'
  el('progress').hidden=true
  el('description').textContent='Install game data once, then play offline on your watch.'
  show('home',available?'Connect watch':'Try demo',available?'Try demo':'Setup guide',message)
}
async function start(isDemo) {
  const run=++generation
  show('busy',isDemo?'Preparing…':'Connecting…','')
  try {
    if (isDemo) {
      demo=await simulation()
      session=demo
    } else {

      const link=await connect(()=>{if(run===generation || state==='sending'){home('Connection lost. Reconnect to resume.')}},{fixedFour})
      if(run!==generation) return link.close()
      const path=game.pack
      session={link,load:async(f,signal)=>new Uint8Array(await (await get(path+f.sha256+'.bin',signal)).arrayBuffer())}
      const pack=await (await get(path+'manifest.json')).json()
      if(run!==generation) return
      session.pack=pack
    }
    const {pack,link}=session
    const total=validate(pack)
    if(pack.app!==game.app || pack.version!==game.version) throw Error('Incompatible pack version.')
    const slot=await link.identify(pack)
    if(run!==generation)return
    el('device').className='active'
    el('connection').textContent=isDemo?'Simulated watch':'Watch connected'
    el('edition').textContent=isDemo?'SIMULATION':'CONNECTED'
    el('description').textContent=(isDemo?'Demo data':'DOOM v4')+' · '+mb(total)+' · Slot '+slot

    show('ready','Install data',isDemo?'Exit demo':'Disconnect',isDemo?'No Bluetooth or game files used.':'Keep the game setup screen open.')
  } catch(err) {

    if(run===generation) home(err.name==='NotFoundError'?'No watch selected.':err.message)
  }
}
async function send() {
  const run=++generation
  const {link,pack,load}=session
  abort=new AbortController()
  el('progress').hidden=false
  let started, baseBytes=0, previous=0, speed=''
  show('sending','Installing…',demo?'Pause':'Stop',demo?'Simulated transfer. No watch connected.':'Keep this tab open and your watch nearby.')
  try {

    await install(link,pack,load,p=>{
      if(run!==generation)return


      const value=Math.min(99,Math.floor(p.bytes/p.total*100))
      el('stage').textContent=p.stage+' file '+p.file+' of '+p.count
      el('percent').textContent=value+'%'
      // Exclude skipped banks and restarts when estimating the actual rate.
      if (p.stage==='Downloading' || p.bytes<previous) {
        started=performance.now()
        baseBytes=p.bytes
        speed=''
      }
      previous=p.bytes
      const elapsed=(performance.now()-started)/1000
      if (!demo && elapsed>1 && p.bytes>baseBytes) {
        const rate=(p.bytes-baseBytes)/elapsed
        speed=' · '+(rate/1000).toFixed(1)+' kB/s'
      }
      el('size').textContent=mb(p.bytes)+' / '+mb(p.total)+speed
      if (!demo) {
        const mode=fixedFour?'Fixed 4-packet mode':p.width===1?'Single packet mode':'Up to '+p.width+' packets in flight'
        el('notice').textContent=mode+' · Keep the watch nearby.'
      }
      document.querySelector('progress').value=value
    },abort.signal)
    if(run!==generation)return
    link.close()
    el('stage').textContent='All files verified'
    el('percent').textContent='100%'
    document.querySelector('progress').value=100
    el('connection').textContent=demo?'Simulation complete':'Watch disconnected'
    el('edition').textContent=demo?'SIMULATION':'COMPLETE'
    el('device').className=''

    show('done','Done','',demo?'Demo complete. No data was sent to a watch.':'Reopen the game on your watch to play offline.')
  } catch(err) {
    if(run!==generation)return

    if (demo && abort.signal.aborted) show('ready','Resume','Exit demo','Paused. Verified files will be skipped.')
    else home(abort.signal.aborted?'Stopped. Reconnect to resume.':err.message)
  }
}
function guide(){el('guide').showModal()}
el('help').onclick=guide
main.onclick=()=>{
  if(state==='home') start(!available)
  else if(state==='ready') send()
  else if(state==='done') home()
}
secondary.onclick=()=>{
  if(state==='home') available?start(true):guide()
  else if(state==='sending') {abort.abort();if(!demo)session.link.close()}
  else home()
}
window.addEventListener('pagehide',()=>home())
main.disabled=true
try {
  const catalog=await (await get('catalog.json')).json()
  game=catalog.find(g=>g.id==='doom')
  for (const item of catalog.filter(g=>!g.pack)) {
    const card=document.createElement('article')
    card.className=item.id
    const title=document.createElement('h4'), meta=document.createElement('small')
    title.textContent=item.title
    meta.textContent=item.year+'  /  PLANNED'
    card.append(title,meta)
    el('library').append(card)
  }
  try {
    validate(await (await get(game.pack+'manifest.json')).json())
    available=true
  } catch { /* Fall back to demo if the game pack is unavailable. */ }
  home()
} catch {show('busy','Unavailable','','Could not load the game library. Reload the page.')}


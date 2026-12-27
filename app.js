import {connect} from './channel.js?v=doom-sync1'
import {setupPocket,leavePocket} from './pocket.js?v=gbc33'
import {install,validate} from './transfer.js'
const el=id=>document.getElementById(id)
const main=el('primary'), secondary=el('secondary')
let state='home', game, available=false, session, abort, generation=0
const mb=n=>(n/1000000).toFixed(2)+' MB'
async function get(path, signal) {
  const response=await fetch(path,{signal,cache:'no-store',redirect:'error'})
  if(!response.ok) throw Error('Game data is unavailable. Please try again later.')
  return response
}
function show(next, label, second, notice='') {
  state=next
  el('gbc-tab').disabled=next==='sending' || (next==='busy' && available)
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
  session=null
  el('device').className=''
  el('connection').textContent='Watch disconnected'
  el('progress').hidden=true
  el('description').textContent='Install game data once, then play offline on your watch.'
  if (!available) return show('busy','Unavailable','','Game data is unavailable. Reload the page to try again.')
  show('home','Connect watch','',message)
}
async function start() {
  const run=++generation
  show('busy','Connecting…','')
  try {
    const link=await connect(()=>{if(run===generation || state==='sending'){home('Connection lost. Reconnect to resume.')}},{fixedFour:true,connectionTimeout:30000})
    if(run!==generation) return link.close()
    const path=game.pack
    session={link,load:async(f,signal)=>new Uint8Array(await (await get(path+f.sha256+'.bin',signal)).arrayBuffer())}
    const pack=await (await get(path+'manifest.json')).json()
    if(run!==generation) return
    session.pack=pack
    const total=validate(pack)
    if(pack.app!==game.app || pack.version!==game.version) throw Error('Incompatible pack version.')
    show('busy','Checking watch…','','Keep CMF Doom setup open on your watch.')
    await link.identify(pack)
    if(run!==generation)return
    el('device').className='active'
    el('connection').textContent='Watch connected'
    el('description').textContent=mb(total)+' of game data for offline play.'

    show('ready','Install data','Disconnect','Keep the game setup screen open.')
  } catch(err) {

    if(run===generation) home(err.name==='TimeoutError'
      ? 'Bluetooth timed out. Keep CMF Doom setup open, close other watch connections and try again.'
      : err.message)
  }
}
async function send() {
  const run=++generation
  const {link,pack,load}=session
  abort=new AbortController()
  el('progress').hidden=false
  let started, baseBytes=0, previous=0, speed=''
  show('sending','Installing…','Stop','Keep this tab open and your watch nearby.')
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
      if (elapsed>1 && p.bytes>baseBytes) {
        const rate=(p.bytes-baseBytes)/elapsed
        speed=' · '+(rate/1000).toFixed(1)+' kB/s'
      }
      el('size').textContent=mb(p.bytes)+' / '+mb(p.total)+speed
      document.querySelector('progress').value=value
    },abort.signal)
    if(run!==generation)return
    link.close()
    el('stage').textContent='All files verified'
    el('percent').textContent='100%'
    document.querySelector('progress').value=100
    el('connection').textContent='Watch disconnected'
    el('device').className=''

    show('done','Done','','Reopen the game on your watch to play offline.')
  } catch(err) {
    if(run!==generation)return

    home(abort.signal.aborted?'Stopped. Reconnect to resume.':err.message)
  }
}
function guide(){el(el('gbc-panel').hidden?'guide':'gbc-help').showModal()}
el('gbc-how').onclick=guide

function selectGame(pocket) {
  if (pocket===!el('gbc-panel').hidden || state==='sending' || (state==='busy' && available) || !leavePocket()) return
  home()
  el('doom-panel').hidden=pocket
  el('gbc-panel').hidden=!pocket
  el('doom-tab').setAttribute('aria-pressed',String(!pocket))
  el('gbc-tab').setAttribute('aria-pressed',String(pocket))
  history.replaceState(null,'',pocket?'#cmf-gbc':'#doom')
}
el('doom-tab').onclick=()=>selectGame(false)
el('gbc-tab').onclick=()=>selectGame(true)
el('help').onclick=guide
el('how').onclick=guide
main.onclick=()=>{
  if(state==='home') start()
  else if(state==='ready') send()
  else if(state==='done') home()
}
secondary.onclick=()=>{
  if(state==='sending') {abort.abort();session.link.close()}
  else home()
}
window.addEventListener('pagehide',()=>home())
main.disabled=true
try {
  const catalog=await (await get('catalog.json?v=9')).json()
  const previews=el('previews')
  for (const item of catalog.filter(item=>!item.app)) {
    const card=document.createElement('li')
    card.className=item.id
    const title=document.createElement('h4')
    title.textContent=item.title
    const status=document.createElement('span')
    status.textContent='Planned'
    card.append(status,title)
    previews.append(card)
  }
  el('upcoming').hidden=!previews.childElementCount
  game=catalog.find(g=>g.id==='doom')
  setupPocket(catalog.find(item=>item.id==='pocket-gbc'))
  validate(await (await get(game.pack+'manifest.json')).json())
  available=true
  home()
} catch {home()}
el('gbc-tab').disabled=false
if (['#cmf-gbc','#pocket-gbc'].includes(location.hash)) selectGame(true)

import {connect} from './channel.js?v=gbc32'
import {cartridge,library,upload,remove,MAX} from './rom.js?v=arcade9'

const el = id => document.getElementById('gbc-'+id)
const size = n => n>=2**20 ? n/2**20+' MiB' : n/1024+' KiB'
const guide = el('guide').textContent
let game, link, catalog, rom, selected=1, busy=false

function status(message,error=false) {
  el('status').textContent=message
  el('status').classList.toggle('error',error)
}

export function setupPocket(item) {
  game=item
  render()
}

export function leavePocket() {
  if (busy) return false
  reset()
  status('')
  render()
  return true
}

function render() {
  if (!el('panel').hidden) {
    document.getElementById('device').classList.toggle('active',Boolean(catalog))
    document.getElementById('connection').textContent=catalog?'Watch connected':'Watch disconnected'
    document.getElementById('doom-tab').disabled=busy
  }
  el('guide').textContent=catalog ? 'Connected · CMF GBC · '+size(catalog.limit)+' per slot' : guide
  el('connect').textContent=catalog ? 'Disconnect' : 'Connect watch'
  el('connect').disabled=busy || !game
  el('drop').disabled=busy
  el('filename').textContent=rom?.name ?? 'Drop a ROM or browse'
  el('details').textContent=rom ? size(rom.size)+' · CRC32 '+rom.checksum.toString(16).padStart(8,'0').toUpperCase()
    : '.gb or .gbc · up to '+size(catalog?.limit ?? MAX)
  const slots=el('slots')
  slots.replaceChildren()
  for (let id=1;id<=(catalog?.slots.length ?? 4);id++) {
    const item=catalog?.slots[id-1]
    const row=document.createElement('div')
    row.className='slot'+(id===selected?' selected':'')
    const pick=document.createElement('button')
    pick.disabled=busy
    pick.setAttribute('aria-pressed',String(id===selected))
    pick.textContent=id===selected?'●':'○'
    const label=document.createElement('span')
    label.textContent='Slot '+id+(item?.size ? ' · '+item.title : '')
    const info=document.createElement('small')
    info.textContent=item ? (item.size ? size(item.size) : 'Empty') : 'Connect to see contents'
    label.append(info)
    pick.append(label)
    pick.onclick=()=>{selected=id;render()}
    row.append(pick)
    if (item?.size) {
      const clear=document.createElement('button')
      clear.className='remove'
      clear.disabled=busy
      clear.textContent='Remove'
      clear.onclick=()=>change(id,true)
      row.append(clear)
    }
    slots.append(row)
  }
  const occupied=catalog?.slots[selected-1].size
  el('send').disabled=busy || !catalog || !rom || rom.size>catalog.limit
  el('send').textContent=(occupied?'Replace in slot ':'Upload to slot ')+selected
}

function reset() {
  link?.close()
  link=catalog=null
}

async function run(task) {
  if (busy) return
  busy=true
  render()
  try {
    await task()
  } catch (err) {
    reset()
    status(err.message,true)
    if (err.name==='NotFoundError') el('status').scrollIntoView({block:'nearest'})
  } finally {
    busy=false
    el('progress').hidden=true
    render()
  }
}

el('connect').onclick=()=>run(async()=>{
  if (link) {
    reset()
    status('Disconnected.')
    return
  }
  status('Connecting to the watch…')
  link=await connect(()=>{
    reset()
    status('Watch disconnected. Open the library and reconnect.',true)
    render()
  },{fixedFour:true})
  status('Checking the running watch app…')
  await link.identify(game)
  status('Reading the CMF GBC library…')
  catalog=await library(link)
  const empty=catalog.slots.findIndex(item=>!item.size)
  selected=empty>=0?empty+1:1
  if (rom?.size>catalog.limit) status('This watch currently accepts up to '+size(catalog.limit)+'.',true)
  else status('Library synced.')
})

async function choose(file) {
  if (!file || busy) return
  busy=true
  render()
  try {
    if (file.size>(catalog?.limit ?? MAX)) throw Error('Choose a ROM up to '+size(catalog?.limit ?? MAX)+'.')
    rom=cartridge(file.name,new Uint8Array(await file.arrayBuffer()))
    status('Cartridge header verified.')
  } catch (e) {
    rom=null
    status(e.message,true)
  } finally {
    busy=false
    el('file').value=''
    render()
  }
}

el('drop').onclick=()=>el('file').click()
el('file').onchange=e=>choose(e.target.files[0])
window.ondragover=e=>{e.preventDefault();if (el('panel').hidden) return;el('drop').classList.add('over')}
window.ondragleave=()=>el('drop').classList.remove('over')
window.ondrop=e=>{
  e.preventDefault()
  if (el('panel').hidden || busy) return
  el('drop').classList.remove('over')
  if (e.dataTransfer.files.length!==1) return status('Drop one ROM at a time.',true)
  choose(e.dataTransfer.files[0])
}

async function change(id,erase) {
  const current=catalog.slots[id-1]
  if (current.size) {
    const prompt=el('confirm')
    const action=erase?'Remove':'Replace'
    el('question').textContent=action+' '+current.title+'?'
    el('explain').textContent='Slot '+id+(erase?' will be cleared.':' will contain '+rom.name+'.')+' Game saves are kept.'
    el('proceed').textContent=action
    prompt.returnValue=''
    prompt.showModal()
    await new Promise(resolve=>prompt.addEventListener('close',resolve,{once:true}))
    if (prompt.returnValue!=='ok' || !link) return
  }
  await run(async()=>{
    const fresh=await library(link)
    if (fresh.slots[id-1].checksum!==current.checksum || fresh.slots[id-1].size!==current.size)
      throw Error('Slot changed. Reconnect to refresh the library.')
    if (erase) {
      catalog=await remove(link,id,current.checksum)
      status('Slot '+id+' cleared.')
      return
    }
    const bar=el('progress')
    bar.hidden=false
    bar.value=0
    status('Preparing upload…')
    catalog=await upload(link,id,rom,fraction=>{
      bar.value=fraction
      status(fraction===1?'Verifying and saving on the watch…':'Transferring · '+Math.floor(100*fraction)+'%')
    },new AbortController().signal)
    status('Slot '+id+' saved and verified.')
    rom=null
  })
}
el('send').onclick=()=>change(selected,false)
window.addEventListener('pagehide',reset)

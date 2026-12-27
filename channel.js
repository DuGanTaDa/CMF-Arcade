// FMC ABI app channel only. No app installation, pairing changes, or firmware commands.
import {enc} from './transfer.js'
import {dataPipeline} from './pipeline.js?v=arcade6'
const INFO=0x90a0, MSG=0x90a5, PING=0x90a7, EVENT=0xb0a6
const iv = Uint8Array.of(80,81,82,83,84,85,86,87,96,97,98,99,100,101,102,90)
const td = new TextDecoder()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const view = a => new DataView(a.buffer, a.byteOffset, a.byteLength)
const services = [0xfff0,0xffd0,0xefe7,'02f00000-0000-0000-0000-00000000ffe0',
  '77d4e67c-2fe2-2334-0d35-9ccd078f529c','77d4ff00-2fe2-2334-0d35-9ccd078f529c']
const chars = {
  tx:'0000fff2-0000-1000-8000-00805f9b34fb', rx:'0000fff1-0000-1000-8000-00805f9b34fb',
  control:'77d4ff01-2fe2-2334-0d35-9ccd078f529c', response:'77d4ff02-2fe2-2334-0d35-9ccd078f529c',
  ready:'02f00000-0000-0000-0000-00000000ffe2'
}
export function crc(bytes) {
  let x = 0xffffffff
  for (const b of bytes) {
    x ^= b
    for(let j=0;j<8;j++) x = (x>>>1) ^ (x&1 ? 0xedb88320 : 0)
  }
  return (x ^ 0xffffffff) >>> 0
}

export async function frame(key, op, payload) {
  const plain = new Uint8Array(payload.length+4)
  plain.set(payload)
  view(plain).setUint32(payload.length,crc(payload),true)
  const body = await crypto.subtle.encrypt({name:'AES-CBC',iv},key,plain)
  const out = new Uint8Array(11+body.byteLength)
  out.set([245,0,0,255,255,0,1,0,1,op>>8,op&255])
  view(out).setUint16(1,body.byteLength)
  out.set(new Uint8Array(body),11)
  return out
}

export async function unseal(key, data) {
  const buf = new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv},key,data))
  if (buf.length<4 || view(buf).getUint32(buf.length-4,true)!==crc(buf.subarray(0,-4)))
    throw Error('Invalid channel checksum.')
  return buf.slice(0,-4)
}

export function parser(receive) {
  let buf = new Uint8Array()
  return chunk => {
    buf = Uint8Array.from([...buf,...chunk])
    while (buf.length) {
      const start = buf.indexOf(245)
      if (start<0) {buf = new Uint8Array(); return}
      buf = buf.slice(start)
      if (buf.length<11) return
      const dv = view(buf), op = dv.getUint16(9)
      const size = dv.getUint16(1) - (op===0x0048 ? 4 : 0)
      if (size<0 || size>4096) {buf=buf.slice(1);continue}
      if (buf.length<11+size) return
      if (dv.getUint16(3)===0xffff) receive(op,buf.slice(11,11+size))
      buf = buf.slice(11+size)
    }
  }
}

async function timed(promise, ms=7000) {
  let handle
  try {
    return await Promise.race([promise,new Promise((_,reject)=>{
      handle=setTimeout(()=>reject(new DOMException('Watch timed out. Keep setup open and reconnect.','TimeoutError')),ms)
    })])
  } finally { clearTimeout(handle) }
}

export function receiver(request, nextEvent) {
  let slot, pocket=false, slots=16
  async function running() {
    const state = await request(PING,Uint8Array.of(0))
    if (state.length!==3 || state[0] || state[1]>=slots || !(state[2]&1) || (state[2]&2))
      throw Error(pocket ? 'Open the CMF GBC library on your watch, then reconnect.' :
        'Open the CMF Doom setup screen on your watch, then reconnect.')
    return state[1]
  }
  async function identify(pack) {
    slot = undefined
    pocket = pack.app==='CMF GBC'
    const stub = await request(INFO,Uint8Array.of(254))
    // FMC INFO 254. Legacy six-byte replies are WP2 only.
    const model = stub.length===6 ? 1 : stub[6]
    if (![6,7].includes(stub.length) || stub[0] ||
        !(model===1 || (model===2 && (pocket || pack.app==='doom-arcade'))))
      throw Error('Use a Watch Pro 2 or Watch 3 Pro with a compatible FMC loader.')
    const revision = view(stub).getUint32(1,true)
    // SDK install.slots expanded each model at a different stub revision.
    slots = revision >= (model===2 ? 26 : 29) ? 24 : revision>=8 ? 16 : 8
    const active = await running()
    const data = await request(INFO,Uint8Array.of(active))
    // The DWP4 handshake verifies the exact pack tag before any transfer.
    const h = data.subarray(1)
    const name = td.decode(h.slice(8,32)).replace(/\0+$/,'')
    const matches = name === pack.app || (pocket && ['Pocket GBC', 'cmf-gbc'].includes(name)) || (pack.app === 'doom-arcade' && ['CMF Doom', 'FMC Doom', 'cmf-doom'].includes(name))
    if (data[0] || h.length!==64 || td.decode(h.slice(0,4))!=='WP2A' ||
        view(h).getUint16(4,true)!==1 || h[6]!==0 ||
        !matches || view(h).getUint32(32,true)<pack.version)
      throw Error(pocket ? 'Open the CMF GBC library on your watch.' :
        'The running app does not match this pack. Open CMF Doom on your watch.')
    // The first dual-model GBC build is 1.2.0, encoded by the store as major:minor:patch.
    const universalGbc = (1 << 20) | (2 << 10)
    if (model===2 && pocket && (name!=='cmf-gbc' || view(h).getUint32(32,true)<universalGbc))
      throw Error('Install CMF GBC 1.2.0 or later on your Watch 3 Pro, then open its library.')
    if (model===2 && !pocket && view(h).getUint32(32,true)<11)
      throw Error('Install CMF Doom revision 11 or later on your Watch 3 Pro.')
    slot = active
    return slot
  }
  async function send(msg) {
    if (slot===undefined || !msg.length || msg.length>128) throw Error('Invalid app message.')
    for (let i=0; i<24; i++) {
      const reply=await request(MSG,Uint8Array.of(slot,...msg))
      if (reply[0]===0) return
      if (![8,9].includes(reply[0])) throw Error('The watch stopped accepting data. Reopen setup.')
      await sleep(Math.min(20*2**i,500))
    }
    throw Error('Watch inbox is busy. Reconnect to resume.')
  }
  async function ask(msg) {
    await send(msg)
    const listing = pocket && td.decode(msg)==='LIST'
    const packCheck = !pocket && td.decode(msg)==='DWP4?'
    const fileCheck = !pocket && msg.length===3 && msg[0]===0xda && msg[1]===0
    const start = Date.now()
    const end = start + (pocket && !listing ? (msg[0]===68 ? 90000 : 8000) : 30000)
    let retried = false
    while(Date.now()<end) {
      const evt = await nextEvent()
      if (evt && evt.length>2 && evt[1]===slot) {
        const reply = evt.slice(2)
        // A delayed reply from a retried check can arrive during the next operation.
        if (pocket) {
          const tag = td.decode(reply.slice(0,4))
          const staleList = !listing && (tag==='LIB8' || tag==='LIB6')
          if (!tag.startsWith('GBC') && !staleList) return reply
        } else if (packCheck) {
          if (reply.length===32) return reply
        } else if (msg[1]===3) {
          if (td.decode(reply)==='DONE') return reply
        } else if (reply.length===4 && reply[0]===0xda && reply[1]===msg[1] && reply[2]===msg[2]) {
          return reply
        }
      }
      if (await running()!==slot) throw Error('The running app changed. Reopen setup.')
      if ((listing || packCheck || fileCheck) && !retried && Date.now()-start>=8000) {
        retried = true
        await send(msg)
      }
    }
    if (packCheck || fileCheck) throw Error('CMF Doom did not answer the data check within 30 seconds. Reopen Doom setup and reconnect.')
    if (listing) throw Error('Watch connected, but CMF GBC did not reply. Return to the four-game library and reconnect.')
    throw Error(pocket ? 'Return to the CMF GBC library and reconnect.' :
      'No response from setup. Check the watch and reconnect.')
  }
  async function synchronize() {
    if (await running()!==slot) throw Error('The running app changed. Reopen setup.')
  }
  return {identify,send,ask,synchronize}
}

// The advertised name can be missing on Android. Match FMC's service and
// manufacturer filters too. The user still selects the watch in the picker.
async function chooseWatch() {
  const filters = [{namePrefix:'CMF Watch'}, {services:[0xefe7]}]
  const manufacturer = {manufacturerData:[{companyIdentifier:0x0ccb}]}
  try {
    return await navigator.bluetooth.requestDevice({
      filters:[...filters, manufacturer], optionalServices:services
    })
  } catch (err) {
    // Older implementations may reject manufacturerData as an empty filter.
    if (err.name !== 'TypeError' && err.name !== 'NotSupportedError') throw err
    return navigator.bluetooth.requestDevice({filters, optionalServices:services})
  }
}

export async function connect(onLost,{fixedFour=false,connectionTimeout=15000}={}) {
  if (!globalThis.isSecureContext || !navigator.bluetooth?.requestDevice)
    throw Error('Use Chrome or Edge with Web Bluetooth on HTTPS or localhost.')
  const device = await chooseWatch().catch(err => {
    if (err.name === 'NotFoundError') throw new DOMException('Watch missing? Keep Bluetooth on and close other watch tabs. On Android, open Settings → Apps → Nothing X → Force stop. Keep the watch paired, then try Connect watch again.', 'NotFoundError')
    throw err
  })
  const controller = new AbortController()
  const options = {signal:controller.signal}
  let key, waiter, closed=false, eventWake, pipe
  const events = []
  function close() {
    if (closed) return
    closed = true
    controller.abort()
    pipe?.close()
    waiter?.reject(Error('Watch disconnected. Connect again to resume.'))
    eventWake?.()
    key = undefined
    events.length=0
    if (device.gatt.connected) device.gatt.disconnect()
  }
  device.addEventListener('gattserverdisconnected',()=>{close();onLost()},options)
  try {
    const server = await timed(device.gatt.connect(),connectionTimeout)
    const found = {}
    for (const service of await server.getPrimaryServices()) {
      for (const ch of await service.getCharacteristics()) {
        for(const [k,id] of Object.entries(chars)) if(ch.uuid===id) found[k]=ch
      }
    }
    if (Object.keys(found).length!==5) throw Error('Required CMF watch services are missing.')
    let queue = Promise.resolve()
    const receive = parser((op,body)=>{
      queue = queue.then(async()=>{
        const bulk = op===(MSG|0xa000) && pipe?.active
        if (!key || (!bulk && op!==EVENT && op!==waiter?.op)) return
        let data
        try { data = await unseal(key,body) } catch { return }
        if (closed) return
        if (bulk) pipe.acknowledge(data)
        else if (op===EVENT) {
          if (events.length<64) events.push(data)
          eventWake?.()
        } else if (op===waiter?.op) waiter.resolve(data)
      })
    })
    async function listen(ch, callback) {
      ch.addEventListener('characteristicvaluechanged',e=>{
        const v=e.target.value
        callback(new Uint8Array(v.buffer,v.byteOffset,v.byteLength))
      },options)
      await timed(ch.startNotifications())
    }
    await listen(found.rx, receive)
    // Match the SDK K session. The key is non-exportable, in memory for this connection only.
    let response='', unlock
    const ready = new Promise(resolve=>{unlock=resolve})
    await listen(found.response, bytes=>{
      if (key || response.length>128) return
      response += td.decode(bytes)
      if (response.includes(',OK') || /ERROR|FAIL/.test(response)) unlock()
    })
    await listen(found.ready,()=>{})
    await sleep(600)
    await timed(found.control.writeValueWithResponse(enc.encode('AT GETSECRET\r\n')))
    await timed(ready)
    const match = /^GETSECRET:([0-9a-f]{32}),OK$/i.exec(response.trim())
    response=''
    if (!match || closed) throw Error('Could not open the FMC app channel.')
    const raw = Uint8Array.from(match[1].match(/../g),s=>parseInt(s,16))
    match.fill('')
    key=await crypto.subtle.importKey('raw',raw,'AES-CBC',false,['encrypt','decrypt'])
    raw.fill(0)
    async function request(op,payload) {
      if (closed || waiter || pipe?.active) throw Error('Reconnect your watch to resume.')
      const bytes = await frame(key,op,payload)
      const reply = new Promise((resolve,reject)=>{ waiter={op:op|0xa000,resolve,reject} })
      try {
        // Send each frame in one write. The browser does not expose the negotiated MTU.
        const tx = found.tx
        const write = tx.properties.write ? tx.writeValueWithResponse(bytes) : tx.writeValueWithoutResponse(bytes)
        return (await timed(Promise.all([write,reply])))[1]
      } finally { waiter=undefined }
    }
    async function nextEvent() {
      if (!events.length && !closed) await new Promise(resolve=>{
        const timer=setTimeout(resolve,250)
        eventWake=()=>{clearTimeout(timer);resolve()}
      })
      eventWake=undefined
      return events.shift()
    }
    const channel=receiver(request,nextEvent)
    let slot
    const tx=found.tx
    const canStream=tx.properties.writeWithoutResponse &&
      typeof tx.writeValueWithoutResponse==='function'
    async function write(packet) {
      if (slot===undefined || closed || waiter) throw Error('Reconnect your watch to resume.')
      const bytes=await frame(key,MSG,Uint8Array.of(slot,...packet))
      if (closed) throw Error('Watch disconnected. Reconnect to resume.')
      await timed(tx.writeValueWithoutResponse(bytes))
    }
    pipe=dataPipeline({
      fixedFour,write:canStream ? write : null,
      sendOne:channel.send,
      synchronize:channel.synchronize
    })
    return {
      ...channel,close,
      async identify(pack) {
        slot=await channel.identify(pack)
        return slot
      },
      sendPackets:pipe.sendPackets,
      slow:pipe.slow,
      get stats(){return pipe.stats},
      get width(){return pipe.width}
    }
  } catch(err) {close();throw err}
}

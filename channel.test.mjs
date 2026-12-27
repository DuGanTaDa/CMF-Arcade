import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frame,unseal,parser,receiver} from './channel.js'
import {hex,enc} from './transfer.js'
test('SDK framing, fragmented and coalesced notifications, bad ciphertext',async()=>{
  const key = await crypto.subtle.importKey('raw',Uint8Array.from({length:16},(_,i)=>i),'AES-CBC',false,['encrypt','decrypt'])
  const msg=Uint8Array.of(9,...enc.encode('DWP4?'))
  const bytes=await frame(key,0x90a5,msg)
  assert.equal(hex(bytes),'f50010ffff0001000190a56cac2bd18706a5e6c8c5abad0a2ef082')
  const frames=[], feed=parser((op,b)=>frames.push([op,b]))
  feed([0,0,1,...bytes.slice(0,7)])
  feed([...bytes.slice(7),...bytes])
  assert.equal(frames.length,2)
  assert.equal(frames[0][0],0x90a5)
  assert.deepEqual(await unseal(key,frames[0][1]),msg)
  frames[1][1][0]^=1
  await assert.rejects(unseal(key,frames[1][1]))
})
const pack={app:'doom-arcade',version:4}
function fake(model=1, version=4, slot=13, name=pack.app) {
  let sent=0
  const header = new Uint8Array(64)
  header.set(enc.encode('WP2A')); header[4]=1; header[7]=3
  header.set(enc.encode(name),8); new DataView(header.buffer).setUint32(32,version,true)
  const events=[Uint8Array.of(1,2,4),Uint8Array.of(2,slot,7)]
  const link=receiver(async(op,p)=>{
    if (op===0x90a0 && p[0]===254) return Uint8Array.of(0,8,0,0,0,4,model)
    if (op===0x90a7) return Uint8Array.of(0,slot,1)
    assert.equal(p[0],slot)
    if (op===0x90a0) return Uint8Array.of(0,...header)
    assert.equal(op,0x90a5)
    return Uint8Array.of(sent++ ? 0 : 8)
  },()=>events.shift())
  return {link, sent:()=>sent}
}
test('active slot 13, inbox backpressure and unrelated events',async()=>{
  const {link,sent}=fake()
  assert.equal(await link.identify(pack),13)
  assert.deepEqual(await link.ask(enc.encode('DWP4?')),Uint8Array.of(7))
  assert.equal(sent(),2)
})
test('CMF Doom shares the original pack and other names are rejected',async()=>{
  assert.equal(await fake(1,4,13,'CMF Doom').link.identify(pack),13)
  assert.equal(await fake(1,4,13,'FMC Doom').link.identify(pack),13)
  assert.equal(await fake(1,1048577,13,'cmf-doom').link.identify(pack),13)
  await assert.rejects(fake(1,4,13,'CMF Doom II').link.identify(pack))
})
test('newer app revisions can negotiate the same data format',async()=>{
  const {link}=fake(1,5)
  assert.equal(await link.identify(pack),13)
})
test('reject wrong model, v3 and no active app before messaging',async()=>{
  for(const {link,sent} of [fake(2),fake(1,3),fake(1,4,255)]){
    await assert.rejects(link.identify(pack))
    assert.equal(sent(),0)
  }
})

import {readFileSync} from 'node:fs'

test('One store package on both models with WP2 legacy support',async()=>{
  const gbc=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url))).find(x=>x.id==='pocket-gbc')
  const header=readFileSync(new URL('./games/cmf-gbc-1.2.0.wp2app',import.meta.url))
  const name=header.toString('ascii',8,32).replace(/\0+$/,'')
  for(const model of [1,2]) assert.equal(await fake(model,header.readUInt32LE(32),13,name).link.identify(gbc),13)
  assert.equal(await fake(1,27,13,'CMF GBC').link.identify(gbc),13)
  for(const x of [fake(2,27,13,'CMF GBC'),fake(2,1050623,13,name),fake(2,1050624,13,"CMF GBC WP3")])
    await assert.rejects(x.link.identify(gbc))
})
test('WP3 accepts Doom r11 and rejects r10',async()=>{
  assert.equal(await fake(2,11,13,'CMF Doom').link.identify(pack),13)
  await assert.rejects(fake(2,10,13,'CMF Doom').link.identify(pack))
})

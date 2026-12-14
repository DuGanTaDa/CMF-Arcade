import {crc} from './channel.js?v=arcade6'

const encode = value => new TextEncoder().encode(value)
const decode = bytes => new TextDecoder().decode(bytes).replace(/\0/g,'').trim()
const view = bytes => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
export const MAX = 2**21

export function cartridge(name,bytes) {
  if (!/\.gbc?$/i.test(name)) throw Error('Choose a .gb or .gbc file.')
  if (bytes.length<32768 || bytes.length>MAX || bytes[328]>6 || bytes.length!==32768*2**bytes[328])
    throw Error('ROM size must match the header and be between 32 KiB and 2 MiB.')
  if (bytes.slice(308,334).reduce((sum,n)=>sum+n,25)%256)
    throw Error('The cartridge header checksum failed.')
  if (![0,1,2,3,5,6,15,16,17,18,19,25,26,27,28,29,30].includes(bytes[327]) || bytes[329]>5)
    throw Error('This cartridge type is unsupported.')
  return {name,bytes,checksum:crc(bytes),size:bytes.length}
}

export function packets(slot,rom) {
  if (![1,2,3,4].includes(slot)) throw Error('Select a library slot.')
  const header = new Uint8Array(13)
  header.set(encode('ROM4'))
  header[4]=slot
  view(header).setUint32(5,rom.size,true)
  view(header).setUint32(9,rom.checksum,true)
  const blocks=[]
  for (let offset=0; offset<rom.size; offset+=124) {
    const data=rom.bytes.subarray(offset,offset+124)
    const packet=new Uint8Array(4+data.length)
    view(packet).setUint32(0,68+256*blocks.length,true)
    packet.set(data,4)
    blocks.push(packet)
  }
  return {header,blocks}
}

export async function library(link) {
  const bytes=await link.ask(encode('LIST'))
  const magic=decode(bytes.slice(0,4))
  if (!(bytes.length===100 && magic==='LIB8' || bytes.length===54 && magic==='LIB6'))
    throw Error('Open the Pocket GBC library and reconnect.')
  const data=view(bytes)
  const slots=(magic==='LIB8'?[8,31,54,77]:[8,31]).map(offset=>({
    size:data.getUint32(offset,true),
    checksum:data.getUint32(offset+4,true),
    title:decode(bytes.slice(offset+8,offset+23)) || 'Untitled'
  }))
  return {slots,limit:data.getUint32(4,true)}
}

export async function remove(link,slot,checksum) {
  const request=new Uint8Array(9)
  request.set(encode('DROP'))
  request[4]=slot
  view(request).setUint32(5,checksum,true)
  if (decode(await link.ask(request))!=='REMOVED') throw Error('Library changed. Reconnect and try again.')
  const updated=await library(link)
  if (updated.slots[slot-1].size) throw Error('The slot is still occupied.')
  return updated
}

export async function upload(link,slot,rom,progress,signal) {
  const {header,blocks}=packets(slot,rom)
  if (decode(await link.ask(header))!=='READY') throw Error('The watch refused this ROM.')
  await link.sendPackets(blocks,n=>progress(n/blocks.length),signal)
  signal.throwIfAborted()
  if (decode(await link.ask(encode('DONE')))!=='SAVED') throw Error('The watch could not verify or save this ROM.')
  const updated=await library(link)
  const saved=updated.slots[slot-1]
  if (saved.size!==rom.size || saved.checksum!==rom.checksum) throw Error('Library checksum mismatch.')
  return updated
}

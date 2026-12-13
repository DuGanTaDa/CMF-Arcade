export const enc = new TextEncoder()
export const hex = data => Array.from(data, b => b.toString(16).padStart(2,'0')).join('')
export async function hash(data) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
}

export function validate(pack) {
  const digest = /^[0-9a-f]{64}$/
  if (pack?.format !== 'dwp4' || pack.app !== 'doom-arcade' || pack.version !== 4 ||
      !digest.test(pack.tag) || !Array.isArray(pack.files) || pack.files.length !== 41 ||
      !pack.files.every((f,i) => Number.isInteger(f?.bytes) && f.bytes > 0 &&
          f.bytes <= 131072 && (i >= 39 || f.bytes === 131072) && digest.test(f.sha256))) {
    throw Error('This data pack is incompatible with the v4 installer.')
  }
  return pack.files.reduce((sum,f) => sum + f.bytes, 0)
}

export function chunks(i,bytes) {
  const packets=[]
  for (let pos=0;pos<bytes.length;pos+=120) {
    const n=packets.length
    const slice=bytes.subarray(pos,pos+120)
    const packet=new Uint8Array(5+slice.length)
    packet.set([0xda,1,i,n&255,n>>8])
    packet.set(slice,5)
    packets.push(packet)
  }
  return packets
}

export async function install(link, pack, load, report = () => {}, signal) {
  let total = validate(pack)
  let completed = 0, reused = 0
  const check = () => signal?.throwIfAborted()
  check()
  await link.identify(pack)
  const tag = await link.ask(enc.encode('DWP4?'))
  // The first 40 banks are shared. The final table contains build-specific addresses.
  const expected = hex(tag)
  if (expected !== pack.tag) {
    const table = pack.tables?.[expected]
    if (!table) throw Error('The watch expects different data. Check the app version.')
    pack = {...pack, tag: expected, files: [...pack.files.slice(0, 40), table]}
    total = validate(pack)
  }
  async function status(op, i) {
    check()
    const reply = await link.ask(Uint8Array.of(0xda, op, i))
    if (reply.length !== 4 || reply[0] !== 0xda || reply[1] !== op || reply[2] !== i)
      throw Error('Unexpected file reply. Reconnect and resume.')
    if (reply[3] === 2) throw Error('Watch storage failed. Check free space and try again.')
    if (reply[3] > 1) throw Error('Unknown watch status.')
    return reply[3]
  }
  for (const [i,file] of pack.files.entries()) {
    const update = (stage, sent = 0) =>
      report({stage, file:i+1, count:pack.files.length, bytes:completed+sent, total, reused, width:link.width || 1})
    update('Checking')
    if (await status(0,i)) {
      reused++
    } else {
      update('Downloading')
      const bytes = await load(file, signal)
      if (bytes.byteLength !== file.bytes || await hash(bytes) !== file.sha256)
        throw Error('Download verification failed. Retry the installation.')
      const packets=chunks(i,bytes)
      for (let attempt = 1; attempt <= 3; attempt++) {
        check()
        let replay=false
        const progress = count=>{
          if (!count) replay=true
          update(attempt===1 && !replay ? 'Sending' : 'Retrying',Math.min(count*120,file.bytes))
        }
        if (link.sendPackets) {
          await link.sendPackets(packets,progress,signal)
        } else {
          for (const [n,msg] of packets.entries()) {
            check()
            await link.send(msg)
            if ((n+1)%16===0) progress(n+1)
          }
        }
        update('Verifying',file.bytes)
        if (await status(2,i)) break
        link.slow?.()
        if (attempt === 3) throw Error('Watch verification failed three times. Reconnect and resume.')
      }
    }
    completed += file.bytes
    update('Verified')
  }
  check()
  if (hex(await link.ask(Uint8Array.of(0xda,3,41))) !== '444f4e45')
    throw Error('Completion was not confirmed. Check the watch before retrying.')
  return {total,reused}
}

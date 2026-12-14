// The FMC stub accepts four outstanding app messages. Web Bluetooth permits
// only one GATT write at a time, so overlap the stub replies, never the writes.
// MSG replies have no packet ID. Only numbered, repeatable data uses this path.
const MAX = 4
const BUSY = new Set([8,9]) // FULL and PAUSED
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms))

export function dataPipeline({write, sendOne, synchronize, ackTimeout=3000, fixedFour=false}) {
  if (fixedFour && !write) throw Error('Four-packet writes are unavailable on this connection.')
  let width = fixedFour ? MAX : write ? 1 : 0
  let clean=0, singleBusy=0, threshold=1, probeAfter=64
  const stats={full:0,paused:0,peak:1,fallback:0}
  let active = false, closed = false, wake
  const replies = []
  const stopped = () => Error('Watch disconnected. Reconnect to resume.')
  function check(signal) {
    signal?.throwIfAborted()
    if (closed) throw stopped()
  }
  function acknowledge(reply) {
    if (!active || closed) return false
    if (replies.length < MAX) replies.push(reply[0])
    wake?.()
    return true
  }
  async function next(signal) {
    check(signal)
    if (!replies.length) {
      await new Promise(resolve=>{
        const finish = ()=>{
          clearTimeout(timer)
          signal?.removeEventListener('abort',finish)
          wake=undefined
          resolve()
        }
        const timer=setTimeout(finish,ackTimeout)
        wake=finish
        signal?.addEventListener('abort',finish,{once:true})
      })
    }
    check(signal)
    return replies.length ? replies.shift() : null
  }
  function close() {
    closed=true
    wake?.()
  }
  // Fallback codes are aggregate diagnostics for the private speed test.
  // 1 = inbox repeatedly unavailable even at one, 2 = fast write rejected,
  // 3 = lost reply, 4 = receiver file verification failed.
  function slow(reason=4) { if (!fixedFour) { width=0; stats.fallback ||= reason } }

  // Fixed test mode sends four numbered chunks, then drains all four replies.
  // Refused offsets take priority in the next burst. Never switch to serial.
  async function fixedBatches(packets,progress,signal) {
    const rejects=new Uint8Array(packets.length)
    const pending=[]
    let cursor=0,done=0
    active=true
    try {
      while (cursor<packets.length || pending.length) {
        const batch=pending.splice(0,MAX)
        while (batch.length<MAX && cursor<packets.length) batch.push(cursor++)
        stats.peak=Math.max(stats.peak,batch.length)
        for (const index of batch) {
          check(signal)
          await write(packets[index])
        }
        let paused=false
        for (const index of batch) {
          const status=await next(signal)
          if (status===null) throw Error('Four-packet reply timed out. Reconnect to resume.')
          if (status===0) {
            done++
            if (done%16===0 || done===packets.length) progress(done,MAX)
          } else if (BUSY.has(status)) {
            if (status===8) stats.full++
            else {stats.paused++;paused=true}
            if (++rejects[index]>24) throw Error('Watch inbox is busy. Reconnect to resume.')
            pending.push(index)
          } else throw Error('The watch stopped accepting data. Reopen setup.')
        }
        if (paused || pending.length===batch.length) await delay(paused?250:20)
      }
    } finally {
      active=false
      replies.length=0
    }
  }


  async function sendPackets(packets, progress, signal) {
    if (active) throw Error('A watch transfer is already running.')
    const file=packets[0]?.[2]
    const rom=packets[0]?.[0]===0x44
    const valid=rom
      ? packets.every((p,i)=>p.length>4 && p.length<=128 && p[0]===0x44 &&
          (p[1] | p[2]<<8 | p[3]<<16)===i)
      : packets.every((p,i)=>p[0]===0xda && p[1]===1 && p[2]===file &&
        p.length>5 && p.length<=125 && (p[3] | p[4]<<8)===i)
    if (!packets.length || !valid)
      throw Error('Only numbered data from a single file can be pipelined.')
    if (fixedFour) return fixedBatches(packets,progress,signal)
    let cursor=0, done=0
    const flight=[], retry=[]
    function accepted() {
      done++
      if (done%16===0 || done===packets.length) progress(done,width || 1)
    }
    async function serial(start) {
      for(let i=start; i<packets.length; i++) {
        check(signal)
        await sendOne(packets[i])
        accepted()
      }
    }
    if (!width) return serial(0)
    let uncertain=0
    active=true
    try {
      while (cursor<packets.length || flight.length || retry.length) {
        check(signal)
        // On backpressure drain all pending replies, then resend rejected
        // offsets individually before admitting any new data.
        if (retry.length && !flight.length) {
          active=false
          await delay(20)
          for (const i of retry) {
            check(signal)
            await sendOne(packets[i])
            accepted()
          }
          retry.length=0
          if (singleBusy>=3) {
            slow(1)
            return await serial(cursor)
          }
          active=true
        }
        while (!retry.length && cursor<packets.length && flight.length<width) {
          check(signal)
          flight.push(cursor)
          stats.peak=Math.max(stats.peak,flight.length)
          try {
            await write(packets[cursor++])
          } catch (err) {
            check(signal)
            // A timed-out browser write might still be pending. Never start
            // another GATT operation on that connection.
            if (err.name==='TimeoutError') throw err
            if (!['NetworkError','NotSupportedError','InvalidModificationError','OperationError'].includes(err.name))
              throw err
            uncertain=2
            break
          }
        }
        if (uncertain) break
        if (!flight.length) continue
        const status=await next(signal)
        if (status===null) {uncertain=3;break}
        const index=flight.shift()
        if (status===0) {
          accepted()
          if (!retry.length) {
            singleBusy=0
            clean++
            if (clean>=threshold && width<MAX) {
              width=width===1 ? 2 : (probeAfter===64 ? MAX : width+1)
              clean=0
              threshold=probeAfter===64 ? 16 : probeAfter
            }
            if (clean>=1024 && width===MAX) probeAfter=64
          }
        } else if (BUSY.has(status)) {
          if (status===8) stats.full++
          else stats.paused++
          if (!retry.length) {
            // One reduction per burst, even if several offsets were refused.
            // Failures at a higher width should not disable a stable lower width.
            singleBusy=width===1 ? singleBusy+1 : 0
            width=Math.max(1,width-1)
            clean=0
            threshold=width===1 ? 8 : probeAfter
            probeAfter=Math.min(1024,probeAfter*2)
          }
          retry.push(index)
        } else {
          throw Error('The watch stopped accepting data. Reopen setup.')
        }
      }
    } finally {
      active=false
      replies.length=0
    }
    if (uncertain) {
      // With one missing FIFO reply we cannot know which offset was lost.
      // A distinct PING reply separates old ACKs from the serial replay.
      slow(uncertain)
      check(signal)
      await synchronize()
      done=0
      progress(0,1)
      await serial(0)
    }
  }
  return {sendPackets,acknowledge,close,slow,get stats(){return {...stats}},get active(){return active},get width(){return width || 1}}
}

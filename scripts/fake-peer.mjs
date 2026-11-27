// Имитатор второго ПК для проверки без второго компьютера.
//
//   node scripts/fake-peer.mjs [ник] [--app <ip>:<tcp-порт>]
//
// Рассылает пакет «я тут» (UDP broadcast, порт 47800), слушает прямые
// сообщения (TCP) и печатает всё, что пришло. На приглашение сам отвечает
// «принять» (начинает объявлять то же пати). Звука нет: WebRTC в Node нет,
// поэтому offer от приложения только печатается.
//
// На одном ПК с приложением порт 47800 занят им (Windows не даёт его делить),
// и имитатор не слышит пакеты приложения — только шлёт свои. Тогда адрес
// приложения передаётся через --app (TCP-порт — команда net_info).
//
// Команды в консоли: invite [id] — позвать (без id — приложение из --app),
// leave — выйти из пати, mute — переключить микрофон, quit — выход.

import dgram from 'node:dgram'
import net from 'node:net'
import os from 'node:os'
import readline from 'node:readline'
import { randomUUID } from 'node:crypto'

const PORT = 47800
const args = process.argv.slice(2)
const appIdx = args.indexOf('--app')
const appAddr = appIdx >= 0 ? args.splice(appIdx, 2)[1] : null
const nick = args[0] ?? 'Имитатор'
const id = `fake-${randomUUID()}`
const state = { party: null, muted: false }
const peers = new Map() // id → { ip, port, nick }
if (appAddr) {
  const [ip, port] = appAddr.split(':')
  // Настоящий id приложения узнаем из первого его сообщения.
  peers.set('app', { ip, port: Number(port), nick: 'приложение' })
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

function broadcastTargets() {
  const out = new Set(['255.255.255.255'])
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue
      const ip = i.address.split('.').map(Number)
      const mask = i.netmask.split('.').map(Number)
      out.add(ip.map((b, k) => (b | (~mask[k] & 255)) >>> 0).join('.'))
    }
  }
  return [...out]
}

// ── TCP: прямые сообщения ────────────────────────────────────────────────
const server = net.createServer((sock) => {
  let buf = ''
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 1)
      onMessage(sock.remoteAddress, line)
    }
  })
  sock.on('error', () => {})
})

const outgoing = new Map() // "ip:port" → socket
function send(to, body) {
  const p = peers.get(to)
  if (!p) return log('нет такого ПК в сети:', to)
  const key = `${p.ip}:${p.port}`
  let s = outgoing.get(key)
  if (!s || s.destroyed) {
    s = net.connect(p.port, p.ip)
    s.on('error', (e) => log('TCP ошибка', key, e.message))
    outgoing.set(key, s)
  }
  s.write(`${JSON.stringify({ v: 1, from: id, ...body })}\n`)
  log('→', body.t, 'для', p.nick)
}

function onMessage(ip, line) {
  let m
  try {
    m = JSON.parse(line)
  } catch {
    return log('← мусор от', ip)
  }
  if (!peers.has(m.from) && peers.has('app')) {
    peers.set(m.from, peers.get('app'))
    log(`id приложения: ${m.from}`)
  }
  const who = peers.get(m.from)?.nick ?? m.from
  log('←', m.t, 'от', who, m.party ? `пати ${m.party.slice(0, 8)}` : '')
  if (m.t === 'invite') {
    state.party = m.party
    log('   принимаю приглашение')
    announce()
  }
}

// ── UDP: пакет «я тут» ───────────────────────────────────────────────────
const udp = dgram.createSocket({ type: 'udp4' })
// Отдельный сокет на свободном порту для отправки: работает, даже если 47800 занят.
const sender = dgram.createSocket({ type: 'udp4' })
udp.on('message', (data, rinfo) => {
  let a
  try {
    a = JSON.parse(data.toString('utf8'))
  } catch {
    return
  }
  if (a.app !== 'lan-voice' || a.id === id) return
  const known = peers.get(a.id)
  peers.set(a.id, { ip: rinfo.address, port: a.port, nick: a.nick })
  if (!known || known.party !== a.party || known.muted !== a.muted) {
    log(`видим ${a.nick} (${a.host}, ${rinfo.address}:${a.port}) id=${a.id}`, a.party ? `пати ${a.party.slice(0, 8)}` : 'без пати', a.muted ? 'mute' : '')
  }
  Object.assign(peers.get(a.id), { party: a.party, muted: a.muted })
})

function announce() {
  const payload = JSON.stringify({
    v: 1,
    app: 'lan-voice',
    id,
    nick,
    host: `${os.hostname()}-fake`,
    port: server.address().port,
    party: state.party,
    muted: state.muted
  })
  for (const t of broadcastTargets()) sender.send(payload, PORT, t)
}

udp.on('error', (e) => log(`порт ${PORT} занят (${e.code}) — пакеты приложения не слышу, только шлю свои`))
server.listen(0, '0.0.0.0', () => {
  sender.bind(0, () => {
    sender.setBroadcast(true)
    udp.bind(PORT)
    log(`имитатор «${nick}» id=${id}, TCP ${server.address().port}, рассылка на ${broadcastTargets().join(', ')}`)
    announce()
    setInterval(announce, 1000)
  })
})

readline.createInterface({ input: process.stdin }).on('line', (cmd) => {
  const [c, arg] = cmd.trim().split(/\s+/)
  if (c === 'invite') {
    state.party ??= randomUUID()
    announce()
    send(arg ?? [...peers.keys()].find((k) => k !== 'app') ?? 'app', { t: 'invite', party: state.party })
  } else if (c === 'leave') {
    state.party = null
    announce()
  } else if (c === 'mute') {
    state.muted = !state.muted
    announce()
  } else if (c === 'quit') process.exit(0)
})

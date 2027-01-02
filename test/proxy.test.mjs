import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { buildSingBoxConfig, computeAssignments, displayOrder, extractFromZip, forwardRequest, parseSingBoxSubscription, repairPlaintextTls, testThroughProxy } from '../proxy.js'

test('parseSingBoxSubscription keeps node outbounds in order and drops groups, rules and inbounds', () => {
  const json = {
    inbounds: [{ type: 'tun', tag: 'tun-in' }],
    route: { rules: [{ domain: ['example.com'], outbound: 'g' }], final: 'g' },
    outbounds: [
      { type: 'selector', tag: 'g', outbounds: ['HK 01'] },
      { type: 'vless', tag: 'HK 01', server: 'a.example', server_port: 443, uuid: 'u' },
      { type: 'direct', tag: 'direct' },
      { type: 'vmess', tag: 'JP 02', server: 'b.example', server_port: 443, uuid: 'u', detour: 'g' },
      { type: 'urltest', tag: 'auto', outbounds: ['HK 01'] },
      { type: 'block', tag: 'block' },
    ],
  }
  const nodes = parseSingBoxSubscription(json)
  assert.deepEqual(nodes.map((n) => [n.id, n.name, n.type]), [['n0', 'HK 01', 'vless'], ['n1', 'JP 02', 'vmess']])
  assert.equal(nodes[0].config.tag, 'n0')
  assert.equal('detour' in nodes[1].config, false)
  assert.throws(() => parseSingBoxSubscription({}), /sing-box/)
  assert.throws(() => parseSingBoxSubscription({ outbounds: [{ type: 'direct', tag: 'd' }] }), /没有可用/)
})

test('repairPlaintextTls drops a wrong TLS flag on a plaintext vmess server and leaves others alone', async () => {
  const server = net.createServer((socket) => {
    socket.once('data', () => { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const nodes = [
      { id: 'n0', name: 'plain vmess', type: 'vmess', config: { type: 'vmess', tag: 'n0', server: '127.0.0.1', server_port: port, tls: { enabled: true, server_name: 'example.test' }, transport: { type: 'ws', path: '/', headers: { Host: 'x' } } } },
      { id: 'n1', name: 'already plain', type: 'vmess', config: { type: 'vmess', tag: 'n1', server: '127.0.0.1', server_port: port, transport: { type: 'ws', path: '/' } } },
      { id: 'n2', name: 'vless untouched', type: 'vless', config: { type: 'vless', tag: 'n2', server: '127.0.0.1', server_port: port, tls: { enabled: true } } },
    ]
    const result = await repairPlaintextTls(nodes, { timeoutMs: 1500 })
    assert.equal(result.checked, 1)
    assert.equal(result.repaired, 1)
    assert.deepEqual(result.fixed, ['plain vmess'])
    assert.equal(nodes[0].config.tls.enabled, false)
    assert.equal('tls' in nodes[1].config, false)
    assert.equal(nodes[2].config.tls.enabled, true)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('buildSingBoxConfig makes one mixed inbound per enabled node routed to that node', () => {
  const nodes = [
    { id: 'n0', config: { type: 'vless', tag: 'n0', server: 'a.example', server_port: 443 } },
    { id: 'n2', config: { type: 'trojan', tag: 'n2', server: 'b.example', server_port: 443 } },
  ]
  const cfg = buildSingBoxConfig(nodes, [20001, 20002])
  assert.deepEqual(cfg.inbounds.map((i) => [i.type, i.tag, i.listen, i.listen_port]), [['mixed', 'in-n0', '127.0.0.1', 20001], ['mixed', 'in-n2', '127.0.0.1', 20002]])
  assert.deepEqual(cfg.route.rules.map((r) => [r.inbound[0], r.action, r.outbound]), [['in-n0', 'route', 'n0'], ['in-n2', 'route', 'n2']])
  assert.deepEqual(cfg.outbounds.map((o) => o.tag), ['n0', 'n2', 'direct'])
  assert.equal(cfg.route.final, 'direct')
  assert.equal('proxy-groups' in cfg, false)
  assert.equal('rules' in cfg, false)
})

test('displayOrder keeps subscription order and only pushes disabled or invalid nodes to the end', () => {
  const nodes = [
    { id: 'n0', enabled: true, ok: false },
    { id: 'n1', enabled: true, ok: true },
    { id: 'n2', enabled: false, ok: null },
    { id: 'n3', enabled: true, ok: true },
    { id: 'n4', enabled: true, ok: null },
  ]
  assert.deepEqual(displayOrder(nodes).map((n) => n.id), ['n1', 'n3', 'n0', 'n2', 'n4'])
})

test('computeAssignments is sticky and reports an alert only when usable nodes are fewer than active APIs', () => {
  const accounts = [
    { id: 'a', enabled: true, apiKey: 'k1' },
    { id: 'b', enabled: true, apiKey: 'k2' },
    { id: 'c', enabled: false, apiKey: 'k3' },
    { id: 'd', enabled: true, apiKey: '' },
  ]
  const nodes = [
    { id: 'n0', enabled: true, ok: true, latencyMs: 90 },
    { id: 'n1', enabled: true, ok: true, latencyMs: 30 },
    { id: 'n2', enabled: true, ok: true, latencyMs: 60 },
    { id: 'n3', enabled: false, ok: true, latencyMs: 10 },
    { id: 'n4', enabled: true, ok: false, latencyMs: 5 },
  ]
  // First pick: the fastest usable nodes (n1 30ms, n2 60ms).
  let r = computeAssignments(accounts, nodes, {})
  assert.deepEqual(r.assignments, { a: 'n1', b: 'n2' })
  assert.equal(r.alert, null)
  // Sticky: a keeps n1 even though n0 is now faster; a surplus changes nothing.
  r = computeAssignments(accounts, nodes.map((n) => (n.id === 'n0' ? { ...n, latencyMs: 1 } : n)), r.assignments)
  assert.deepEqual(r.assignments, { a: 'n1', b: 'n2' })
  // n2 lost -> b moves to the fastest free usable node (n0).
  r = computeAssignments(accounts, nodes.map((n) => (n.id === 'n2' ? { ...n, ok: false } : n)), { a: 'n1', b: 'n2' })
  assert.deepEqual(r.assignments, { a: 'n1', b: 'n0' })
  // Only one usable node for two active accounts -> one direct + alert.
  r = computeAssignments(accounts, nodes.map((n) => (n.id === 'n1' ? n : { ...n, ok: false })), { a: 'n1', b: 'n0' })
  assert.deepEqual(r.assignments, { a: 'n1' })
  assert.deepEqual(r.direct, ['b'])
  assert.equal(r.alert.activeApis, 2)
  assert.equal(r.alert.usableNodes, 1)
  assert.equal(r.alert.missing, 1)
})

test('extractFromZip finds the binary entry in a stored zip', () => {
  const name = Buffer.from('sing-box-1.14.13-windows-amd64/sing-box.exe')
  const data = Buffer.from('MZ-binary')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(name.length, 28)
  const cdOffset = local.length + name.length + data.length
  const cdSize = central.length + name.length
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(cdOffset, 16)
  const zip = Buffer.concat([local, name, data, central, name, eocd])
  assert.equal(extractFromZip(zip, /(^|\/)sing-box(\.exe)?$/).toString(), 'MZ-binary')
  assert.equal(extractFromZip(zip, /nothing-here/), null)
})

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

test('forwardRequest streams requests and responses through a CONNECT proxy', async () => {
  const upstream = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      if (req.url === '/api/v1/models?type=hosted') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ auth: req.headers.authorization ?? null, host: req.headers.host, body }))
      } else {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write('data: one\n\n')
        setTimeout(() => { res.write('data: two\n\n'); res.end() }, 20)
      }
    })
  })
  const upstreamPort = await listen(upstream)
  const proxy = net.createServer((client) => {
    let buf = ''
    const onData = (chunk) => {
      buf += chunk.toString('latin1')
      const idx = buf.indexOf('\r\n\r\n')
      if (idx < 0) return
      client.removeListener('data', onData)
      const rest = buf.slice(idx + 4)
      const target = net.connect(upstreamPort, '127.0.0.1', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (rest) target.write(Buffer.from(rest, 'latin1'))
        client.pipe(target)
        target.pipe(client)
      })
      target.on('error', () => client.destroy())
      client.on('error', () => target.destroy())
    }
    client.on('data', onData)
    client.on('error', () => {})
  })
  const proxyPort = await listen(proxy)
  const relay = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    forwardRequest(req, res, proxyPort, url.pathname + url.search, { host: '127.0.0.1', port: upstreamPort, tls: false })
  })
  const relayPort = await listen(relay)
  try {
    const res = await fetch(`http://127.0.0.1:${relayPort}/api/v1/models?type=hosted`, { headers: { Authorization: 'Bearer test-key' } })
    const json = await res.json()
    assert.equal(res.status, 200)
    assert.equal(json.auth, 'Bearer test-key')
    assert.equal(json.host, '127.0.0.1')
    const sse = await fetch(`http://127.0.0.1:${relayPort}/api/v1/responses`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stream: true }) })
    assert.equal(await sse.text(), 'data: one\n\ndata: two\n\n')
    // A node probe accepts any HTTP status through the node's local port.
    assert.equal(await testThroughProxy(proxyPort, 3000, { host: '127.0.0.1', port: upstreamPort, tls: false }), true)
  } finally {
    relay.closeAllConnections?.()
    upstream.closeAllConnections?.()
    relay.close()
    proxy.close()
    upstream.close()
  }
})

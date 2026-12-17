// Ejecuta activate(orca) de src/worker.ts sobre un host simulado.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const REPO = 'repo1::/ruta/PROYECTO'
main.usarLectorPadres(async () => new Map())
const ISSUES = `${REPO}::workspace:aaaa-1111`
const BACKEND = `${REPO}::workspace:bbbb-2222`

const SESIONES = [
  { sessionId: 's1', agent: 'claude', title: '#101 login roto', workspaceId: ISSUES, hostId: 'local', branch: null, createdAt: 1, updatedAt: 100, messageCount: 10, totalTokens: 0, running: false },
  { sessionId: 's2', agent: 'claude', title: 'Revisión de dependencias', workspaceId: BACKEND, hostId: 'local', branch: null, createdAt: 1, updatedAt: 300, messageCount: 5, totalTokens: 0, running: true },
  { sessionId: 's3', agent: 'claude', title: '#102 búsqueda lenta', workspaceId: ISSUES, hostId: 'local', branch: null, createdAt: 1, updatedAt: 200, messageCount: 3, totalTokens: 0, running: false },
  // Mismo espacio con otro prefijo: debe casar por la parte final.
  { sessionId: 's4', agent: 'codex', title: 'otra', workspaceId: 'x::y::workspace:aaaa-1111', hostId: 'local', branch: null, createdAt: 1, updatedAt: 50, messageCount: 1, totalTokens: 0, running: false },
  { sessionId: 's5', agent: 'claude', title: '', workspaceId: null, hostId: 'local', branch: null, createdAt: 1, updatedAt: 10, messageCount: 0, totalTokens: 0, running: false }
]

function host() {
  return mockHost({
    capabilities: ['history:read', 'workspace:read', 'workspace:write', 'agent:launch'],
    results: {
      'workspace.list': {
        workspaces: [
          { id: BACKEND, kind: 'worktree', name: 'BACKEND', project: 'MAIN', path: '/ruta/PROYECTO', branch: null, hostId: 'local' },
          { id: ISSUES, kind: 'worktree', name: 'ISSUES', project: 'MAIN', path: '/ruta/PROYECTO', branch: null, hostId: 'local' },
          { id: `${REPO}::workspace:cccc-3333`, kind: 'worktree', name: 'EMPTY', project: 'MAIN', path: '/ruta/PROYECTO', branch: null, hostId: 'local' }
        ],
        truncated: false
      },
      'agent.listSessions': (params: { workspaceId?: string }) => ({
        sessions: SESIONES.filter((x) => !params?.workspaceId || x.workspaceId === params.workspaceId),
        truncated: false
      }),
      'agent.resume': { terminalId: 't1', started: true },
      'workspace.open': { opened: true },
      'terminal.focus': { focused: true }
    }
  })
}

test('agrupa por espacio, ordena y deja aparte las que no tienen espacio', async () => {
  main.usarLector(async () => [])
  const h = host()
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('historial.cargar')
  assert.equal(r.total, 5)
  assert.deepEqual(r.espacios.map((e) => e.nombre), ['BACKEND', 'ISSUES'])
  const issues = r.espacios[1]
  assert.deepEqual(issues.sesiones.map((s) => s.sessionId), ['s3', 's1', 's4'])
  assert.equal(issues.sesiones[2].workspaceId, ISSUES)
  assert.deepEqual(r.sinEspacio.map((s) => s.sessionId), ['s5'])
  assert.equal(r.sinEspacio[0].title, '')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('reanudar llama a agent.resume y lleva al espacio', async () => {
  const h = host()
  const worker = await mountWorker(main, { host: h })
  const r = await worker.request('historial.reanudar', { sessionId: 's1', agent: 'claude', workspaceId: ISSUES })
  assert.equal(r.ok, true)
  assert.deepEqual(h.callsOf('agent.resume')[0], { workspaceId: ISSUES, agent: 'claude', sessionId: 's1' })
  assert.equal(h.callsOf('workspace.open').length, 1)
  assert.equal(h.callsOf('terminal.focus').length, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('la base interna manda: coloca en su espacio real y pone el nombre de Orca', async () => {
  // s1 está en ISSUES según la API, pero Orca dice que es de BACKEND y le puso nombre.
  main.usarLector(async () => [
    { nativo: 's1', agente: 'claude', espacio: BACKEND, nombre: 'Nombre puesto en Orca', actualizado: 999, viva: null },
    // Solo en la base interna (la API no la devuelve).
    { nativo: 's9', agente: 'claude', espacio: ISSUES, nombre: null, actualizado: 5, viva: 'live' },
    // Espacio que ya no existe: va a «sin espacio».
    { nativo: 's8', agente: 'claude', espacio: 'r::/p::workspace:borrado', nombre: 'vieja', actualizado: 1, viva: null }
  ])
  const worker = await mountWorker(main, { host: host() })
  const r = await worker.request('historial.cargar')
  const seg = r.espacios.find((e) => e.nombre === 'BACKEND')!
  assert.deepEqual(seg.sesiones.map((s) => [s.sessionId, s.title]), [['s1', 'Nombre puesto en Orca'], ['s2', 'Revisión de dependencias']])
  const tic = r.espacios.find((e) => e.nombre === 'ISSUES')!
  assert.deepEqual(tic.sesiones.map((s) => s.sessionId), ['s3', 's4', 's9'])
  assert.equal(tic.sesiones[2].running, true)
  assert.deepEqual(r.sinEspacio.map((s) => s.sessionId), ['s5', 's8'])
  assert.equal(r.avisoBd, null)
  await worker.deactivate()
})

test('si la base interna falla, avisa y sigue con la API', async () => {
  main.usarLector(async () => {
    throw new Error('no such table')
  })
  const worker = await mountWorker(main, { host: host() })
  const r = await worker.request('historial.cargar')
  assert.equal(r.total, 5)
  assert.equal(r.avisoBd, 'no such table')
  await worker.deactivate()
})

test('manda los antepasados aunque estén vacíos y anota el padre', async () => {
  const VACIO = `${REPO}::workspace:cccc-3333`
  // ISSUES cuelga de EMPTY; EMPTY no tiene conversaciones pero debe ir para hacer de rama.
  main.usarLectorPadres(async () => new Map([[ISSUES, VACIO], [VACIO, null]]))
  main.usarLector(async () => [])
  const worker = await mountWorker(main, { host: host() })
  const r = await worker.request('historial.cargar')
  const vacio = r.espacios.find((e) => e.nombre === 'EMPTY')
  assert.ok(vacio, 'el padre vacío viene')
  assert.equal(vacio!.sesiones.length, 0)
  assert.equal(r.espacios.find((e) => e.nombre === 'ISSUES')!.padre, VACIO)
  assert.equal(r.avisoPadres, null)
  main.usarLectorPadres(async () => {
    throw new Error('orca no responde')
  })
  const r2 = await (await mountWorker(main, { host: host() })).request('historial.cargar')
  assert.equal(r2.avisoPadres, 'orca no responde')
  assert.equal(r2.espacios.find((e) => e.nombre === 'ISSUES')!.padre, null)
  main.usarLectorPadres(async () => new Map())
  await worker.deactivate()
})

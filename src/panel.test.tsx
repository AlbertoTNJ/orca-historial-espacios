// `orca plugin test .` runs this in Node with the same runtime Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Historial } from './protocol'

const W1 = 'r::/p::workspace:1'
const W2 = 'r::/p::workspace:2'

const plano: Historial = {
  espacios: [
    {
      id: W1,
      nombre: 'BACKEND',
      proyecto: 'MAIN',
      padre: null,
      sesiones: [{ sessionId: 'a', agent: 'claude', title: 'Revisión de dependencias', updatedAt: 1797500000000, messageCount: 4, running: false, workspaceId: W1 }]
    },
    {
      id: W2,
      nombre: 'ISSUES',
      proyecto: 'MAIN',
      padre: null,
      sesiones: [
        { sessionId: 'b', agent: 'claude', title: '#101 login roto', updatedAt: 1797500000000, messageCount: 9, running: false, workspaceId: W2 },
        { sessionId: 'c', agent: 'claude', title: '#102 búsqueda lenta', updatedAt: 1797400000000, messageCount: 2, running: false, workspaceId: W2 }
      ]
    }
  ],
  sinEspacio: [{ sessionId: 'd', agent: 'claude', title: 'vieja', updatedAt: 1, messageCount: 1, running: false, workspaceId: null }],
  total: 4,
  truncado: false,
  avisoPadres: null,
  avisoBd: null,
  cargadoEn: 0
}

const texto = (view: { tree(): unknown }) => JSON.stringify(view.tree())

test('pinta el árbol, busca sin acentos y reanuda (es)', async () => {
  const llamadas: unknown[] = []
  const host = mockHost({
    requests: {
      'historial.cargar': () => plano,
      'historial.reanudar': (input) => {
        llamadas.push(input)
        return { ok: true, started: true }
      },
      'historial.abrirEspacio': () => ({ ok: true })
    }
  })
  const view = await mount(panel, { host, locale: 'es-ES' })
  const arbol = { role: 'tree' } as const
  assert.ok(view.find(arbol), 'hay árbol')
  assert.ok(texto(view).includes('4 conversaciones en 2 espacios'), texto(view).slice(0, 400))

  // «busqueda» encuentra «búsqueda» y abre su rama.
  await view.type({ label: 'Buscar conversaciones' }, 'busqueda')
  assert.ok(texto(view).includes('1 de 4 conversaciones'))
  assert.ok(view.expandedOf(arbol).includes(`w:${W2}`))

  await view.type({ label: 'Buscar conversaciones' }, '', { replace: true })
  await view.expand(arbol, `w:${W2}`)
  await view.selectItem(arbol, 's:b')
  assert.ok(texto(view).includes('#101 login roto'))
  await view.press({ text: 'Reanudar' })
  assert.deepEqual(llamadas, [{ sessionId: 'b', agent: 'claude', workspaceId: W2 }])
  assert.ok(texto(view).includes('Conversación reanudada.'))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('speaks English when Orca is in English', async () => {
  const host = mockHost({
    requests: {
      'historial.cargar': () => plano,
      'historial.reanudar': () => ({ ok: false, error: 'boom' })
    }
  })
  const view = await mount(panel, { host, locale: 'en-US' })
  const arbol = { role: 'tree' } as const
  assert.ok(texto(view).includes('4 conversations in 2 workspaces'))
  assert.ok(texto(view).includes('No workspace'))
  await view.expand(arbol, `w:${W1}`)
  await view.selectItem(arbol, 's:a')
  await view.press({ text: 'Resume' })
  assert.ok(texto(view).includes("Couldn't resume it: boom"))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

const RAIZ = 'r::/p::workspace:raiz'
const MEDIO = 'r::/p::workspace:medio'
const HOJA = 'r::/p::workspace:hoja'
const anidado: Historial = {
  espacios: [
    { id: RAIZ, nombre: 'PRODUCTS', proyecto: 'MAIN', padre: null, sesiones: [] },
    { id: MEDIO, nombre: 'CUSTOMERS', proyecto: 'MAIN', padre: RAIZ, sesiones: [] },
    {
      id: HOJA,
      nombre: 'ACME',
      proyecto: 'MAIN',
      padre: MEDIO,
      sesiones: [
        { sessionId: 'p1', agent: 'claude', title: 'Integración de pagos', updatedAt: 2, messageCount: 3, running: false, workspaceId: HOJA },
        { sessionId: 'p2', agent: 'claude', title: 'Informe de vulnerabilidades', updatedAt: 1, messageCount: 3, running: false, workspaceId: HOJA }
      ]
    }
  ],
  sinEspacio: [],
  total: 2,
  truncado: false,
  avisoPadres: null,
  avisoBd: null,
  cargadoEn: 0
}

type Item = { key: string; description?: string; children?: Item[] }

test('cuelga cada espacio de su padre y la búsqueda conserva la ruta', async () => {
  const host = mockHost({ requests: { 'historial.cargar': () => anidado } })
  const view = await mount(panel, { host, locale: 'es-ES' })
  const arbol = { role: 'tree' } as const
  // PRODUCTS › CUSTOMERS › ACME › conversaciones
  const items = (view.find(arbol) as unknown as { props: { items: Item[] } }).props.items
  assert.equal(items.length, 1)
  assert.equal(items[0].key, `w:${RAIZ}`)
  assert.equal(items[0].description, '2 conversaciones')
  const medio = items[0].children![0]
  assert.equal(medio.key, `w:${MEDIO}`)
  const hoja = medio.children![0]
  assert.equal(hoja.key, `w:${HOJA}`)
  assert.deepEqual(hoja.children!.map((c) => c.key), ['s:p1', 's:p2'])
  assert.ok(texto(view).includes('2 conversaciones en 1 espacios'))

  await view.type({ label: 'Buscar conversaciones' }, 'vulnerab')
  assert.deepEqual(view.expandedOf(arbol), [`w:${RAIZ}`, `w:${MEDIO}`, `w:${HOJA}`])
  assert.ok(texto(view).includes('1 de 2 conversaciones'))

  // Buscar por el nombre de un espacio intermedio trae todo lo que cuelga de él.
  await view.type({ label: 'Buscar conversaciones' }, 'customers', { replace: true })
  assert.ok(texto(view).includes('2 de 2 conversaciones'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

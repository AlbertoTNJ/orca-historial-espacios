// Worker: groups Orca's agent session history by workspace (nested by parent workspace).
//
// Sources:
// 1. Orca's internal database (agent-session-domain.db), READ-ONLY via the system sqlite3.
//    It is the only place that knows which Orca workspace a conversation belongs to when
//    several workspaces share one folder. Not a public API: if Orca changes that table, this
//    part finds nothing, the panel shows a warning and falls back to grouping by folder.
//    macOS only (the database path is macOS-specific).
// 2. The official agent.listSessions (history:read): groups by FOLDER and also returns
//    sessions Orca did not launch. At most 200 per call.
// 3. Parent workspaces: `orca worktree list --json` (parentWorktreeId); the plugin API
//    doesn't expose it.
//
// Fuentes: la BD interna de Orca (solo lectura, solo macOS) sabe el espacio real; la API
// oficial agrupa por carpeta; el padre de cada espacio sale de `orca worktree list`.
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Espacio, Historial, Sesion } from './protocol'

const LIMITE_SESIONES = 200
const EN_PARALELO = 8
const BD_ORCA = join(homedir(), 'Library', 'Application Support', 'orca', 'agent-session-domain.db')

type SesionOrca = {
  sessionId: string
  agent: string
  title: string
  workspaceId: string | null
  updatedAt: number
  messageCount: number
  running: boolean
}

/** Una fila de la base interna de Orca. */
export type RegistroOrca = {
  nativo: string
  agente: string
  espacio: string | null
  nombre: string | null
  actualizado: number | null
  viva: string | null
}

export type LectorRegistros = () => Promise<RegistroOrca[]>

const CONSULTA = `
select adopted_native_id as nativo,
       json_extract(record_json,'$.provider') as agente,
       json_extract(record_json,'$.location.workspaceId') as espacio,
       json_extract(record_json,'$.conversationName') as nombre,
       json_extract(record_json,'$.updatedAt') as actualizado,
       json_extract(record_json,'$.lease.claimStatus') as viva
from agent_session_records
where adopted_native_id is not null`

/** Lee la base interna con el sqlite3 del sistema, en solo lectura. */
export const leerRegistrosOrca: LectorRegistros = () =>
  new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') {
      return reject(new Error('macOS only / solo macOS'))
    }
    execFile(
      '/usr/bin/sqlite3',
      ['-readonly', '-json', BD_ORCA, CONSULTA],
      { maxBuffer: 32 * 1024 * 1024, timeout: 20000 },
      (err, stdout) => {
        if (err) return reject(err)
        const txt = stdout.trim()
        try {
          resolve(txt ? (JSON.parse(txt) as RegistroOrca[]) : [])
        } catch (e) {
          reject(e)
        }
      }
    )
  })

async function enParalelo<T>(lista: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, lista.length) }, async () => {
      while (i < lista.length) await fn(lista[i++])
    })
  )
}

/** El identificador de espacio puede venir con distinto prefijo; si no casa entero, se prueba
 *  por la parte final `workspace:<uuid>` o `folder:<uuid>`. */
function claveCorta(id: string): string {
  const m = /(workspace:[0-9a-f-]+|folder:[0-9a-f-]+)$/i.exec(id)
  return m ? m[1].toLowerCase() : id
}

function mensajeError(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}

/** Para cada espacio, su padre en el árbol de Orca. La API de plugins no lo da; sale del
 *  comando oficial `orca worktree list --json` (campo parentWorktreeId). */
export type LectorPadres = () => Promise<Map<string, string | null>>

const ORCA_CLI = process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca'

export const leerPadresOrca: LectorPadres = () =>
  new Promise((resolve, reject) => {
    execFile(
      ORCA_CLI,
      ['worktree', 'list', '--limit', '10000', '--json'],
      { maxBuffer: 64 * 1024 * 1024, timeout: 30000 },
      (err, stdout) => {
        if (err) return reject(err)
        try {
          const d = JSON.parse(stdout.slice(stdout.indexOf('{'))) as {
            result?: { worktrees?: { id: string; parentWorktreeId?: string | null }[] }
          }
          const m = new Map<string, string | null>()
          for (const w of d.result?.worktrees ?? []) m.set(w.id, w.parentWorktreeId ?? null)
          resolve(m)
        } catch (e) {
          reject(e)
        }
      }
    )
  })

let lectorPadres: LectorPadres = leerPadresOrca
/** Solo para pruebas: sustituye la lectura de padres. */
export function usarLectorPadres(fn: LectorPadres): void {
  lectorPadres = fn
}

let lectorActual: LectorRegistros = leerRegistrosOrca
/** Solo para pruebas: sustituye la lectura de la base interna. */
export function usarLector(fn: LectorRegistros): void {
  lectorActual = fn
}

export async function cargarHistorial(orca: OrcaWorkerApi): Promise<Historial> {
  const leer = lectorActual
  let padres = new Map<string, string | null>()
  let avisoPadres: string | null = null
  const [lista] = await Promise.all([
    orca.host.call('workspace.list', {}),
    lectorPadres().then(
      (m) => {
        padres = m
      },
      (e) => {
        avisoPadres = mensajeError(e)
        orca.log(`padres: ${avisoPadres}`)
      }
    )
  ])

  const porId = new Map<string, Espacio>()
  const porClaveCorta = new Map<string, Espacio>()
  for (const w of lista.workspaces) {
    const espacio: Espacio = {
      id: w.id,
      nombre: w.name || w.branch || w.path,
      proyecto: w.project || '',
      padre: null,
      sesiones: []
    }
    porId.set(w.id, espacio)
    porClaveCorta.set(claveCorta(w.id), espacio)
  }
  const buscaEspacio = (id: string | null | undefined) =>
    id ? porId.get(id) ?? porClaveCorta.get(claveCorta(id)) : undefined

  // Fuente 2: oficial, por carpeta. Solo los espacios que son carpeta/repositorio (los
  // espacios «workspace:…» comparten carpeta y la API no los distingue) y las 200 últimas.
  let truncado = false
  const oficiales = new Map<string, SesionOrca>()
  const anota = (r: { sessions: SesionOrca[]; truncated: boolean }, cuentaCorte: boolean) => {
    if (cuentaCorte && r.truncated) truncado = true
    for (const s of r.sessions) if (!oficiales.has(s.sessionId)) oficiales.set(s.sessionId, s)
  }
  const carpetas = lista.workspaces.filter(
    (w) => (!w.hostId || w.hostId === 'local') && !/::workspace:/.test(w.id)
  )
  await enParalelo(carpetas, EN_PARALELO, async (w) => {
    try {
      anota(await orca.host.call('agent.listSessions', { workspaceId: w.id, limit: LIMITE_SESIONES }), true)
    } catch (e) {
      orca.log(`listSessions ${w.name}: ${mensajeError(e)}`)
    }
  })
  anota(await orca.host.call('agent.listSessions', { limit: LIMITE_SESIONES }), false)

  // Fuente 1: la base interna, que sabe el espacio real.
  let registros: RegistroOrca[] = []
  let avisoBd: string | null = null
  try {
    registros = await leer()
  } catch (e) {
    avisoBd = mensajeError(e)
    orca.log(`base interna de Orca: ${avisoBd}`)
  }

  const sesiones = new Map<string, Sesion>()
  for (const r of registros) {
    const ofi = oficiales.get(r.nativo)
    const espacio = buscaEspacio(r.espacio)
    const previa = sesiones.get(r.nativo)
    const actualizado = Math.max(r.actualizado ?? 0, ofi?.updatedAt ?? 0)
    // Una misma conversación puede tener varios registros (reanudada): manda el más reciente.
    if (previa && previa.updatedAt >= actualizado) continue
    sesiones.set(r.nativo, {
      sessionId: r.nativo,
      agent: r.agente,
      title: (r.nombre || ofi?.title || '').trim(),
      updatedAt: actualizado,
      messageCount: ofi?.messageCount ?? 0,
      running: ofi?.running ?? r.viva === 'live',
      workspaceId: espacio ? espacio.id : null
    })
  }
  for (const s of oficiales.values()) {
    if (sesiones.has(s.sessionId)) continue
    const espacio = buscaEspacio(s.workspaceId)
    sesiones.set(s.sessionId, {
      sessionId: s.sessionId,
      agent: s.agent,
      title: (s.title || '').trim(),
      updatedAt: s.updatedAt,
      messageCount: s.messageCount,
      running: s.running,
      workspaceId: espacio ? espacio.id : null
    })
  }

  const sinEspacio: Sesion[] = []
  for (const s of sesiones.values()) {
    const espacio = s.workspaceId ? porId.get(s.workspaceId) : undefined
    if (espacio) espacio.sesiones.push(s)
    else sinEspacio.push(s)
  }
  const historial = { sessions: [...sesiones.values()] }

  // Padre de cada espacio, con el mismo casado flexible de identificadores.
  for (const e of porId.values()) {
    const p = padres.get(e.id) ?? null
    const padre = p ? buscaEspacio(p) : undefined
    e.padre = padre && padre.id !== e.id ? padre.id : null
  }
  // Se mandan los espacios con conversaciones y todos sus antepasados (aunque estén vacíos),
  // para que un hijo cuelgue de su padre aunque el padre no tenga conversaciones propias.
  const necesarios = new Set<string>()
  for (const e of porId.values()) {
    if (!e.sesiones.length) continue
    let actual: Espacio | undefined = e
    const vistos = new Set<string>()
    while (actual && !vistos.has(actual.id)) {
      vistos.add(actual.id)
      necesarios.add(actual.id)
      actual = actual.padre ? porId.get(actual.padre) : undefined
    }
  }

  const porFecha = (a: Sesion, b: Sesion) => b.updatedAt - a.updatedAt
  const espacios = [...porId.values()].filter((e) => necesarios.has(e.id))
  for (const e of espacios) e.sesiones.sort(porFecha)
  sinEspacio.sort(porFecha)
  // Orden alfabético por proyecto y nombre.
  espacios.sort(
    (a, b) =>
      a.proyecto.localeCompare(b.proyecto, 'es', { sensitivity: 'base' }) ||
      a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
  )

  return {
    espacios,
    sinEspacio,
    total: historial.sessions.length,
    truncado,
    avisoPadres,
    avisoBd,
    cargadoEn: Date.now()
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('historial.cargar', () => cargarHistorial(orca))

  orca.panels.handle('historial.reanudar', async ({ sessionId, agent, workspaceId }) => {
    try {
      const r = await orca.host.call('agent.resume', {
        workspaceId,
        agent: agent as never,
        sessionId
      })
      // Lleva al espacio y a la pestaña donde ha arrancado (o donde ya corría).
      await orca.host.call('workspace.open', { workspaceId }).catch(() => undefined)
      if (r.terminalId) {
        await orca.host.call('terminal.focus', { terminalId: r.terminalId }).catch(() => undefined)
      }
      return { ok: true, started: r.started }
    } catch (e) {
      orca.log(`reanudar ${agent} ${sessionId}: ${mensajeError(e)}`)
      return { ok: false, error: mensajeError(e) }
    }
  })

  orca.panels.handle('historial.abrirEspacio', async ({ workspaceId }) => {
    try {
      await orca.host.call('workspace.open', { workspaceId })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: mensajeError(e) }
    }
  })
}

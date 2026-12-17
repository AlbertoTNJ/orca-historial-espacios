// Panel: tree Project › Workspace (nested by parent) › Conversations, with search.
// Selecting a conversation shows its card; Enter or «Resume» reopens it.
// Árbol Proyecto › Espacio (anidado por padre) › Conversaciones, con buscador.
import {
  atom,
  Button,
  Callout,
  Card,
  EmptyState,
  Input,
  IconButton,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  Tree,
  update,
  type PanelContext,
  type TreeItem
} from 'orca'
import type { Espacio, Historial, Sesion } from './protocol'
import { idioma, t } from './i18n'

const datos = atom<Historial | null>(null)
const cargando = atom(false)
const error = atom<string | null>(null)
const aviso = atom<{ ok: boolean; texto: string } | null>(null)
const busqueda = atom('busqueda', '', { persist: 'plugin' })
const seleccion = atom<string | null>(null)
/** Ramas abiertas cuando no hay búsqueda; se recuerdan entre usos. */
const abiertos = atom<string[] | null>('abiertos', null, { persist: 'plugin' })

const SIN_ESPACIO = 'sin-espacio'
const SIN_PROYECTO = '\u0000sin-proyecto'
const MAX_TITULO = 140

const fmtFecha = () =>
  new Intl.DateTimeFormat(idioma(), {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit'
})

function normaliza(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function recorta(t: string, n: number): string {
  const limpio = t.replace(/\s+/g, ' ').trim()
  return limpio.length > n ? limpio.slice(0, n - 1) + '…' : limpio
}

function describeSesion(s: Sesion): string {
  const partes = [fmtFecha().format(new Date(s.updatedAt))]
  if (s.messageCount > 0) partes.push(t('messages', { n: s.messageCount }))
  partes.push(s.agent)
  if (s.running) partes.unshift(t('open'))
  return partes.join(' · ')
}

function hojaSesion(s: Sesion): TreeItem {
  return {
    key: `s:${s.sessionId}`,
    label: recorta(s.title || t('untitled'), MAX_TITULO),
    description: describeSesion(s),
    icon: s.running ? 'activity' : 'bot'
  }
}

function plural(n: number): string {
  return n === 1 ? t('conversations1') : t('conversationsN', { n })
}

/** Un espacio con lo que se va a pintar de él: sus conversaciones y sus espacios hijos. */
type Nodo = { e: Espacio; sesiones: Sesion[]; hijos: Nodo[]; total: number }

const alfa = (a: string, b: string) => a.localeCompare(b, idioma(), { sensitivity: 'base' })

/** Monta el árbol de espacios según su padre (PRODUCTS › CUSTOMERS › ACME) y aplica la
 *  búsqueda: si el nombre de un espacio coincide entra con todo lo que cuelga de él; si no,
 *  solo las conversaciones que coinciden, conservando la ruta hasta ellas. */
function arbolDeEspacios(espacios: Espacio[], q: string): Nodo[] {
  const porId = new Map(espacios.map((e) => [e.id, e]))
  const hijosDe = new Map<string, Espacio[]>()
  const raices: Espacio[] = []
  for (const e of espacios) {
    if (e.padre && porId.has(e.padre)) {
      if (!hijosDe.has(e.padre)) hijosDe.set(e.padre, [])
      hijosDe.get(e.padre)!.push(e)
    } else {
      raices.push(e)
    }
  }
  const casa = (t: string) => normaliza(t).includes(q)

  const monta = (e: Espacio, todo: boolean, vistos: Set<string>): Nodo | null => {
    if (vistos.has(e.id)) return null // por si Orca tuviera un ciclo
    vistos.add(e.id)
    const entero = todo || !q || casa(e.nombre)
    const sesiones = entero ? e.sesiones : e.sesiones.filter((s) => casa(s.title))
    const hijos = (hijosDe.get(e.id) ?? [])
      .slice()
      .sort((a, b) => alfa(a.nombre, b.nombre))
      .map((h) => monta(h, entero, vistos))
      .filter((n): n is Nodo => n !== null)
    const total = sesiones.length + hijos.reduce((a, h) => a + h.total, 0)
    return total > 0 ? { e, sesiones, hijos, total } : null
  }

  const vistos = new Set<string>()
  return raices
    .sort((a, b) => alfa(a.nombre, b.nombre))
    .map((r) => monta(r, false, vistos))
    .filter((n): n is Nodo => n !== null)
}

function ramaDeNodo(n: Nodo): TreeItem {
  return {
    key: `w:${n.e.id}`,
    label: n.e.nombre,
    description: plural(n.total),
    icon: 'folder',
    // Primero los espacios hijos (como en el árbol de Orca) y después sus conversaciones.
    children: [...n.hijos.map(ramaDeNodo), ...n.sesiones.map(hojaSesion)]
  }
}

function construyeArbol(h: Historial, q: string): { items: TreeItem[]; vistas: number } {
  const raices = arbolDeEspacios(h.espacios, q)
  const sinEspacio = q ? h.sinEspacio.filter((s) => normaliza(s.title).includes(q)) : h.sinEspacio

  const porProyecto = new Map<string, Nodo[]>()
  for (const n of raices) {
    const p = n.e.proyecto || SIN_PROYECTO
    if (!porProyecto.has(p)) porProyecto.set(p, [])
    porProyecto.get(p)!.push(n)
  }
  const items: TreeItem[] = []
  // Con un solo proyecto, el nivel «proyecto» sobra: los espacios van arriba del todo.
  if (porProyecto.size === 1) {
    items.push(...raices.map(ramaDeNodo))
  } else {
    // Alfabético, con «Sin proyecto» al final.
    const orden = [...porProyecto.keys()].sort((a, b) =>
      a === SIN_PROYECTO ? 1 : b === SIN_PROYECTO ? -1 : alfa(a, b)
    )
    for (const p of orden) {
      const lista = porProyecto.get(p)!
      items.push({
        key: `p:${p}`,
        label: p === SIN_PROYECTO ? t('noProject') : p,
        description: plural(lista.reduce((a, n) => a + n.total, 0)),
        icon: 'layers',
        children: lista.map(ramaDeNodo)
      })
    }
  }
  if (sinEspacio.length) {
    items.push({
      key: SIN_ESPACIO,
      label: t('noWorkspace'),
      description: plural(sinEspacio.length),
      icon: 'package',
      children: sinEspacio.map(hojaSesion)
    })
  }
  const vistas = raices.reduce((a, n) => a + n.total, 0) + sinEspacio.length
  return { items, vistas }
}

function todasLasRamas(items: readonly TreeItem[], out: string[] = []): string[] {
  for (const i of items) {
    if (i.children && i.children.length && !i.key.startsWith('s:')) {
      out.push(i.key)
      todasLasRamas(i.children, out)
    }
  }
  return out
}

function buscaSesion(h: Historial, sessionId: string): { sesion: Sesion; espacio: Espacio | null } | null {
  for (const e of h.espacios) {
    const s = e.sesiones.find((x) => x.sessionId === sessionId)
    if (s) return { sesion: s, espacio: e }
  }
  const s = h.sinEspacio.find((x) => x.sessionId === sessionId)
  return s ? { sesion: s, espacio: null } : null
}

async function cargar(): Promise<void> {
  set(cargando, true)
  set(error, null)
  try {
    const h = await plugin.request('historial.cargar', undefined, { timeoutMs: 60000 })
    set(datos, h)
  } catch (e) {
    set(error, e instanceof Error ? e.message : String(e))
  } finally {
    set(cargando, false)
  }
}

async function reanudar(sessionId: string): Promise<void> {
  const h = read(datos)
  const hit = h && buscaSesion(h, sessionId)
  if (!hit) return
  if (!hit.sesion.workspaceId) {
    set(aviso, { ok: false, texto: t('noWorkspaceToResume') })
    return
  }
  set(aviso, { ok: true, texto: t('resuming') })
  const r = await plugin.request('historial.reanudar', {
    sessionId,
    agent: hit.sesion.agent,
    workspaceId: hit.sesion.workspaceId
  })
  set(aviso, {
    ok: r.ok,
    texto: r.ok ? t(r.started ? 'resumed' : 'alreadyOpen') : t('resumeFailed', { error: r.error ?? '' })
  })
}

async function abrirEspacio(workspaceId: string): Promise<void> {
  const r = await plugin.request('historial.abrirEspacio', { workspaceId })
  if (!r.ok) set(aviso, { ok: false, texto: t('openFailed', { error: r.error ?? '' }) })
}

export function setup(_ctx: PanelContext): void {
  void cargar()
}

function Detalle({ h, sessionId }: { h: Historial; sessionId: string }) {
  const hit = buscaSesion(h, sessionId)
  if (!hit) return null
  const { sesion, espacio } = hit
  return (
    <Card title={recorta(sesion.title || t('untitled'), 300)}>
      <Stack gap="sm">
        <Text muted size="xs">
          {(espacio ? espacio.nombre : t('noWorkspace')) + ' · ' + describeSesion(sesion)}
        </Text>
        <Row gap="xs" wrap>
          <Button icon="rocket" onPress={() => reanudar(sesion.sessionId)} disabled={!sesion.workspaceId}>
            {sesion.running ? t('goToIt') : t('resume')}
          </Button>
          {espacio ? (
            <Button variant="ghost" icon="folder" onPress={() => abrirEspacio(espacio.id)}>
              {t('goToWorkspace')}
            </Button>
          ) : null}
        </Row>
      </Stack>
    </Card>
  )
}

export default function Panel() {
  const h = read(datos)
  const q = normaliza(read(busqueda).trim())
  const sel = read(seleccion)
  const msg = read(aviso)
  const err = read(error)

  const cabecera = (
    <Row gap="xs" align="center">
      <Input
        label={t('searchLabel')}
        labelHidden
        type="search"
        placeholder={t('searchPlaceholder')}
        value={read(busqueda)}
        onChange={(v) => set(busqueda, v)}
      />
      <IconButton
        icon="refresh"
        label={t('reload')}
        tooltip={t('reloadTooltip')}
        variant="ghost"
        disabled={read(cargando)}
        onPress={cargar}
      />
    </Row>
  )

  if (err) {
    return (
      <Stack gap="md">
        {cabecera}
        <Callout tone="danger" title={t('loadErrorTitle')}>
          <Text size="xs">{err}</Text>
        </Callout>
      </Stack>
    )
  }
  if (!h) {
    return (
      <Stack gap="md">
        {cabecera}
        <Spinner label={t('loading')} />
      </Stack>
    )
  }

  const { items, vistas: nVistas } = construyeArbol(h, q)
  // La primera vez, abre el proyecto con más espacios.
  const mayor = [...items]
    .filter((i) => i.key.startsWith('p:'))
    .sort((a, b) => (b.children?.length ?? 0) - (a.children?.length ?? 0))[0]
  const guardados = read(abiertos)
  const expandidos = q ? todasLasRamas(items) : guardados ?? (mayor ? [mayor.key] : [])

  return (
    <Stack gap="sm">
      {cabecera}
      <Text muted size="xs">
        {q
          ? t('summaryFiltered', { shown: nVistas, total: h.total })
          : t('summary', { total: h.total, spaces: h.espacios.filter((e) => e.sesiones.length).length })}
        {h.truncado ? t('truncated') : ''}
      </Text>
      {h.avisoPadres ? (
        <Callout tone="warning" title={t('parentsErrorTitle')}>
          <Text size="xs">{t('parentsErrorBody', { error: recorta(h.avisoPadres, 200) })}</Text>
        </Callout>
      ) : null}
      {h.avisoBd ? (
        <Callout tone="warning" title={t('dbErrorTitle')}>
          <Text size="xs">{t('dbErrorBody', { error: recorta(h.avisoBd, 200) })}</Text>
        </Callout>
      ) : null}
      {msg ? (
        <Callout tone={msg.ok ? 'success' : 'warning'}>
          <Text size="xs">{msg.texto}</Text>
        </Callout>
      ) : null}
      {items.length === 0 ? (
        <EmptyState icon="search" title={t('nothingTitle')} description={t('nothingBody')} />
      ) : (
        <Tree
          label={t('treeLabel')}
          items={items}
          selected={sel ?? undefined}
          expanded={expandidos}
          maxHeight="none"
          onToggle={({ key, expanded }) => {
            if (q) return
            update(abiertos, (prev) => {
              const base = prev ?? (mayor ? [mayor.key] : [])
              return expanded ? [...base.filter((k) => k !== key), key] : base.filter((k) => k !== key)
            })
          }}
          onSelect={({ key }) => {
            set(seleccion, key)
            set(aviso, null)
          }}
          onAction={({ key }) => {
            if (key.startsWith('s:')) void reanudar(key.slice(2))
          }}
        />
      )}
      {sel && sel.startsWith('s:') ? <Detalle h={h} sessionId={sel.slice(2)} /> : null}
    </Stack>
  )
}
